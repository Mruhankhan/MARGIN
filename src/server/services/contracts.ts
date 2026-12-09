import { db, json } from "@/server/db/client";
import { storeDocument, validateUpload, type DocumentKind } from "./documents";
import { newId } from "@/shared/ids";
import { analyzeContract, renewalNoticeDeadline } from "@/server/domain/contracts";
import { authorize } from "@/server/domain/policy";
import type { SecurityFlag } from "@/server/domain/security";
import { assertCan, type Ctx, NotFoundError, ValidationError } from "./context";
import { recordAudit } from "./audit";
import { notifyPermission } from "./notifications";
import { getPolicy } from "./policies";
import { addEvent } from "./suppliers";
import { createApproval } from "./approval-store";
import { dateOffset, nextSequence } from "@/server/db/sql";

export interface ContractRow {
  id: string;
  reference: string;
  title: string;
  supplier_id: string | null;
  supplier_name: string | null;
  negotiation_id: string | null;
  status: string;
  start_date: string | null;
  end_date: string | null;
  value: number | null;
  auto_renewal: number | null;
  renewal_notice_days: number | null;
  payment_terms: string | null;
  parties: string;
  file_name: string | null;
  body: string;
  security_flags: string;
  execution_status: string;
  document_id: string | null;
  updated_at: string | null;
  created_at: string;
  open_issues?: number;
}

export interface ClauseRow {
  id: string;
  position: number;
  section_ref: string;
  clause_type: string;
  original_text: string;
  plain_language: string;
  concern: string | null;
  severity: "info" | "low" | "medium" | "high";
  suggested_revision: string | null;
  policy_violation: string | null;
  review_status: string;
  reviewed_by_name: string | null;
  reviewed_at: string | null;
}

export async function listContracts(ctx: Ctx, f: { status?: string; q?: string; expiringWithin?: number } = {}): Promise<ContractRow[]> {
  const rows = await db().all<ContractRow>(
    `SELECT c.*, s.name AS supplier_name,
       (SELECT COUNT(*) FROM contract_clauses cl WHERE cl.contract_id = c.id AND cl.severity IN ('medium','high') AND cl.review_status IN ('pending','flagged')) AS open_issues
     FROM contracts c LEFT JOIN suppliers s ON s.id = c.supplier_id WHERE c.org_id = ? ORDER BY c.end_date`,
    [ctx.orgId],
  );
  const q = f.q?.toLowerCase();
  const horizon = f.expiringWithin ? Date.now() + f.expiringWithin * 86_400_000 : null;
  return rows.filter((r) => {
    if (f.status && r.status !== f.status) return false;
    if (q && !`${r.reference} ${r.title} ${r.supplier_name}`.toLowerCase().includes(q)) return false;
    if (horizon && (!r.end_date || new Date(r.end_date).getTime() > horizon || new Date(r.end_date).getTime() < Date.now())) return false;
    return true;
  });
}

export async function getContract(ctx: Ctx, id: string) {
  const c = await db().get<ContractRow>("SELECT c.*, s.name AS supplier_name FROM contracts c LEFT JOIN suppliers s ON s.id = c.supplier_id WHERE c.org_id = ? AND c.id = ?", [ctx.orgId, id]);
  if (!c) throw new NotFoundError("Contract");
  const clauses = await db().all<ClauseRow>(
    "SELECT cl.*, u.name AS reviewed_by_name FROM contract_clauses cl LEFT JOIN users u ON u.id = cl.reviewed_by WHERE cl.org_id = ? AND cl.contract_id = ? ORDER BY position",
    [ctx.orgId, id],
  );
  const milestones = await db().all<{ id: string; title: string; kind: string; due_date: string; status: string }>("SELECT * FROM contract_milestones WHERE org_id = ? AND contract_id = ? ORDER BY due_date", [ctx.orgId, id]);
  const approvals = await db().all<{ id: string; kind: string; status: string; title: string; created_at: string }>("SELECT id, kind, status, title, created_at FROM approvals WHERE org_id = ? AND entity_id = ? ORDER BY created_at DESC", [ctx.orgId, id]);
  const analysis = analyzeContract(c.body, { maxContractMonths: (await getPolicy(ctx.orgId)).maxContractMonths, permittedPaymentTerms: (await getPolicy(ctx.orgId)).permittedPaymentTerms, prohibitedClauses: (await getPolicy(ctx.orgId)).prohibitedClauses });
  return {
    contract: c,
    clauses,
    milestones,
    approvals,
    parties: json.parse<string[]>(c.parties, []),
    securityFlags: json.parse<SecurityFlag[]>(c.security_flags, []),
    missing: analysis.missing,
    fields: analysis.fields,
    noticeDeadline: renewalNoticeDeadline(c.end_date, c.renewal_notice_days),
  };
}

/**
 * A DOCX is a zip. Before decompressing, read its central directory and refuse archives whose contents
 * would expand far beyond any real contract (a "zip bomb" would otherwise exhaust the server's memory).
 */
export const MAX_DOCX_EXPANDED_BYTES = 25 * 1024 * 1024;
export function assertSafeZip(bytes: Uint8Array) {
  const b = Buffer.from(bytes);
  // End of central directory: signature 0x06054b50 within the last 64 KB + 22 bytes.
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65_557); i--) {
    if (b.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new ValidationError("This Word file looks damaged. Save it again and re-upload it.");
  const entries = b.readUInt16LE(eocd + 10);
  let offset = b.readUInt32LE(eocd + 16);
  if (entries > 2000) throw new ValidationError("This Word file has too many parts to be a contract.");
  let total = 0;
  for (let n = 0; n < entries; n++) {
    if (offset + 46 > b.length || b.readUInt32LE(offset) !== 0x02014b50) throw new ValidationError("This Word file looks damaged. Save it again and re-upload it.");
    const compressed = b.readUInt32LE(offset + 20);
    const size = b.readUInt32LE(offset + 24);
    total += size;
    if (size === 0xffffffff || total > MAX_DOCX_EXPANDED_BYTES || (compressed > 0 && size / compressed > 200 && size > 1024 * 1024)) {
      throw new ValidationError("This Word file expands to far more text than a contract would. Upload it as a PDF or plain text instead.");
    }
    offset += 46 + b.readUInt16LE(offset + 28) + b.readUInt16LE(offset + 30) + b.readUInt16LE(offset + 32);
  }
}

/** Extracts plain text from an uploaded contract. PDF and DOCX are parsed server-side. */
/** Extracts text by the file's detected type (never by its name). */
export async function extractText(kind: DocumentKind, bytes: Uint8Array): Promise<string> {
  if (kind === "txt") return new TextDecoder().decode(bytes);
  if (kind === "docx") {
    assertSafeZip(bytes);
    const mammoth = await import("mammoth");
    const out = await mammoth.extractRawText({ buffer: Buffer.from(bytes) });
    return out.value;
  }
  const { extractText: pdfText, getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  const { text } = await pdfText(pdf, { mergePages: false });
  return (Array.isArray(text) ? text : [text]).join("\n\n");
}

export async function uploadContract(ctx: Ctx, input: { title: string; supplierId: string | null; fileName: string; bytes: Uint8Array; value: number | null; startDate: string | null; endDate: string | null }) {
  assertCan(ctx, "contracts.manage");
  const file = validateUpload(input.fileName, input.bytes);
  if (input.supplierId && !(await db().get("SELECT 1 FROM suppliers WHERE org_id = ? AND id = ?", [ctx.orgId, input.supplierId]))) throw new NotFoundError("Supplier");
  let text: string;
  try {
    text = (await extractText(file.kind, input.bytes)).slice(0, 2_000_000);
  } catch (err) {
    if (err instanceof ValidationError) throw err;
    throw new ValidationError("The file could not be read. If it is a scanned PDF, upload a text-based version.");
  }
  if (text.trim().length < 80) throw new ValidationError("Very little text was found in this file. Scanned documents need OCR before upload.");
  const policy = await getPolicy(ctx.orgId);
  const analysis = analyzeContract(text, { maxContractMonths: policy.maxContractMonths, permittedPaymentTerms: policy.permittedPaymentTerms, prohibitedClauses: policy.prohibitedClauses });
  const id = newId("ctr");
  const seq = await nextSequence(ctx.orgId, "C", 201);
  const start = input.startDate || analysis.fields.startDate;
  let end = input.endDate;
  if (start && end && end <= start) throw new ValidationError("The end date must be after the start date.");
  if (input.value != null && !(Number.isFinite(input.value) && input.value >= 0)) throw new ValidationError("The contract value can't be negative.");
  if (!end && start && analysis.fields.termMonths) {
    const d = new Date(start);
    d.setUTCMonth(d.getUTCMonth() + analysis.fields.termMonths);
    end = d.toISOString().slice(0, 10);
  }
  await db().tx(async () => {
    await db().run(
      `INSERT INTO contracts (id, org_id, supplier_id, reference, title, status, start_date, end_date, value, auto_renewal, renewal_notice_days, payment_terms, parties, file_name, body, security_flags, uploaded_by, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [id, ctx.orgId, input.supplierId, `C-${seq}`, input.title.trim().slice(0, 200) || file.fileName, "in_review", start, end ?? null, input.value ?? analysis.fields.contractValue, analysis.fields.autoRenewal == null ? null : analysis.fields.autoRenewal ? 1 : 0, analysis.fields.renewalNoticeDays, analysis.fields.paymentTerms, json.str(analysis.fields.parties), file.fileName, text, json.str(analysis.securityFlags), ctx.userId, new Date().toISOString(), new Date().toISOString()],
    );
    const documentId = await storeDocument(ctx, { entityType: "contract", entityId: id, fileName: input.fileName, bytes: input.bytes });
    await db().run("UPDATE contracts SET document_id = ? WHERE org_id = ? AND id = ?", [documentId, ctx.orgId, id]);
    for (const cl of analysis.clauses) {
      await db().run(
        `INSERT INTO contract_clauses (id, org_id, contract_id, position, section_ref, clause_type, original_text, plain_language, concern, severity, suggested_revision, policy_violation)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        [newId("cls"), ctx.orgId, id, cl.position, cl.sectionRef, cl.clauseType, cl.originalText, cl.plainLanguage, cl.concern, cl.severity, cl.suggestedRevision, cl.policyViolation],
      );
    }
    if (end) {
      await db().run("INSERT INTO contract_milestones (id, org_id, contract_id, title, kind, due_date) VALUES (?,?,?,?,?,?)", [newId("mil"), ctx.orgId, id, "Contract expiry", "expiry", end]);
      const notice = renewalNoticeDeadline(end, analysis.fields.renewalNoticeDays);
      if (notice) await db().run("INSERT INTO contract_milestones (id, org_id, contract_id, title, kind, due_date) VALUES (?,?,?,?,?,?)", [newId("mil"), ctx.orgId, id, `Non-renewal notice deadline (${analysis.fields.renewalNoticeDays} days)`, "renewal_notice", notice]);
    }
    if (input.supplierId) await addEvent(ctx.orgId, input.supplierId, "contract", `Contract C-${seq} uploaded`, `${analysis.clauses.filter((c) => c.policyViolation).length} clause(s) conflict with policy.`, "Contract Intelligence Agent", { type: "contract", id });
    await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "contract.uploaded", entityType: "contract", entityId: id, authorization: "permission:contracts.manage", result: analysis.securityFlags.length ? "success (flagged)" : "success", detail: { clauses: analysis.clauses.length, flags: analysis.securityFlags.map((f) => f.code) } });
  });
  if (analysis.securityFlags.some((f) => f.code === "prompt_injection")) {
    await notifyPermission(ctx.orgId, "contracts.manage", { severity: "warning", title: `C-${seq} contains embedded instructions`, body: "The document includes text addressed to an AI. It was treated as data and flagged for review.", link: `/app/contracts/${id}` });
  }
  return id;
}

export async function reviewClause(ctx: Ctx, clauseId: string, status: "accepted" | "flagged" | "resolved" | "pending") {
  assertCan(ctx, "contracts.manage");
  if (!["accepted", "flagged", "resolved", "pending"].includes(status)) throw new ValidationError("Choose how to mark this clause.");
  const cl = await db().get<{ contract_id: string; policy_violation: string | null }>("SELECT contract_id, policy_violation FROM contract_clauses WHERE org_id = ? AND id = ?", [ctx.orgId, clauseId]);
  if (!cl) throw new NotFoundError("Clause");
  if (status === "accepted" && cl.policy_violation) {
    throw new ValidationError("This clause violates company policy. Mark it resolved once the supplier agrees to the revision, or reject the contract.");
  }
  await db().run("UPDATE contract_clauses SET review_status = ?, reviewed_by = ?, reviewed_at = ? WHERE org_id = ? AND id = ?", [status, ctx.userId, new Date().toISOString(), ctx.orgId, clauseId]);
  await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "contract.clause_reviewed", entityType: "contract", entityId: cl.contract_id, authorization: "permission:contracts.manage", result: status, detail: { clauseId } });
}

/** Asks for execution authority. Agents can never execute; a human approver must. */
export async function requestExecution(ctx: Ctx, contractId: string) {
  assertCan(ctx, "contracts.manage");
  const { contract, clauses } = await getContract(ctx, contractId);
  if (contract.execution_status !== "not_executed") throw new ValidationError("Execution has already been authorized for this contract.");
  if ((await db().get("SELECT 1 FROM approvals WHERE org_id = ? AND entity_id = ? AND kind = 'contract_execution' AND status = 'pending'", [ctx.orgId, contractId]))) {
    throw new ValidationError("Execution is already waiting for approval.");
  }
  const unresolved = clauses.filter((c) => c.policy_violation && !["resolved"].includes(c.review_status));
  if (unresolved.length) throw new ValidationError(`Resolve ${unresolved.length} clause(s) that violate policy first: ${unresolved.map((c) => `${c.section_ref} ${c.clause_type}`).join(", ")}.`);
  const pending = clauses.filter((c) => c.review_status === "pending" && c.severity !== "info");
  if (pending.length) throw new ValidationError(`Review ${pending.length} flagged clause(s) before requesting execution.`);
  const policy = await getPolicy(ctx.orgId);
  const months = contract.start_date && contract.end_date ? Math.round((new Date(contract.end_date).getTime() - new Date(contract.start_date).getTime()) / (30.44 * 86_400_000)) : null;
  // Automatic renewal counts only if a renewal clause still stands: one the supplier agreed to revise (resolved) no longer applies.
  const renewalClauses = clauses.filter((c) => /renew/i.test(`${c.clause_type} ${c.concern ?? ""}`));
  const autoRenewal = Boolean(contract.auto_renewal) && (renewalClauses.length === 0 || renewalClauses.some((c) => c.review_status !== "resolved"));
  const decision = authorize({ action: "execute_contract", actor: { type: "agent", id: "contract" }, policy, terms: { unitPrice: null, contractMonths: months, paymentTerms: contract.payment_terms, autoRenewal } });
  // Only the policy terms that block execution are reported; the person still needs contracts.execute to approve.
  const blocking = decision.violations.filter((v) => v.severity === "escalate");
  if (blocking.length) throw new ValidationError(blocking.map((v) => v.message).join(" "));
  await createApproval({
    orgId: ctx.orgId,
    kind: "contract_execution",
    entityType: "contract",
    entityId: contractId,
    title: `Authorize execution: ${contract.title}`,
    summary: `${contract.supplier_name ?? "Counterparty"}, ${contract.payment_terms ?? "payment terms not stated"}, ${contract.auto_renewal ? "auto-renews" : "no automatic renewal"}. ${clauses.length} clauses reviewed.`,
    amount: contract.value,
    requiredPermission: "contracts.execute",
    requestedBy: ctx.userId,
    requesterUserId: ctx.userId,
  });
  await db().run("UPDATE contracts SET status = 'pending_execution' WHERE org_id = ? AND id = ?", [ctx.orgId, contractId]);
  await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "contract.execution_requested", entityType: "contract", entityId: contractId, authorization: "permission:contracts.manage", result: "pending_approval" });
}

export function upcomingMilestones(ctx: Ctx, days = 120) {
  return db().all<{ id: string; title: string; kind: string; due_date: string; contract_id: string; contract_title: string; supplier_name: string | null }>(
    `SELECT m.*, c.title AS contract_title, s.name AS supplier_name FROM contract_milestones m JOIN contracts c ON c.id = m.contract_id LEFT JOIN suppliers s ON s.id = c.supplier_id
     WHERE m.org_id = ? AND m.due_date >= ?::date AND m.due_date <= ?::date ORDER BY m.due_date`,
    [ctx.orgId, dateOffset(0), dateOffset(days)],
  );
}
