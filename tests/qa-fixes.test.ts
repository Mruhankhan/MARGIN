import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db/client";
import { freshDb, as } from "./helpers";
import { ForbiddenError, ValidationError } from "@/server/services/context";
import { decideApproval } from "@/server/services/approvals";
import { requestAward, createRequest } from "@/server/services/procurement";
import { requestOrderFromAward, requestPurchaseOrder, recordDelivery } from "@/server/services/orders";
import { createSupplier, setSupplierStatus } from "@/server/services/suppliers";
import { assertSafeZip } from "@/server/services/contracts";
import { safeReturnTo } from "@/server/security/origin";
import { isRealDate } from "@/shared/dates";

beforeEach(async () => {
  await freshDb();
});

async function awardCartons() {
  const manager = await as("usr_manager");
  await requestAward(manager, "evt_cartons", "sup_alder", "Alder quoted freight; Tamsin did not.");
  const a = await db().get<{ id: string }>("SELECT id FROM approvals WHERE entity_id = 'evt_cartons' AND kind = 'award' AND status = 'pending'");
  await decideApproval(await as("usr_finance"), a!.id, "approve");
}

describe("concurrency found by the QA agents", () => {
  it("five simultaneous 'Raise purchase order' clicks create one pending order (BE-1)", async () => {
    await awardCartons();
    const manager = await as("usr_manager");
    const results = await Promise.allSettled(Array.from({ length: 5 }, () => requestOrderFromAward(manager, "evt_cartons")));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const pending = await db().all("SELECT id FROM approvals WHERE kind = 'purchase_order' AND status = 'pending' AND payload LIKE '%evt_cartons%'");
    expect(pending).toHaveLength(1);
  });

  it("an award approval can't re-award an event, and approving one withdraws the others (BE-2)", async () => {
    const manager = await as("usr_manager");
    const results = await Promise.allSettled(Array.from({ length: 5 }, () => requestAward(manager, "evt_cartons", "sup_alder", "Alder quoted freight; Tamsin did not.")));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    // Even if a second award approval existed (inserted directly), it can't be approved once the event is awarded.
    const first = await db().get<{ id: string }>("SELECT id FROM approvals WHERE entity_id = 'evt_cartons' AND kind = 'award' AND status = 'pending'");
    await db().run("INSERT INTO approvals (id, org_id, kind, entity_type, entity_id, title, summary, amount, required_permission, requested_by, requester_user_id, payload, created_at) SELECT 'apr_dupe', org_id, kind, entity_type, entity_id, title, summary, amount, required_permission, requested_by, requester_user_id, payload, created_at FROM approvals WHERE id = ?", [first!.id]);
    await decideApproval(await as("usr_finance"), first!.id, "approve");
    expect((await db().get<{ status: string }>("SELECT status FROM approvals WHERE id = 'apr_dupe'"))!.status).toBe("superseded");
  });

  it("approving an order re-checks the supplier's payment hold (BE-3)", async () => {
    const buyer = await as("usr_buyer");
    const id = await requestPurchaseOrder(buyer, { supplierId: "sup_vossberg", item: "Bearing 6205", quantity: 40, unitPrice: 3 });
    await db().run("UPDATE suppliers SET payment_hold = 1 WHERE id = 'sup_vossberg'");
    await expect(decideApproval(await as("usr_manager"), id, "approve")).rejects.toThrow(/payment details changed/);
    expect((await db().get<{ status: string }>("SELECT status FROM approvals WHERE id = ?", [id]))!.status).toBe("pending");
    expect(await db().get("SELECT 1 FROM purchase_orders WHERE approval_id = ?", [id])).toBeUndefined();
  });
});

describe("validation found by the QA agents", () => {
  it("refuses impossible dates and quantities that would round to zero (BE-4)", async () => {
    const buyer = await as("usr_buyer");
    expect(isRealDate("2026-02-31")).toBe(false);
    expect(isRealDate("2026-02-28")).toBe(true);
    await expect(requestPurchaseOrder(buyer, { supplierId: "sup_vossberg", item: "Bearing", quantity: 0.0001, unitPrice: 10 })).rejects.toThrow(/at least 0.001/);
    await expect(requestPurchaseOrder(buyer, { supplierId: "sup_vossberg", item: "Bearing", quantity: 5, unitPrice: 10, promisedDate: "2099-02-31" })).rejects.toThrow(/real date/);
    await expect(createRequest(buyer, { title: "Hex bolts M8", category: "Fasteners", department: "Assembly", quantity: 10, unit: "units", recurrence: "one_time", estimatedUnitPrice: 1, neededBy: "next tuesday" })).rejects.toThrow(ValidationError);
  });

  it("refuses receipts dated before the order (BE-7)", async () => {
    const buyer = await as("usr_buyer");
    const id = await requestPurchaseOrder(buyer, { supplierId: "sup_vossberg", item: "Bearing 6205", quantity: 10, unitPrice: 3 });
    await decideApproval(await as("usr_manager"), id, "approve");
    const po = (await db().get<{ id: string }>("SELECT id FROM purchase_orders WHERE approval_id = ?", [id]))!.id;
    await expect(recordDelivery(buyer, po, { deliveredDate: "1990-01-01", quantity: 5 })).rejects.toThrow(/before the order was placed/);
  });
});

describe("security fixes from the QA agents", () => {
  it("return paths can't leave the site, whatever the encoding (SEC-1)", () => {
    for (const bad of ["/\t/evil.example", "/\n/evil.example", "/\r\n/evil", "//evil", "/\\evil", "https://evil.example", " /app"]) expect(safeReturnTo(bad)).toBe("/app");
    expect(safeReturnTo("/app/orders?status=open#top")).toBe("/app/orders?status=open#top");
  });

  it("buyers can't approve suppliers for themselves (SEC-4)", async () => {
    const buyer = await as("usr_buyer");
    await expect(createSupplier(buyer, { name: "Fresh Fake Co", status: "preferred", categories: ["Packaging"] })).rejects.toThrow(ForbiddenError);
    await expect(setSupplierStatus(buyer, "sup_tamsin", "approved")).rejects.toThrow(ForbiddenError);
    await setSupplierStatus(await as("usr_manager"), "sup_tamsin", "approved");
  });

  it("refuses a DOCX that would decompress to a huge document (SEC-3)", () => {
    // A minimal zip: one central-directory entry claiming 100 MB uncompressed from 100 KB, and the end record.
    const name = Buffer.from("word/document.xml");
    const cd = Buffer.alloc(46 + name.length);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt32LE(100 * 1024, 20);
    cd.writeUInt32LE(100 * 1024 * 1024, 24);
    cd.writeUInt16LE(name.length, 28);
    name.copy(cd, 46);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(1, 10);
    eocd.writeUInt32LE(cd.length, 12);
    eocd.writeUInt32LE(0, 16);
    expect(() => assertSafeZip(new Uint8Array(Buffer.concat([cd, eocd])))).toThrow(/expands to far more/);
  });
});

describe("workflow dead ends found by the QA agents", () => {
  it("an approved message that couldn't be emailed can be recorded as sent by a person (CORE-14)", async () => {
    const { markSentManually } = await import("@/server/services/negotiations");
    await decideApproval(await as("usr_finance"), "apr_ridgeline_send", "approve");
    const msg = await db().get<{ id: string; negotiation_id: string; status: string }>("SELECT id, negotiation_id, status FROM negotiation_messages WHERE status = 'send_failed' LIMIT 1");
    expect(msg?.status).toBe("send_failed"); // no mailbox in the fixture
    expect((await db().get<{ status: string }>("SELECT status FROM negotiations WHERE id = ?", [msg!.negotiation_id]))!.status).toBe("awaiting_approval");
    await expect(markSentManually(await as("usr_buyer"), msg!.negotiation_id, msg!.id)).rejects.toThrow(ForbiddenError);
    await markSentManually(await as("usr_finance"), msg!.negotiation_id, msg!.id);
    expect((await db().get<{ delivery_status: string }>("SELECT delivery_status FROM negotiation_messages WHERE id = ?", [msg!.id]))!.delivery_status).toBe("sent_manually");
    expect((await db().get<{ status: string }>("SELECT status FROM negotiations WHERE id = ?", [msg!.negotiation_id]))!.status).toBe("awaiting_supplier");
  });

  it("a contract whose auto-renewal clause was revised can be sent for execution (CORE-15)", async () => {
    const { uploadContract, getContract, reviewClause, requestExecution } = await import("@/server/services/contracts");
    const manager = await as("usr_manager");
    const text = "Supply agreement between Fixture Manufacturing A and Alder & Finch Packaging.\n\n1. Term. This agreement has a term of 12 months.\n\n2. Renewal. This agreement renews automatically for successive 12-month terms unless either party gives notice.\n\n3. Payment. Net 30.";
    const out = await uploadContract(manager, { title: "Cartons supply", supplierId: "sup_alder", fileName: "cartons.txt", bytes: new TextEncoder().encode(text), value: 40000, startDate: "2027-01-01", endDate: "2027-12-31" });
    const id = typeof out === "string" ? out : (out as { id: string }).id;
    const { clauses } = await getContract(manager, id);
    for (const c of clauses.filter((x) => x.severity !== "info")) await reviewClause(manager, c.id, c.policy_violation ? "resolved" : "accepted");
    await requestExecution(manager, id);
    expect((await db().get<{ status: string }>("SELECT status FROM contracts WHERE id = ?", [id]))!.status).toBe("pending_execution");
  });

  it("contract end dates come after start dates (CORE-17)", async () => {
    const { uploadContract } = await import("@/server/services/contracts");
    await expect(uploadContract(await as("usr_manager"), { title: "Backwards", supplierId: "sup_alder", fileName: "b.txt", bytes: new TextEncoder().encode("Supply agreement between Fixture Manufacturing A and Alder & Finch Packaging.\n\n1. Term. This agreement has a term of 12 months.\n\n2. Payment. Net 30 from the invoice date.\n\n3. Delivery. The supplier delivers to Plant 2."), value: 1000, startDate: "2027-01-01", endDate: "2026-06-01" })).rejects.toThrow(/after the start date/);
  });
});
