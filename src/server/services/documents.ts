import { createHash } from "node:crypto";
import { db } from "@/server/db/client";
import { newId } from "@/shared/ids";
import { assertCan, can, ForbiddenError, NotFoundError, ValidationError, type Ctx } from "./context";

export type DocumentEntity = "contract" | "supplier" | "purchase_request";
import { recordAudit } from "./audit";

// Vercel functions accept request bodies up to about 4.5 MB, so uploads are capped below that.
export const MAX_DOCUMENT_BYTES = 4 * 1024 * 1024;

export type DocumentKind = "pdf" | "docx" | "txt";
const CONTENT_TYPES: Record<DocumentKind, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain; charset=utf-8",
};

/**
 * Identifies a file by its contents, not its name: PDF and DOCX by their signatures,
 * text by being valid UTF-8 without control bytes. Anything else is refused.
 */
export function detectDocumentKind(bytes: Uint8Array): DocumentKind | null {
  const head = Buffer.from(bytes.subarray(0, 8));
  if (head.subarray(0, 5).toString("latin1") === "%PDF-") return "pdf";
  if (head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04) {
    // A DOCX is a zip whose entries include word/document.xml.
    return Buffer.from(bytes).includes("word/document.xml") ? "docx" : null;
  }
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (/[\u0000-\u0008\u000b\u000e-\u001f]/.test(text)) return null;
    // Markup (an SVG, a web page) is text too, but it isn't a document people mean to store as plain text.
    if (/^\s*<(\?xml|svg|!doctype|html)\b/i.test(text.replace(/^\uFEFF/, ""))) return null;
    return "txt";
  } catch {
    return null;
  }
}

export function safeFileName(name: string, kind: DocumentKind): string {
  const base = name.split(/[\\/]/).pop()!.replace(/[^\w.\- ()]+/g, "_").replace(/^\.+/, "").slice(0, 120) || "document";
  return base.toLowerCase().endsWith(`.${kind}`) ? base : `${base.replace(/\.[^.]*$/, "")}.${kind}`;
}

export function validateUpload(fileName: string, bytes: Uint8Array): { kind: DocumentKind; fileName: string; contentType: string } {
  if (!bytes.byteLength) throw new ValidationError("The file is empty.");
  if (bytes.byteLength > MAX_DOCUMENT_BYTES) throw new ValidationError("Files up to 4 MB are supported. Compress or split larger documents.");
  const kind = detectDocumentKind(bytes);
  if (!kind) throw new ValidationError("Upload a PDF, Word (.docx) or plain-text file. The file's contents didn't match any of these.");
  return { kind, fileName: safeFileName(fileName, kind), contentType: CONTENT_TYPES[kind] };
}

/** Stores the original file, scoped to the organization. Call inside the caller's transaction. */
export async function storeDocument(ctx: Ctx, p: { entityType: DocumentEntity; entityId: string; fileName: string; bytes: Uint8Array }): Promise<string> {
  const v = validateUpload(p.fileName, p.bytes);
  const id = newId("doc");
  await db().run(
    "INSERT INTO documents (id, org_id, entity_type, entity_id, file_name, content_type, size_bytes, sha256, data, uploaded_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
    [id, ctx.orgId, p.entityType, p.entityId, v.fileName, v.contentType, p.bytes.byteLength, createHash("sha256").update(p.bytes).digest("hex"), p.bytes, ctx.userId, new Date().toISOString()],
  );
  return id;
}

export interface DocumentMeta {
  id: string;
  entity_type: DocumentEntity;
  entity_id: string;
  file_name: string;
  content_type: string;
  size_bytes: number;
  sha256: string;
  uploaded_by_name: string | null;
  created_at: string;
}

export async function listDocuments(ctx: Ctx, entityType: DocumentEntity, entityId: string): Promise<DocumentMeta[]> {
  assertCan(ctx, "suppliers.read");
  return db().all<DocumentMeta>(
    `SELECT d.id, d.entity_type, d.entity_id, d.file_name, d.content_type, d.size_bytes, d.sha256, u.name AS uploaded_by_name, d.created_at
     FROM documents d LEFT JOIN users u ON u.id = d.uploaded_by WHERE d.org_id = ? AND d.entity_type = ? AND d.entity_id = ? ORDER BY d.created_at DESC`,
    [ctx.orgId, entityType, entityId],
  );
}

/** The file itself, only for members of the owning organization. */
export async function getDocumentFile(ctx: Ctx, id: string) {
  assertCan(ctx, "suppliers.read");
  const d = await db().get<DocumentMeta & { data: Uint8Array }>("SELECT id, entity_type, entity_id, file_name, content_type, size_bytes, sha256, data, created_at FROM documents WHERE org_id = ? AND id = ?", [ctx.orgId, id]);
  if (!d) throw new NotFoundError("Document");
  return d;
}

export async function uploadSupplierDocument(ctx: Ctx, supplierId: string, fileName: string, bytes: Uint8Array): Promise<string> {
  assertCan(ctx, "suppliers.manage");
  if (!(await db().get("SELECT 1 FROM suppliers WHERE org_id = ? AND id = ?", [ctx.orgId, supplierId]))) throw new NotFoundError("Supplier");
  const count = (await db().get<{ c: number }>("SELECT COUNT(*) c FROM documents WHERE org_id = ? AND entity_type = 'supplier' AND entity_id = ?", [ctx.orgId, supplierId]))!.c;
  if (count >= 50) throw new ValidationError("This supplier has 50 documents. Delete some before adding more.");
  return db().tx(async () => {
    const id = await storeDocument(ctx, { entityType: "supplier", entityId: supplierId, fileName, bytes });
    await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "supplier.document_uploaded", entityType: "supplier", entityId: supplierId, authorization: "permission:suppliers.manage", result: "success", detail: { documentId: id, fileName } });
    return id;
  });
}

export async function deleteSupplierDocument(ctx: Ctx, id: string) {
  assertCan(ctx, "suppliers.manage");
  const d = await db().get<{ entity_id: string; file_name: string }>("SELECT entity_id, file_name FROM documents WHERE org_id = ? AND id = ? AND entity_type = 'supplier'", [ctx.orgId, id]);
  if (!d) throw new NotFoundError("Document");
  await db().run("DELETE FROM documents WHERE org_id = ? AND id = ?", [ctx.orgId, id]);
  await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "supplier.document_deleted", entityType: "supplier", entityId: d.entity_id, authorization: "permission:suppliers.manage", result: "success", detail: { documentId: id, fileName: d.file_name } });
}

/** Drawings, specifications and quotes attached to a purchase request, by its requester or someone who runs sourcing. */
async function assertCanEditRequestFiles(ctx: Ctx, requestId: string) {
  assertCan(ctx, "requests.create");
  const r = await db().get<{ requester_id: string | null; status: string }>("SELECT requester_id, status FROM purchase_requests WHERE org_id = ? AND id = ?", [ctx.orgId, requestId]);
  if (!r) throw new NotFoundError("Purchase request");
  if (r.requester_id !== ctx.userId && !can(ctx, "sourcing.manage")) throw new ForbiddenError("Only the requester or someone who runs sourcing can change this request's attachments.");
  return r;
}

export async function uploadRequestDocument(ctx: Ctx, requestId: string, fileName: string, bytes: Uint8Array): Promise<string> {
  const r = await assertCanEditRequestFiles(ctx, requestId);
  if (["closed", "cancelled"].includes(r.status)) throw new ValidationError(`This request is ${r.status}, so files can't be added.`);
  const count = (await db().get<{ c: number }>("SELECT COUNT(*) c FROM documents WHERE org_id = ? AND entity_type = 'purchase_request' AND entity_id = ?", [ctx.orgId, requestId]))!.c;
  if (count >= 20) throw new ValidationError("This request has 20 attachments. Delete some before adding more.");
  return db().tx(async () => {
    const id = await storeDocument(ctx, { entityType: "purchase_request", entityId: requestId, fileName, bytes });
    await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "request.document_uploaded", entityType: "purchase_request", entityId: requestId, authorization: "permission:requests.create", result: "success", detail: { documentId: id, fileName } });
    return id;
  });
}

export async function deleteRequestDocument(ctx: Ctx, id: string) {
  const d = await db().get<{ entity_id: string; file_name: string }>("SELECT entity_id, file_name FROM documents WHERE org_id = ? AND id = ? AND entity_type = 'purchase_request'", [ctx.orgId, id]);
  if (!d) throw new NotFoundError("Document");
  await assertCanEditRequestFiles(ctx, d.entity_id);
  await db().run("DELETE FROM documents WHERE org_id = ? AND id = ?", [ctx.orgId, id]);
  await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "request.document_deleted", entityType: "purchase_request", entityId: d.entity_id, authorization: "permission:requests.create", result: "success", detail: { documentId: id, fileName: d.file_name } });
}
