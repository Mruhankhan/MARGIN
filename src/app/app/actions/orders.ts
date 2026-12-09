"use server";

import { acknowledgeOrder, cancelOrder, requestOrderFromAward, sendOrder } from "@/server/services/orders";
import { ValidationError } from "@/server/services/context";
import { run, str, type ActionResult } from "./result";

export async function orderFromAwardAction(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return run(async (ctx) => {
    await requestOrderFromAward(ctx, str(fd, "eventId"), { promisedDate: str(fd, "promisedDate") || null });
    return "Purchase order sent for approval with the awarded price and terms. It is issued once someone whose limit covers it approves.";
  }, ["/app"]);
}

export async function acknowledgeOrderAction(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return run(async (ctx) => {
    await acknowledgeOrder(ctx, str(fd, "id"), { supplierReference: str(fd, "supplierReference"), confirmedDate: str(fd, "confirmedDate") });
    return "Acknowledgement recorded.";
  }, ["/app"]);
}

export async function cancelOrderAction(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return run(async (ctx) => {
    const status = await cancelOrder(ctx, str(fd, "id"), str(fd, "reason"));
    return status === "closed_short" ? "The open remainder was cancelled. The order is closed at the quantity received." : "Order cancelled. It no longer counts toward spend.";
  }, ["/app"]);
}

export async function sendOrderAction(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return run(async (ctx) => {
    const out = await sendOrder(ctx, str(fd, "id"));
    // The failure is already recorded on the order; report it to the person as an error, not a success.
    if (!out.ok) throw new ValidationError(`Not sent. ${out.message}`);
    return out.message;
  }, ["/app"]);
}
