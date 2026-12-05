"use server";

import { run, str, opt, list, bool, type ActionResult } from "./result";
import { createNegotiation, changeMode, startNegotiation, prepareCounter, recordSupplierResponse, simulateSupplierReply, requestAcceptance, resolveEscalation, cancelNegotiation, addInternalNote } from "@/server/services/negotiations";
import type { NegotiationMode } from "@/server/domain/policy";

export async function createNegotiationAction(_: ActionResult | null, fd: FormData) {
  return run((ctx) => {
    const id = createNegotiation(ctx, {
      supplierId: str(fd, "supplierId"),
      requestId: opt(fd, "requestId"),
      objective: str(fd, "objective"),
      mode: str(fd, "mode") || "copilot",
      baselinePrice: str(fd, "baselinePrice"),
      initialOffer: str(fd, "initialOffer"),
      targetPrice: str(fd, "targetPrice"),
      maxPrice: str(fd, "maxPrice"),
      quantity: str(fd, "quantity"),
      quantityPeriod: str(fd, "quantityPeriod") || "month",
      requiredPaymentTerms: str(fd, "requiredPaymentTerms") || "Net 30",
      maxContractMonths: str(fd, "maxContractMonths") || "12",
      maxRounds: str(fd, "maxRounds") || "5",
      strategy: str(fd, "strategy"),
      allowedConcessions: list(fd, "concessions"),
    });
    return { redirect: `/app/negotiations/${id}`, message: "Negotiation created." };
  }, ["/app"]);
}

export async function changeModeAction(_: ActionResult | null, fd: FormData) {
  return run((ctx) => {
    changeMode(ctx, str(fd, "id"), str(fd, "mode") as NegotiationMode);
    return "Mode updated and recorded with your authorization.";
  }, ["/app"]);
}

export async function startNegotiationAction(_: ActionResult | null, fd: FormData) {
  return run((ctx) => {
    startNegotiation(ctx, str(fd, "id"));
    return "Negotiation started.";
  }, ["/app"]);
}

export async function prepareCounterAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    const price = opt(fd, "price");
    const r = await prepareCounter(ctx, str(fd, "id"), price ? { price: Number(price) } : {});
    return r.needsApproval
      ? `Counteroffer at $${r.price.toFixed(2)} drafted and sent to Approvals. It will not be sent until approved.`
      : `Counteroffer at $${r.price.toFixed(2)} sent within delegated limits (sandbox outbox).`;
  }, ["/app"]);
}

export async function recordSupplierResponseAction(_: ActionResult | null, fd: FormData) {
  return run((ctx) => {
    const r = recordSupplierResponse(ctx, str(fd, "id"), {
      price: str(fd, "price"),
      paymentTerms: opt(fd, "paymentTerms"),
      contractMonths: str(fd, "contractMonths"),
      exclusivity: bool(fd, "exclusivity"),
      autoRenewal: bool(fd, "autoRenewal"),
      message: str(fd, "message"),
      senderEmail: opt(fd, "senderEmail"),
    });
    if (r.flags.length) return `Response recorded with security flags: ${r.flags.map((f) => f.message).join(" ")}`;
    return r.recommendation.kind === "escalate" ? "Response recorded. It includes terms outside policy, so the negotiation was escalated to a person." : `Response recorded. ${r.recommendation.summary}`;
  }, ["/app"]);
}

export async function simulateReplyAction(_: ActionResult | null, fd: FormData) {
  return run((ctx) => {
    simulateSupplierReply(ctx, str(fd, "id"));
    return "Simulated supplier reply added. It is labelled as simulated everywhere it appears.";
  }, ["/app"]);
}

export async function requestAcceptanceAction(_: ActionResult | null, fd: FormData) {
  return run((ctx) => {
    requestAcceptance(ctx, str(fd, "id"));
    return "Acceptance sent for commitment approval.";
  }, ["/app"]);
}

export async function resolveEscalationAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    const action = str(fd, "action") === "cancel" ? "cancel" : "counter_without_terms";
    const r = await resolveEscalation(ctx, str(fd, "id"), action, str(fd, "note"));
    if (!r) return "Negotiation cancelled.";
    return r.needsApproval ? `Counter at $${r.price.toFixed(2)} without the prohibited terms drafted and sent to Approvals.` : `Counter at $${r.price.toFixed(2)} without the prohibited terms sent (sandbox outbox).`;
  }, ["/app"]);
}

export async function cancelNegotiationAction(_: ActionResult | null, fd: FormData) {
  return run((ctx) => {
    cancelNegotiation(ctx, str(fd, "id"), str(fd, "reason"));
    return "Negotiation cancelled.";
  }, ["/app"]);
}

export async function addNoteAction(_: ActionResult | null, fd: FormData) {
  return run((ctx) => {
    addInternalNote(ctx, str(fd, "id"), str(fd, "text"));
    return "Note added. Internal notes are never sent to the supplier.";
  }, ["/app/negotiations"]);
}
