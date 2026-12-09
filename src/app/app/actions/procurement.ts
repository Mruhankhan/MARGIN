"use server";

import { run, str, opt, list, bool, type ActionResult } from "./result";
import { ValidationError } from "@/server/services/context";
import { uploadRequestDocument, deleteRequestDocument } from "@/server/services/documents";
import { rateLimit } from "@/server/security/rate-limit";
import { recordDelivery, requestPurchaseOrder } from "@/server/services/orders";
import { createRequest, updateRequest, setRequestStatus, createEvent, setInvitations, removeInvitation, generateRfq, issueRfq, recordQuotation, setEventStatus, requestAward, DuplicateRequestError } from "@/server/services/procurement";

export async function createRequestAction(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const res = await run(async (ctx) => {
    const id = await createRequest(ctx, {
      title: str(fd, "title"),
      description: str(fd, "description"),
      category: str(fd, "category"),
      department: str(fd, "department"),
      quantity: str(fd, "quantity"),
      unit: str(fd, "unit") || "units",
      recurrence: str(fd, "recurrence") || "one_time",
      specifications: str(fd, "specifications"),
      neededBy: opt(fd, "neededBy"),
      deliveryLocation: opt(fd, "deliveryLocation"),
      budgetTotal: str(fd, "budgetTotal"),
      estimatedUnitPrice: str(fd, "estimatedUnitPrice"),
      requiredCertifications: list(fd, "certifications"),
      maxLeadTimeDays: str(fd, "maxLeadTimeDays"),
      confirmDuplicate: bool(fd, "confirmDuplicate"),
    });
    return { redirect: `/app/requests/${id}`, message: "Request submitted and routed for approval." };
  }, ["/app"]).catch((e) => {
    if (e instanceof DuplicateRequestError) return { ok: false, error: e.message } as ActionResult;
    throw e;
  });
  return res;
}

export async function updateRequestAction(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return run(async (ctx) => {
    const id = str(fd, "id");
    const out = await updateRequest(ctx, id, {
      title: str(fd, "title"),
      description: str(fd, "description"),
      category: str(fd, "category"),
      department: str(fd, "department"),
      quantity: str(fd, "quantity"),
      unit: str(fd, "unit") || "units",
      recurrence: str(fd, "recurrence") || "one_time",
      specifications: str(fd, "specifications"),
      neededBy: opt(fd, "neededBy"),
      deliveryLocation: opt(fd, "deliveryLocation"),
      budgetTotal: str(fd, "budgetTotal"),
      estimatedUnitPrice: str(fd, "estimatedUnitPrice"),
      requiredCertifications: list(fd, "certifications"),
      maxLeadTimeDays: str(fd, "maxLeadTimeDays"),
    });
    return {
      redirect: `/app/requests/${id}`,
      message: out.rerouted ? (out.status === "approved" ? "Changes saved. The request was routed again and approved by your rules." : "Changes saved. The request was routed for approval again.") : "Changes saved.",
    };
  }, ["/app"]);
}

export async function setRequestStatusAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    const action = str(fd, "action");
    await setRequestStatus(ctx, str(fd, "id"), action);
    return action === "cancel" ? "Request cancelled." : action === "reopen" ? "Request reopened and routed for approval again." : "Request closed.";
  }, ["/app/requests"]);
}

export async function createEventAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    const id = await createEvent(ctx, str(fd, "requestId"));
    return { redirect: `/app/sourcing/${id}`, message: "Sourcing event created." };
  }, ["/app"]);
}

export async function inviteSuppliersAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    const n = await setInvitations(ctx, str(fd, "eventId"), list(fd, "supplierId"));
    return n ? `${n} supplier(s) added to the invitation list.` : "Choose at least one supplier.";
  }, ["/app/sourcing"]);
}

export async function removeInvitationAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    await removeInvitation(ctx, str(fd, "eventId"), str(fd, "supplierId"));
    return "Removed.";
  }, ["/app/sourcing"]);
}

export async function generateRfqAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    await generateRfq(ctx, str(fd, "eventId"));
    return "RFQ drafted from the request. Review it before sending.";
  }, ["/app/sourcing"]);
}

export async function issueRfqAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    const r = await issueRfq(ctx, str(fd, "eventId"));
    if (!r.failed) return `RFQ emailed to ${r.sent} supplier${r.sent === 1 ? "" : "s"}.`;
    const detail = r.failures.slice(0, 3).join(" ");
    if (!r.sent) throw new ValidationError(`The RFQ was not sent to any supplier. ${detail}`);
    return `RFQ emailed to ${r.sent} supplier${r.sent === 1 ? "" : "s"}. ${r.failed} could not be sent: ${detail} Fix the problem, then send again; suppliers already emailed are not emailed twice.`;
  }, ["/app"]);
}

export async function recordQuoteAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    const r = await recordQuotation(ctx, str(fd, "eventId"), {
      supplierId: str(fd, "supplierId"),
      unitPrice: str(fd, "unitPrice"),
      quantity: str(fd, "quantity"),
      shipping: str(fd, "shipping"),
      taxesFees: str(fd, "taxesFees"),
      moq: str(fd, "moq"),
      paymentTerms: opt(fd, "paymentTerms"),
      deliveryDays: str(fd, "deliveryDays"),
      warrantyMonths: str(fd, "warrantyMonths"),
      certifications: str(fd, "certifications").split(",").map((s) => s.trim()).filter(Boolean),
      conditions: str(fd, "conditions"),
      rawText: opt(fd, "rawText"),
    });
    return r.flags.length ? `Proposal recorded with ${r.flags.length} security flag(s): ${r.flags.map((f) => f.message).join(" ")}` : "Proposal recorded.";
  }, ["/app"]);
}

export async function setEventStatusAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    await setEventStatus(ctx, str(fd, "eventId"), str(fd, "status"));
    return "Status updated.";
  }, ["/app"]);
}

export async function requestAwardAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    await requestAward(ctx, str(fd, "eventId"), str(fd, "supplierId"), str(fd, "note"));
    return "Award sent for approval. Nothing is committed until an approver signs off.";
  }, ["/app"]);
}

export async function requestPurchaseOrderAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    await requestPurchaseOrder(ctx, {
      supplierId: str(fd, "supplierId"),
      requestId: opt(fd, "requestId"),
      item: str(fd, "item"),
      category: opt(fd, "category"),
      department: opt(fd, "department"),
      quantity: str(fd, "quantity"),
      unitPrice: str(fd, "unitPrice"),
      promisedDate: str(fd, "promisedDate"),
    });
    return "Purchase order sent for approval. It is issued once someone whose limit covers it approves.";
  }, ["/app"]);
}

export async function recordDeliveryAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    await recordDelivery(ctx, str(fd, "poId"), { deliveredDate: str(fd, "deliveredDate"), quantity: str(fd, "quantity"), defects: str(fd, "defects") || 0, note: str(fd, "note") });
    return "Delivery recorded. Supplier performance is updated from it.";
  }, ["/app"]);
}

export async function uploadRequestDocumentAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    const file = fd.get("file");
    if (!(file instanceof File) || file.size === 0) throw new ValidationError("Choose a PDF, DOCX or TXT file to upload.");
    await rateLimit(`upload:${ctx.userId}`, 60, 3600);
    await uploadRequestDocument(ctx, str(fd, "requestId"), file.name, new Uint8Array(await file.arrayBuffer()));
    return `${file.name} attached.`;
  }, ["/app/requests"]);
}

export async function deleteRequestDocumentAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    await deleteRequestDocument(ctx, str(fd, "documentId"));
    return "Attachment removed.";
  }, ["/app/requests"]);
}
