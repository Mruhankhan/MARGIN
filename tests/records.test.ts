import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db/client";
import { freshDb, as } from "./helpers";
import { ForbiddenError, NotFoundError, ValidationError } from "@/server/services/context";
import { decideApproval, listApprovals } from "@/server/services/approvals";
import { recordDelivery, requestPurchaseOrder } from "@/server/services/orders";
import { detectDocumentKind, getDocumentFile, listDocuments, uploadSupplierDocument, validateUpload } from "@/server/services/documents";
import { getContract, uploadContract } from "@/server/services/contracts";

beforeEach(async () => {
  await freshDb();
});

const today = () => new Date().toISOString().slice(0, 10);

describe("purchase orders and deliveries", () => {
  async function approvedPo() {
    const buyer = await as("usr_buyer");
    const approvalId = await requestPurchaseOrder(buyer, { supplierId: "sup_vossberg", item: "Bearing 6205", quantity: 1000, unitPrice: 3.4, promisedDate: today() });
    await decideApproval(await as("usr_manager"), approvalId, "approve");
    return (await db().get<{ id: string; po_number: string; approval_id: string; status: string; total: number }>("SELECT id, po_number, approval_id, status, total FROM purchase_orders WHERE approval_id = ?", [approvalId]))!;
  }

  it("issues a purchase order only after someone else approves it", async () => {
    const buyer = await as("usr_buyer");
    const approvalId = await requestPurchaseOrder(buyer, { supplierId: "sup_vossberg", item: "Bearing 6205", quantity: 1000, unitPrice: 3.4 });
    expect(await db().get("SELECT 1 FROM purchase_orders WHERE approval_id = ?", [approvalId])).toBeUndefined();
    await expect(decideApproval(buyer, approvalId, "approve")).rejects.toThrow(ForbiddenError);
    await decideApproval(await as("usr_manager"), approvalId, "approve");
    const po = await db().get<{ total: number; status: string; created_by: string }>("SELECT total, status, created_by FROM purchase_orders WHERE approval_id = ?", [approvalId]);
    expect(po).toMatchObject({ total: 3400, status: "issued", created_by: "usr_manager" });
  });

  it("blocks orders to suppliers with unverified payment changes", async () => {
    await db().run("UPDATE suppliers SET payment_hold = 1 WHERE id = 'sup_vossberg'");
    await expect(requestPurchaseOrder(await as("usr_buyer"), { supplierId: "sup_vossberg", item: "Bearing 6205", quantity: 10, unitPrice: 3 })).rejects.toThrow(/payment details/);
  });

  it("can't create an order for another organization's supplier", async () => {
    await expect(requestPurchaseOrder(await as("usr_b_admin"), { supplierId: "sup_vossberg", item: "Bearing 6205", quantity: 10, unitPrice: 3 })).rejects.toThrow(NotFoundError);
  });

  it("records deliveries and computes performance from them", async () => {
    const po = await approvedPo();
    const buyer = await as("usr_buyer");
    // Defective units need an explanation, so the supplier's record says what went wrong.
    await expect(recordDelivery(buyer, po.id, { deliveredDate: today(), quantity: 600, defects: 6 })).rejects.toThrow(/Describe the defects/);
    await recordDelivery(buyer, po.id, { deliveredDate: today(), quantity: 600, defects: 6, note: "Six housings with cracked flanges" });
    expect((await db().get<{ status: string }>("SELECT status FROM purchase_orders WHERE id = ?", [po.id]))!.status).toBe("partially_delivered");
    await recordDelivery(buyer, po.id, { deliveredDate: today(), quantity: 400 });
    expect((await db().get<{ status: string }>("SELECT status FROM purchase_orders WHERE id = ?", [po.id]))!.status).toBe("delivered");
    await expect(recordDelivery(buyer, po.id, { deliveredDate: today(), quantity: 500 })).rejects.toThrow(/more than the 1000 ordered/);
    const perf = await db().get<{ on_time_rate: number }>("SELECT on_time_rate FROM supplier_performance_records WHERE supplier_id = 'sup_vossberg' AND period = ?", [today().slice(0, 7)]);
    expect(perf?.on_time_rate).toBe(1);
  });

  it("refuses future delivery dates and other organizations' orders", async () => {
    const po = await approvedPo();
    await expect(recordDelivery(await as("usr_buyer"), po.id, { deliveredDate: "2999-01-01", quantity: 1 })).rejects.toThrow(ValidationError);
    await expect(recordDelivery(await as("usr_b_admin"), po.id, { deliveredDate: today(), quantity: 1 })).rejects.toThrow(NotFoundError);
  });

  it("never issues two orders from one approval", async () => {
    const buyer = await as("usr_buyer");
    const approvalId = await requestPurchaseOrder(buyer, { supplierId: "sup_vossberg", item: "Bearing 6205", quantity: 100, unitPrice: 3 });
    await Promise.allSettled([decideApproval(await as("usr_manager"), approvalId, "approve"), decideApproval(await as("usr_finance"), approvalId, "approve")]);
    expect((await db().get<{ c: number }>("SELECT COUNT(*) c FROM purchase_orders WHERE approval_id = ?", [approvalId]))!.c).toBe(1);
    expect((await listApprovals(buyer, "pending")).some((a) => a.id === approvalId)).toBe(false);
  });
});

describe("documents", () => {
  const pdf = new TextEncoder().encode("%PDF-1.4\n% test\n");
  const text = new TextEncoder().encode("Supply agreement between the parties for deep-groove ball bearings.\n1. Payment: Net 45 from invoice date.\n2. Term: twelve months from signature.\n");

  it("identifies files by content, not by name", () => {
    expect(detectDocumentKind(pdf)).toBe("pdf");
    expect(detectDocumentKind(text)).toBe("txt");
    expect(detectDocumentKind(new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03]))).toBeNull(); // a Windows executable
    expect(detectDocumentKind(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00]))).toBeNull(); // a zip that isn't a Word document
    // A text file named .pdf is stored as text, with a matching name.
    expect(validateUpload("invoice.pdf", text)).toMatchObject({ kind: "txt", fileName: "invoice.txt" });
    expect(validateUpload("../../etc/passwd", text).fileName).toBe("passwd.txt");
    expect(() => validateUpload("big.txt", new Uint8Array(5 * 1024 * 1024).fill(65))).toThrow(/4 MB/);
    expect(() => validateUpload("empty.txt", new Uint8Array())).toThrow(/empty/);
  });

  it("stores supplier documents for the owning organization only", async () => {
    const buyer = await as("usr_buyer");
    const id = await uploadSupplierDocument(buyer, "sup_vossberg", "iso-certificate.txt", text);
    expect((await listDocuments(buyer, "supplier", "sup_vossberg")).map((d) => d.id)).toEqual([id]);
    const file = await getDocumentFile(buyer, id);
    expect(Buffer.from(file.data).toString("utf8")).toContain("Net 45");
    await expect(getDocumentFile(await as("usr_b_admin"), id)).rejects.toThrow(NotFoundError);
    await expect(uploadSupplierDocument(await as("usr_b_admin"), "sup_vossberg", "x.txt", text)).rejects.toThrow(NotFoundError);
    await expect(uploadSupplierDocument(await as("usr_finance"), "sup_vossberg", "x.txt", text)).rejects.toThrow(ForbiddenError);
  });

  it("keeps the original contract file with the analyzed contract", async () => {
    const manager = await as("usr_manager");
    const id = await uploadContract(manager, { title: "Bearings supply", supplierId: "sup_vossberg", fileName: "agreement.txt", bytes: text, value: null, startDate: null, endDate: null });
    const c = (await getContract(manager, id)).contract;
    expect(c.document_id).toBeTruthy();
    const file = await getDocumentFile(manager, c.document_id!);
    expect(file.entity_id).toBe(id);
    await expect(uploadContract(manager, { title: "Bad", supplierId: null, fileName: "a.pdf", bytes: new Uint8Array([0x4d, 0x5a, 0x00, 0x01]), value: null, startDate: null, endDate: null })).rejects.toThrow(/PDF, Word/);
  });
});
