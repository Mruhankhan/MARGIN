"use server";

import { getInbound, setInboundStatus } from "@/server/services/mail";
import { ValidationError } from "@/server/services/context";

import { run, str, opt, list, bool, type ActionResult } from "./result";
import { createNegotiation, changeMode, startNegotiation, prepareCounter, recordSupplierResponse, requestAcceptance, resolveEscalation, cancelNegotiation, addInternalNote, retrySend, markSentManually } from "@/server/services/negotiations";
import type { NegotiationMode } from "@/server/domain/policy";

export async function createNegotiationAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    const id = await createNegotiation(ctx, {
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
  return run(async (ctx) => {
    await changeMode(ctx, str(fd, "id"), str(fd, "mode") as NegotiationMode);
    return "Mode updated and recorded with your authorization.";
  }, ["/app"]);
}

export async function startNegotiationAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    await startNegotiation(ctx, str(fd, "id"));
    return "Negotiation started.";
  }, ["/app"]);
}

export async function prepareCounterAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    const price = opt(fd, "price");
    const r = await prepareCounter(ctx, str(fd, "id"), price ? { price: Number(price) } : {});
    return r.needsApproval
      ? `Counteroffer at $${r.price.toFixed(2)} drafted and sent to Approvals. It will not be sent until approved.`
      : r.send?.sent
        ? `Counteroffer at $${r.price.toFixed(2)} emailed to ${r.send.to} within delegated limits.`
        : `Counteroffer at $${r.price.toFixed(2)} was approved within delegated limits but not sent: ${r.send && !r.send.sent ? r.send.reason : "unknown reason"}`;
  }, ["/app"]);
}

export async function recordSupplierResponseAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    const id = str(fd, "id");
    const inboundId = opt(fd, "inboundId");
    // When recording from a received email, its text and sender come from the stored email, not the form.
    const inbound = inboundId ? await getInbound(ctx, inboundId) : null;
    if (inbound && (inbound.entity_type !== "negotiation" || inbound.entity_id !== id)) throw new ValidationError("That email belongs to a different conversation.");
    const r = await recordSupplierResponse(
      ctx,
      id,
      {
        price: str(fd, "price"),
        paymentTerms: opt(fd, "paymentTerms"),
        contractMonths: str(fd, "contractMonths"),
        exclusivity: bool(fd, "exclusivity"),
        autoRenewal: bool(fd, "autoRenewal"),
        message: inbound ? inbound.body.slice(0, 20000) : str(fd, "message"),
        senderEmail: inbound ? inbound.from_address : opt(fd, "senderEmail"),
      },
      { inboundEmailId: inbound?.id },
    );
    if (inbound) await setInboundStatus(ctx, inbound.id, "recorded");
    if (r.flags.length) return `Response recorded with security flags: ${r.flags.map((f) => f.message).join(" ")}`;
    return r.recommendation.kind === "escalate" ? "Response recorded. It includes terms outside policy, so the negotiation was escalated to a person." : `Response recorded. ${r.recommendation.summary}`;
  }, ["/app"]);
}

export async function requestAcceptanceAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    await requestAcceptance(ctx, str(fd, "id"));
    return "Acceptance sent for commitment approval.";
  }, ["/app"]);
}

export async function resolveEscalationAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    const action = str(fd, "action") === "cancel" ? "cancel" : "counter_without_terms";
    const r = await resolveEscalation(ctx, str(fd, "id"), action, str(fd, "note"));
    if (!r) return "Negotiation cancelled.";
    if (r.needsApproval) return `Counter at $${r.price.toFixed(2)} without the prohibited terms drafted and sent to Approvals.`;
    return r.send?.sent ? `Counter at $${r.price.toFixed(2)} without the prohibited terms emailed to ${r.send.to}.` : `Counter at $${r.price.toFixed(2)} prepared but not sent: ${r.send && !r.send.sent ? r.send.reason : "unknown reason"}`;
  }, ["/app"]);
}

export async function cancelNegotiationAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    await cancelNegotiation(ctx, str(fd, "id"), str(fd, "reason"));
    return "Negotiation cancelled.";
  }, ["/app"]);
}

export async function addNoteAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    await addInternalNote(ctx, str(fd, "id"), str(fd, "text"));
    return "Note added. Internal notes are never sent to the supplier.";
  }, ["/app/negotiations"]);
}

export async function dismissInboundAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    await setInboundStatus(ctx, str(fd, "inboundId"), "dismissed");
    return "Email dismissed. It stays in the record but needs no action.";
  }, ["/app"]);
}

export async function markSentManuallyAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    await markSentManually(ctx, str(fd, "id"), str(fd, "messageId"));
    return "Recorded as sent by you. Record the supplier's reply when it arrives.";
  }, ["/app"]);
}

export async function retrySendAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    const r = await retrySend(ctx, str(fd, "id"), str(fd, "messageId"));
    if (!r.sent) throw new ValidationError(`Still not sent: ${r.reason}`);
    return `Sent to ${r.to} from ${r.from}.`;
  }, ["/app"]);
}
