import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db/client";
import { freshDb, as } from "./helpers";
import { ForbiddenError, NotFoundError, ValidationError } from "@/server/services/context";
import { decideApproval } from "@/server/services/approvals";
import { createEvent, createRequest, recordQuotation, requestAward, setEventStatus, updateRequest } from "@/server/services/procurement";
import { acknowledgeOrder, cancelOrder, getOrder, listOrders, orderForEvent, recordDelivery, requestOrderFromAward, sendOrder } from "@/server/services/orders";
import { deleteRequestDocument, getDocumentFile, listDocuments, uploadRequestDocument } from "@/server/services/documents";
import { commandCenter, spendReport } from "@/server/services/intelligence";

beforeEach(async () => {
  await freshDb();
});

const today = () => new Date().toISOString().slice(0, 10);
const base = { title: "Hex bolts M8 x 40, zinc", category: "Fasteners", department: "Assembly", quantity: 100, unit: "units", recurrence: "one_time", specifications: "DIN 933, 8.8", estimatedUnitPrice: 10 };

async function approvalsFor(entityId: string) {
  return db().all<{ id: string; status: string; amount: number }>("SELECT id, status, amount FROM approvals WHERE entity_id = ? ORDER BY created_at", [entityId]);
}

describe("editing a purchase request", () => {
  it("routes the request again when its value changes, and withdraws the old approval", async () => {
    const buyer = await as("usr_buyer");
    const id = await createRequest(buyer, base); // $1,000: under the threshold, approved by policy
    expect((await db().get<{ status: string }>("SELECT status FROM purchase_requests WHERE id = ?", [id]))!.status).toBe("approved");

    const up = await updateRequest(buyer, id, { ...base, quantity: 10000 }); // $100,000: needs a person
    expect(up).toEqual({ rerouted: true, status: "pending_approval" });
    const [first] = await approvalsFor(id);
    expect(first).toMatchObject({ status: "pending", amount: 100000 });

    await updateRequest(buyer, id, { ...base, quantity: 9000 });
    const after = await approvalsFor(id);
    expect(after.map((a) => a.status)).toEqual(["superseded", "pending"]);
    expect(after[1].amount).toBe(90000);

    // Text-only edits to an approved request keep it approved.
    const small = await createRequest(buyer, { ...base, title: "Washers M8 flat" });
    expect(await updateRequest(buyer, small, { ...base, title: "Washers M8 flat", specifications: "DIN 125, zinc" })).toEqual({ rerouted: false, status: "approved" });
    const audit = await db().get<{ detail: string }>("SELECT detail FROM audit_events WHERE entity_id = ? AND action = 'request.updated'", [small]);
    expect(JSON.parse(audit!.detail).changed).toEqual(["specifications"]);
  });

  it("resubmits a rejected request when it is edited", async () => {
    const buyer = await as("usr_buyer");
    const id = await createRequest(buyer, { ...base, quantity: 10000 });
    const [a] = await approvalsFor(id);
    await decideApproval(await as("usr_manager"), a.id, "reject", "Split into two deliveries");
    expect((await db().get<{ status: string }>("SELECT status FROM purchase_requests WHERE id = ?", [id]))!.status).toBe("rejected");
    expect(await updateRequest(buyer, id, { ...base, quantity: 6000 })).toEqual({ rerouted: true, status: "pending_approval" });
  });

  it("is refused for people without the right, other organizations, and once sourcing starts", async () => {
    const buyer = await as("usr_buyer");
    const id = await createRequest(buyer, base);
    await expect(updateRequest(await as("usr_finance"), id, base)).rejects.toThrow(ForbiddenError);
    await expect(updateRequest(await as("usr_b_admin"), id, base)).rejects.toThrow(NotFoundError);
    await createEvent(await as("usr_manager"), id);
    await expect(updateRequest(buyer, id, { ...base, quantity: 5 })).rejects.toThrow(/sourcing can't be edited|Sourcing has started/);
  });
});

describe("sourcing event status", () => {
  it("can't change an awarded event, and cancelling withdraws a pending award", async () => {
    const manager = await as("usr_manager");
    await requestAward(manager, "evt_cartons", "sup_alder", "Alder quoted freight; Tamsin did not.");
    await expect(setEventStatus(manager, "evt_cartons", "collecting")).rejects.toThrow(/award is waiting/);
    await setEventStatus(manager, "evt_cartons", "cancelled");
    const award = await db().get<{ status: string }>("SELECT status FROM approvals WHERE entity_id = 'evt_cartons' AND kind = 'award'");
    expect(award!.status).toBe("superseded");
    await expect(setEventStatus(manager, "evt_cartons", "evaluating")).rejects.toThrow(/reopened as a draft/);
    await expect(recordQuotation(manager, "evt_cartons", { supplierId: "sup_alder", unitPrice: 1.5 })).rejects.toThrow(/cancelled/);

    await requestAward(manager, "evt_steel", "sup_ridgeline", "Lowest landed cost, mill certs included.");
    const a = await db().get<{ id: string }>("SELECT id FROM approvals WHERE entity_id = 'evt_steel' AND kind = 'award' AND status = 'pending'");
    await decideApproval(await as("usr_finance"), a!.id, "approve");
    await expect(setEventStatus(manager, "evt_steel", "cancelled")).rejects.toThrow(/final/);
  });

  it("marks quotations received after the response date as late", async () => {
    const out = await recordQuotation(await as("usr_manager"), "evt_cartons", { supplierId: "sup_alder", unitPrice: 1.7, quantity: 20000 });
    expect(out.late).toBe(true); // the fixture's response date for evt_cartons is in the past
    const onTime = await recordQuotation(await as("usr_manager"), "evt_orings", { supplierId: "sup_pacifica", unitPrice: 0.5, quantity: 50000 });
    expect(onTime.late).toBe(false);
  });
});

describe("purchase order lifecycle", () => {
  async function awardedOrder() {
    const manager = await as("usr_manager");
    const finance = await as("usr_finance");
    await requestAward(manager, "evt_cartons", "sup_alder", "Alder quoted freight; Tamsin did not.");
    const award = await db().get<{ id: string }>("SELECT id FROM approvals WHERE entity_id = 'evt_cartons' AND kind = 'award' AND status = 'pending'");
    await decideApproval(finance, award!.id, "approve");
    const approvalId = await requestOrderFromAward(manager, "evt_cartons");
    await decideApproval(finance, approvalId, "approve");
    const po = await db().get<{ id: string }>("SELECT id FROM purchase_orders WHERE approval_id = ?", [approvalId]);
    return po!.id;
  }

  it("orders from an award at the quoted price and freight, once", async () => {
    const id = await awardedOrder();
    const { order } = await getOrder(await as("usr_buyer"), id);
    expect(order).toMatchObject({ unit_price: 1.86, quantity: 20000, shipping: 380, total: 37580, status: "issued", event_id: "evt_cartons", supplier_name: "Alder & Finch Packaging" });
    await expect(requestOrderFromAward(await as("usr_manager"), "evt_cartons")).rejects.toThrow(/already issued/);
    expect((await orderForEvent(await as("usr_manager"), "evt_cartons")).order?.id).toBe(id);
  });

  it("records the supplier's acknowledgement once", async () => {
    const id = await awardedOrder();
    const buyer = await as("usr_buyer");
    await acknowledgeOrder(buyer, id, { supplierReference: "SO-48213", confirmedDate: today() });
    const { order } = await getOrder(buyer, id);
    expect(order).toMatchObject({ status: "acknowledged", supplier_reference: "SO-48213" });
    await expect(acknowledgeOrder(buyer, id, {})).rejects.toThrow(/already recorded/);
    await expect(acknowledgeOrder(await as("usr_finance"), id, {})).rejects.toThrow(ForbiddenError);
  });

  it("cancels an order outright, or closes it short, and keeps spend honest", async () => {
    const id = await awardedOrder();
    const manager = await as("usr_manager");
    const before = (await spendReport(manager)).total;
    await recordDelivery(manager, id, { deliveredDate: today(), quantity: 5000, note: "First pallet" });
    await expect(cancelOrder(manager, id, "")).rejects.toThrow(ValidationError);
    expect(await cancelOrder(manager, id, "Requirement reduced after redesign")).toBe("closed_short");
    const { order } = await getOrder(manager, id);
    expect(order).toMatchObject({ status: "closed_short", total: 5000 * 1.86 + 380, original_total: 37580 });
    expect((await spendReport(manager)).total).toBeCloseTo(before - 37580 + (5000 * 1.86 + 380), 2);
    await expect(recordDelivery(manager, id, { deliveredDate: today(), quantity: 10 })).rejects.toThrow(/closed/);

    // A plain purchase order with nothing received is cancelled and leaves spend entirely.
    const buyer = await as("usr_buyer");
    const { requestPurchaseOrder } = await import("@/server/services/orders");
    const aid = await requestPurchaseOrder(buyer, { supplierId: "sup_vossberg", item: "Bearing 6205", quantity: 10, unitPrice: 3 });
    await decideApproval(manager, aid, "approve");
    const po2 = (await db().get<{ id: string }>("SELECT id FROM purchase_orders WHERE approval_id = ?", [aid]))!.id;
    const withIt = (await commandCenter(manager)).metrics.spend;
    expect(await cancelOrder(buyer, po2, "Ordered against the wrong item")).toBe("cancelled");
    expect((await commandCenter(manager)).metrics.spend).toBeCloseTo(withIt - 30, 2);
    expect((await listOrders(buyer)).find((o) => o.id === po2)?.status).toBe("cancelled");
  });

  it("reports an email that wasn't sent as not sent, and records why", async () => {
    const id = await awardedOrder();
    const out = await sendOrder(await as("usr_admin"), id); // no mailbox in the fixture
    expect(out.ok).toBe(false);
    expect(out.message).toMatch(/No mailbox is connected/);
    const row = await db().get<{ sent_at: string | null; send_error: string | null }>("SELECT sent_at, send_error FROM purchase_orders WHERE id = ?", [id]);
    expect(row!.sent_at).toBeNull();
    expect(row!.send_error).toMatch(/No mailbox/);
    await expect(sendOrder(await as("usr_buyer"), id)).rejects.toThrow(ForbiddenError); // buyers can't send communications
  });

  it("keeps orders inside their organization", async () => {
    const id = await awardedOrder();
    const other = await as("usr_b_admin");
    await expect(getOrder(other, id)).rejects.toThrow(NotFoundError);
    await expect(cancelOrder(other, id, "Not ours to cancel")).rejects.toThrow(NotFoundError);
    expect((await listOrders(other)).some((o) => o.id === id)).toBe(false);
  });
});

describe("request attachments", () => {
  it("are added by the requester, readable in the organization only, and removable only by those allowed", async () => {
    const buyer = await as("usr_buyer");
    const id = await createRequest(buyer, base);
    const docId = await uploadRequestDocument(buyer, id, "drawing.txt", new TextEncoder().encode("Drawing VH-220 rev D, sealing face Ra 1.6"));
    expect((await listDocuments(await as("usr_finance"), "purchase_request", id)).map((d) => d.file_name)).toEqual(["drawing.txt"]);
    await expect(getDocumentFile(await as("usr_b_admin"), docId)).rejects.toThrow(NotFoundError);
    await expect(uploadRequestDocument(buyer, id, "evil.exe", new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03]))).rejects.toThrow(/PDF, Word/);
    await expect(deleteRequestDocument(await as("usr_finance"), docId)).rejects.toThrow(ForbiddenError);
    await deleteRequestDocument(buyer, docId);
    expect(await listDocuments(buyer, "purchase_request", id)).toEqual([]);
  });
});
