"use server";

import { run, str, opt, list, bool, type ActionResult } from "./result";
import { createRequest, setRequestStatus, createEvent, setInvitations, removeInvitation, generateRfq, issueRfq, recordQuotation, setEventStatus, requestAward, DuplicateRequestError } from "@/server/services/procurement";

export async function createRequestAction(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const res = await run((ctx) => {
    const id = createRequest(ctx, {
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
      requiredCertifications: list(fd, "certifications"),
      maxLeadTimeDays: str(fd, "maxLeadTimeDays"),
      confirmDuplicate: bool(fd, "confirmDuplicate"),
    });
    return { redirect: `/app/requests/${id}`, message: "Request submitted." };
  }, ["/app"]).catch((e) => {
    if (e instanceof DuplicateRequestError) return { ok: false, error: e.message } as ActionResult;
    throw e;
  });
  return res;
}

export async function setRequestStatusAction(_: ActionResult | null, fd: FormData) {
  return run((ctx) => {
    setRequestStatus(ctx, str(fd, "id"), str(fd, "status"));
    return "Status updated.";
  }, ["/app/requests"]);
}

export async function createEventAction(_: ActionResult | null, fd: FormData) {
  return run((ctx) => {
    const id = createEvent(ctx, str(fd, "requestId"));
    return { redirect: `/app/sourcing/${id}`, message: "Sourcing event created." };
  }, ["/app"]);
}

export async function inviteSuppliersAction(_: ActionResult | null, fd: FormData) {
  return run((ctx) => {
    const n = setInvitations(ctx, str(fd, "eventId"), list(fd, "supplierId"));
    return n ? `${n} supplier(s) added to the invitation list.` : "Choose at least one supplier.";
  }, ["/app/sourcing"]);
}

export async function removeInvitationAction(_: ActionResult | null, fd: FormData) {
  return run((ctx) => {
    removeInvitation(ctx, str(fd, "eventId"), str(fd, "supplierId"));
    return "Removed.";
  }, ["/app/sourcing"]);
}

export async function generateRfqAction(_: ActionResult | null, fd: FormData) {
  return run((ctx) => {
    generateRfq(ctx, str(fd, "eventId"));
    return "RFQ drafted from the request. Review it before sending.";
  }, ["/app/sourcing"]);
}

export async function issueRfqAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    const r = await issueRfq(ctx, str(fd, "eventId"));
    return r.sandbox ? `RFQ recorded for ${r.sent} supplier(s) in the sandbox outbox. No email was delivered because no email provider is connected.` : `RFQ sent to ${r.sent} supplier(s).`;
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
  return run((ctx) => {
    setEventStatus(ctx, str(fd, "eventId"), str(fd, "status"));
    return "Status updated.";
  }, ["/app"]);
}

export async function requestAwardAction(_: ActionResult | null, fd: FormData) {
  return run((ctx) => {
    requestAward(ctx, str(fd, "eventId"), str(fd, "supplierId"), str(fd, "note"));
    return "Award sent for approval. Nothing is committed until an approver signs off.";
  }, ["/app"]);
}
