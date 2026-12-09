"use server";

import { run, str, opt, list, type ActionResult } from "./result";
import { createSupplier, setSupplierStatus, setSupplierRisk, addSupplierNote, updatePaymentDetails, verifyPaymentDetails, verifyCertification, updateSupplier, setSupplierArchived, addContact, updateContact, removeContact, setContactVerified } from "@/server/services/suppliers";
import { uploadSupplierDocument, deleteSupplierDocument } from "@/server/services/documents";
import { ValidationError } from "@/server/services/context";
import { DiscoveryUnavailableError, searchCompanies } from "@/server/integrations/discovery/opencorporates";
import { rateLimit } from "@/server/security/rate-limit";

export async function createSupplierAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    const id = await createSupplier(ctx, {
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
  return run(async (ctx) => {
    await setSupplierStatus(ctx, str(fd, "id"), str(fd, "status"));
    return "Status updated.";
  }, ["/app"]);
}

export async function setSupplierRiskAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    await setSupplierRisk(ctx, str(fd, "id"), str(fd, "risk"));
    return "Risk classification updated.";
  }, ["/app"]);
}

export async function addSupplierNoteAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    await addSupplierNote(ctx, str(fd, "id"), str(fd, "note"));
    return "Note added to the relationship history.";
  }, ["/app/suppliers"]);
}

export async function updatePaymentDetailsAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    const r = await updatePaymentDetails(ctx, str(fd, "id"), { bankName: str(fd, "bankName"), accountNumber: str(fd, "accountNumber"), routing: str(fd, "routing") });
    if (r.unchanged) return "These details match what is on file.";
    return r.changed ? "Payment details changed. Payments and commitments to this supplier are on hold until another person verifies the change." : "Payment details recorded. Only a fingerprint is stored.";
  }, ["/app"]);
}

export async function verifyPaymentDetailsAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    await verifyPaymentDetails(ctx, str(fd, "id"));
    return "Payment details verified. Hold released.";
  }, ["/app"]);
}

export async function verifyCertificationAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    await verifyCertification(ctx, str(fd, "certId"));
    return "Certification marked verified.";
  }, ["/app"]);
}

export async function updateSupplierAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    await updateSupplier(ctx, str(fd, "id"), {
      name: str(fd, "name"),
      description: str(fd, "description"),
      website: opt(fd, "website"),
      city: opt(fd, "city"),
      country: opt(fd, "country"),
      region: opt(fd, "region"),
      categories: str(fd, "categories").split(",").map((s) => s.trim()).filter(Boolean),
      minOrderQty: opt(fd, "minOrderQty"),
      leadTimeDays: opt(fd, "leadTimeDays"),
    });
    return "Supplier details saved.";
  }, ["/app"]);
}

export async function setSupplierArchivedAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    const archived = str(fd, "archived") === "1";
    await setSupplierArchived(ctx, str(fd, "id"), archived);
    return archived ? "Supplier archived. It no longer appears in lists or sourcing, and its history is kept." : "Supplier restored.";
  }, ["/app"]);
}

const contactInput = (fd: FormData) => ({ name: str(fd, "name"), email: str(fd, "email"), phone: str(fd, "phone"), role: str(fd, "role") });

export async function addContactAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    await addContact(ctx, str(fd, "supplierId"), contactInput(fd));
    return "Contact added. Verify it once you've confirmed the address with the supplier through a channel you already trust.";
  }, ["/app"]);
}

export async function updateContactAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    await updateContact(ctx, str(fd, "contactId"), contactInput(fd));
    return "Contact saved.";
  }, ["/app"]);
}

export async function removeContactAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    await removeContact(ctx, str(fd, "contactId"));
    return "Contact removed.";
  }, ["/app"]);
}

export async function setContactVerifiedAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    const verified = str(fd, "verified") === "1";
    await setContactVerified(ctx, str(fd, "contactId"), verified);
    return verified ? "Contact marked as verified." : "Contact marked as unverified.";
  }, ["/app"]);
}

export async function uploadSupplierDocumentAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    const file = fd.get("file");
    if (!(file instanceof File) || file.size === 0) throw new ValidationError("Choose a PDF, DOCX or TXT file to upload.");
    await rateLimit(`upload:${ctx.userId}`, 60, 3600);
    await uploadSupplierDocument(ctx, str(fd, "supplierId"), file.name, new Uint8Array(await file.arrayBuffer()));
    return `${file.name} uploaded.`;
  }, ["/app"]);
}

export async function deleteSupplierDocumentAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    await deleteSupplierDocument(ctx, str(fd, "documentId"));
    return "Document deleted.";
  }, ["/app"]);
}

/**
 * Adds a supplier from a company-registry record. The record is looked up again on the server
 * (form values are not trusted) and only registry facts are copied: name, country and reference.
 */
export async function importRegistryCompanyAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    await rateLimit(`registry:${ctx.orgId}`, 30, 300);
    const jurisdiction = str(fd, "jurisdiction");
    const number = str(fd, "companyNumber");
    let match;
    try {
      match = (await searchCompanies(str(fd, "query") || number)).find((c) => c.jurisdiction === jurisdiction && c.companyNumber === number);
    } catch (err) {
      if (err instanceof DiscoveryUnavailableError) throw new ValidationError(err.message);
      throw err;
    }
    if (!match) throw new ValidationError("That company could not be found in the registry again. Search once more.");
    const id = await createSupplier(
      ctx,
      { name: match.name, description: `Registered company ${match.jurisdiction.toUpperCase()} ${match.companyNumber}${match.address ? `, ${match.address}` : ""}. Capabilities not yet confirmed.`, country: match.jurisdiction.split("_")[0].toUpperCase(), categories: ["Unclassified"], status: "prospect", contactEmail: "" },
      { source: "opencorporates", externalRef: `${match.jurisdiction}/${match.companyNumber}` },
    );
    return { redirect: `/app/suppliers/${id}`, message: "Supplier added from the company registry. Add a contact and categories next." };
  }, ["/app"]);
}
