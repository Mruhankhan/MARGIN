import { db, json } from "@/server/db/client";
import { newId } from "@/shared/ids";
import { analyzeContract, renewalNoticeDeadline } from "@/server/domain/contracts";
import { authorize } from "@/server/domain/policy";
import type { SecurityFlag } from "@/server/domain/security";
import { assertCan, type Ctx, NotFoundError, ValidationError } from "./context";
import { recordAudit } from "./audit";
import { notify } from "./notifications";
import { getPolicy } from "./policies";
import { addEvent } from "./suppliers";
import { createApproval } from "./approval-store";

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
  is_demo: number;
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

export function listContracts(ctx: Ctx, f: { status?: string; q?: string; expiringWithin?: number } = {}): ContractRow[] {
  const rows = db().all<ContractRow>(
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

export function getContract(ctx: Ctx, id: string) {
  const c = db().get<ContractRow>("SELECT c.*, s.name AS supplier_name FROM contracts c LEFT JOIN suppliers s ON s.id = c.supplier_id WHERE c.org_id = ? AND c.id = ?", [ctx.orgId, id]);
  if (!c) throw new NotFoundError("Contract");
  const clauses = db().all<ClauseRow>(
    "SELECT cl.*, u.name AS reviewed_by_name FROM contract_clauses cl LEFT JOIN users u ON u.id = cl.reviewed_by WHERE cl.org_id = ? AND cl.contract_id = ? ORDER BY position",
    [ctx.orgId, id],
  );
  const milestones = db().all<{ id: string; title: string; kind: string; due_date: string; status: string }>("SELECT * FROM contract_milestones WHERE org_id = ? AND contract_id = ? ORDER BY due_date", [ctx.orgId, id]);
  const approvals = db().all<{ id: string; kind: string; status: string; title: string; created_at: string }>("SELECT id, kind, status, title, created_at FROM approvals WHERE org_id = ? AND entity_id = ? ORDER BY created_at DESC", [ctx.orgId, id]);
  const analysis = analyzeContract(c.body, { maxContractMonths: getPolicy(ctx.orgId).maxContractMonths, permittedPaymentTerms: getPolicy(ctx.orgId).permittedPaymentTerms, prohibitedClauses: getPolicy(ctx.orgId).prohibitedClauses });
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

/** Extracts plain text from an uploaded contract. PDF and DOCX are parsed server-side. */
export async function extractText(fileName: string, bytes: Uint8Array): Promise<string> {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".txt") || lower.endsWith(".md")) return new TextDecoder().decode(bytes);
  if (lower.endsWith(".docx")) {
    const mammoth = await import("mammoth");
    const out = await mammoth.extractRawText({ buffer: Buffer.from(bytes) });
    return out.value;
  }
  if (lower.endsWith(".pdf")) {
    const { extractText: pdfText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(bytes);
    const { text } = await pdfText(pdf, { mergePages: false });
    return (Array.isArray(text) ? text : [text]).join("\n\n");
  }
  throw new ValidationError("Upload a PDF, DOCX or TXT file.");
}

export async function uploadContract(ctx: Ctx, input: { title: string; supplierId: string | null; fileName: string; bytes: Uint8Array; value: number | null; startDate: string | null; endDate: string | null }) {
  assertCan(ctx, "contracts.manage");
  if (input.bytes.byteLength > 10 * 1024 * 1024) throw new ValidationError("Files up to 10 MB are supported.");
  if (input.supplierId && !db().get("SELECT 1 FROM suppliers WHERE org_id = ? AND id = ?", [ctx.orgId, input.supplierId])) throw new NotFoundError("Supplier");
  let text: string;
  try {
    text = await extractText(input.fileName, input.bytes);
  } catch (err) {
    if (err instanceof ValidationError) throw err;
    throw new ValidationError("The file could not be read. If it is a scanned PDF, upload a text-based version.");
  }
  if (text.trim().length < 80) throw new ValidationError("Very little text was found in this file. Scanned documents need OCR before upload.");
  const policy = getPolicy(ctx.orgId);
  const analysis = analyzeContract(text, { maxContractMonths: policy.maxContractMonths, permittedPaymentTerms: policy.permittedPaymentTerms, prohibitedClauses: policy.prohibitedClauses });
  const id = newId("ctr");
  const seq = db().get<{ n: number }>("SELECT COUNT(*) + 201 AS n FROM contracts WHERE org_id = ?", [ctx.orgId])!.n;
  const start = input.startDate || analysis.fields.startDate;
  let end = input.endDate;
  if (!end && start && analysis.fields.termMonths) {
    const d = new Date(start);
    d.setUTCMonth(d.getUTCMonth() + analysis.fields.termMonths);
    end = d.toISOString().slice(0, 10);
  }
  db().tx(() => {
    db().run(
      `INSERT INTO contracts (id, org_id, supplier_id, reference, title, status, start_date, end_date, value, auto_renewal, renewal_notice_days, payment_terms, parties, file_name, body, security_flags, uploaded_by, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [id, ctx.orgId, input.supplierId, `C-${seq}`, input.title.trim() || input.fileName, "in_review", start, end ?? null, input.value ?? analysis.fields.contractValue, analysis.fields.autoRenewal == null ? null : analysis.fields.autoRenewal ? 1 : 0, analysis.fields.renewalNoticeDays, analysis.fields.paymentTerms, json.str(analysis.fields.parties), input.fileName, text, json.str(analysis.securityFlags), ctx.userId, new Date().toISOString()],
    );
    for (const cl of analysis.clauses) {
      db().run(
        `INSERT INTO contract_clauses (id, org_id, contract_id, position, section_ref, clause_type, original_text, plain_language, concern, severity, suggested_revision, policy_violation)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        [newId("cls"), ctx.orgId, id, cl.position, cl.sectionRef, cl.clauseType, cl.originalText, cl.plainLanguage, cl.concern, cl.severity, cl.suggestedRevision, cl.policyViolation],
      );
    }
    if (end) {
      db().run("INSERT INTO contract_milestones (id, org_id, contract_id, title, kind, due_date) VALUES (?,?,?,?,?,?)", [newId("mil"), ctx.orgId, id, "Contract expiry", "expiry", end]);
      const notice = renewalNoticeDeadline(end, analysis.fields.renewalNoticeDays);
      if (notice) db().run("INSERT INTO contract_milestones (id, org_id, contract_id, title, kind, due_date) VALUES (?,?,?,?,?,?)", [newId("mil"), ctx.orgId, id, `Non-renewal notice deadline (${analysis.fields.renewalNoticeDays} days)`, "renewal_notice", notice]);
    }
    if (input.supplierId) addEvent(ctx.orgId, input.supplierId, "contract", `Contract C-${seq} uploaded`, `${analysis.clauses.filter((c) => c.policyViolation).length} clause(s) conflict with policy.`, "Contract Intelligence Agent", { type: "contract", id });
    recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "contract.uploaded", entityType: "contract", entityId: id, authorization: "permission:contracts.manage", result: analysis.securityFlags.length ? "success (flagged)" : "success", detail: { clauses: analysis.clauses.length, flags: analysis.securityFlags.map((f) => f.code) } });
  });
  if (analysis.securityFlags.some((f) => f.code === "prompt_injection")) {
    notify(ctx.orgId, { severity: "warning", title: `C-${seq} contains embedded instructions`, body: "The document includes text addressed to an AI. It was treated as data and flagged for review.", link: `/app/contracts/${id}` });
  }
  return id;
}

export function reviewClause(ctx: Ctx, clauseId: string, status: "accepted" | "flagged" | "resolved" | "pending") {
  assertCan(ctx, "contracts.manage");
  const cl = db().get<{ contract_id: string; policy_violation: string | null }>("SELECT contract_id, policy_violation FROM contract_clauses WHERE org_id = ? AND id = ?", [ctx.orgId, clauseId]);
  if (!cl) throw new NotFoundError("Clause");
  if (status === "accepted" && cl.policy_violation) {
    throw new ValidationError("This clause violates company policy. Mark it resolved once the supplier agrees to the revision, or reject the contract.");
  }
  db().run("UPDATE contract_clauses SET review_status = ?, reviewed_by = ?, reviewed_at = ? WHERE org_id = ? AND id = ?", [status, ctx.userId, new Date().toISOString(), ctx.orgId, clauseId]);
  recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "contract.clause_reviewed", entityType: "contract", entityId: cl.contract_id, authorization: "permission:contracts.manage", result: status, detail: { clauseId } });
}

/** Asks for execution authority. Agents can never execute; a human approver must. */
export function requestExecution(ctx: Ctx, contractId: string) {
  assertCan(ctx, "contracts.manage");
  const { contract, clauses } = getContract(ctx, contractId);
  if (contract.execution_status !== "not_executed") throw new ValidationError("Execution has already been authorized for this contract.");
  if (db().get("SELECT 1 FROM approvals WHERE org_id = ? AND entity_id = ? AND kind = 'contract_execution' AND status = 'pending'", [ctx.orgId, contractId])) {
    throw new ValidationError("Execution is already waiting for approval.");
  }
  const unresolved = clauses.filter((c) => c.policy_violation && !["resolved"].includes(c.review_status));
  if (unresolved.length) throw new ValidationError(`Resolve ${unresolved.length} clause(s) that violate policy first: ${unresolved.map((c) => `${c.section_ref} ${c.clause_type}`).join(", ")}.`);
  const pending = clauses.filter((c) => c.review_status === "pending" && c.severity !== "info");
  if (pending.length) throw new ValidationError(`Review ${pending.length} flagged clause(s) before requesting execution.`);
  const policy = getPolicy(ctx.orgId);
  const months = contract.start_date && contract.end_date ? Math.round((new Date(contract.end_date).getTime() - new Date(contract.start_date).getTime()) / (30.44 * 86_400_000)) : null;
  const decision = authorize({ action: "execute_contract", actor: { type: "agent", id: "contract" }, policy, terms: { unitPrice: null, contractMonths: months, paymentTerms: contract.payment_terms, autoRenewal: Boolean(contract.auto_renewal) } });
  if (decision.violations.some((v) => v.severity === "escalate")) throw new ValidationError(decision.violations.map((v) => v.message).join(" "));
  createApproval({
    orgId: ctx.orgId,
    kind: "contract_execution",
    entityType: "contract",
    entityId: contractId,
    title: `Authorize execution: ${contract.title}`,
    summary: `${contract.supplier_name ?? "Counterparty"}, ${contract.payment_terms ?? "payment terms not stated"}, ${contract.auto_renewal ? "auto-renews" : "no automatic renewal"}. ${clauses.length} clauses reviewed.`,
    amount: contract.value,
    requiredPermission: "contracts.execute",
    requestedBy: ctx.userId,
  });
  db().run("UPDATE contracts SET status = 'pending_execution' WHERE org_id = ? AND id = ?", [ctx.orgId, contractId]);
  recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "contract.execution_requested", entityType: "contract", entityId: contractId, authorization: "permission:contracts.manage", result: "pending_approval" });
}

export function upcomingMilestones(ctx: Ctx, days = 120) {
  return db().all<{ id: string; title: string; kind: string; due_date: string; contract_id: string; contract_title: string; supplier_name: string | null }>(
    `SELECT m.*, c.title AS contract_title, s.name AS supplier_name FROM contract_milestones m JOIN contracts c ON c.id = m.contract_id LEFT JOIN suppliers s ON s.id = c.supplier_id
     WHERE m.org_id = ? AND m.due_date >= date('now') AND m.due_date <= date('now', ?) ORDER BY m.due_date`,
    [ctx.orgId, `+${days} days`],
  );
}
