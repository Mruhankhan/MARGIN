import { NextResponse } from "next/server";
import { getCtx } from "@/server/auth/session";
import { getDocumentFile } from "@/server/services/documents";
import { ForbiddenError, NotFoundError } from "@/server/services/context";
import { recordAudit } from "@/server/services/audit";

export const dynamic = "force-dynamic";

/**
 * Downloads a stored document, only for a signed-in member of the organization that owns it.
 * Always served as an attachment in a sandbox, so a crafted file can't run in Margin's origin.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getCtx();
  if (!ctx) return new NextResponse("Sign in to download this file.", { status: 401 });
  const { id } = await params;
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return new NextResponse("Not found", { status: 404 });
  try {
    const d = await getDocumentFile(ctx, id);
    await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "document.downloaded", entityType: d.entity_type, entityId: d.entity_id, authorization: "permission:suppliers.read", result: "success", detail: { documentId: id } });
    return new NextResponse(Buffer.from(d.data), {
      headers: {
        "content-type": d.content_type,
        "content-length": String(d.size_bytes),
        "content-disposition": `attachment; filename="${d.file_name.replace(/["\\\r\n]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(d.file_name)}`,
        "x-content-type-options": "nosniff",
        "content-security-policy": "sandbox; default-src 'none'",
        "cache-control": "private, no-store",
      },
    });
  } catch (err) {
    // Another organization's document looks exactly like a missing one.
    if (err instanceof NotFoundError || err instanceof ForbiddenError) return new NextResponse("Not found", { status: 404 });
    throw err;
  }
}
