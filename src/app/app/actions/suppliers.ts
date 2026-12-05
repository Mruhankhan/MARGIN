"use server";

import { run, str, opt, list, type ActionResult } from "./result";
import { createSupplier, setSupplierStatus, setSupplierRisk, addSupplierNote, updatePaymentDetails, verifyPaymentDetails, verifyCertification } from "@/server/services/suppliers";

export async function createSupplierAction(_: ActionResult | null, fd: FormData) {
  return run((ctx) => {
    const id = createSupplier(ctx, {
      name: str(fd, "name"),
      description: str(fd, "description"),
      website: opt(fd, "website"),
      city: opt(fd, "city"),
      country: opt(fd, "country"),
      region: opt(fd, "region"),
      categories: [...list(fd, "categories"), ...str(fd, "otherCategories").split(",").map((s) => s.trim()).filter(Boolean)],
      status: str(fd, "status") || "prospect",
      minOrderQty: opt(fd, "minOrderQty"),
      leadTimeDays: opt(fd, "leadTimeDays"),
      contactName: opt(fd, "contactName"),
      contactEmail: str(fd, "contactEmail"),
    });
    return { redirect: `/app/suppliers/${id}`, message: "Supplier added." };
  }, ["/app"]);
}

export async function setSupplierStatusAction(_: ActionResult | null, fd: FormData) {
  return run((ctx) => {
    setSupplierStatus(ctx, str(fd, "id"), str(fd, "status"));
    return "Status updated.";
  }, ["/app"]);
}

export async function setSupplierRiskAction(_: ActionResult | null, fd: FormData) {
  return run((ctx) => {
    setSupplierRisk(ctx, str(fd, "id"), str(fd, "risk"));
    return "Risk classification updated.";
  }, ["/app"]);
}

export async function addSupplierNoteAction(_: ActionResult | null, fd: FormData) {
  return run((ctx) => {
    addSupplierNote(ctx, str(fd, "id"), str(fd, "note"));
    return "Note added to the relationship history.";
  }, ["/app/suppliers"]);
}

export async function updatePaymentDetailsAction(_: ActionResult | null, fd: FormData) {
  return run((ctx) => {
    const r = updatePaymentDetails(ctx, str(fd, "id"), { bankName: str(fd, "bankName"), accountNumber: str(fd, "accountNumber"), routing: str(fd, "routing") });
    return !r.changed ? "These details match what is on file." : "Payment details changed. Payments and commitments to this supplier are on hold until another person verifies the change.";
  }, ["/app"]);
}

export async function verifyPaymentDetailsAction(_: ActionResult | null, fd: FormData) {
  return run((ctx) => {
    verifyPaymentDetails(ctx, str(fd, "id"));
    return "Payment details verified. Hold released.";
  }, ["/app"]);
}

export async function verifyCertificationAction(_: ActionResult | null, fd: FormData) {
  return run((ctx) => {
    verifyCertification(ctx, str(fd, "certId"));
    return "Certification marked verified.";
  }, ["/app"]);
}
