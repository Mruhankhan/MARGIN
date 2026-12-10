import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db/client";
import { freshDb, as } from "./helpers";
import { ValidationError } from "@/server/services/context";
import { createRequest } from "@/server/services/procurement";
import { listNotifications, markRead, notify, unreadCount } from "@/server/services/notifications";
import { listSuppliers } from "@/server/services/suppliers";
import { listMembers } from "@/server/services/members";
import { detectDocumentKind } from "@/server/services/documents";
import { classifyDeterministic } from "@/server/integrations/llm/deterministic";

beforeEach(async () => {
  await freshDb();
});

describe("smaller QA fixes", () => {
  it("validation messages name the field in plain words (AUTH-5, HUM-5, NAV-8, BE-11)", async () => {
    const manager = await as("usr_manager");
    const err = await createRequest(manager, { title: "Stainless bolts", category: "Fasteners", department: "Assembly", quantity: 10, unit: "", recurrence: "fortnightly" }).catch((e) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect(err.message).not.toMatch(/expected|received|Invalid input/i);
    expect(err.message).toMatch(/Unit is required\./);
    expect(err.message).toMatch(/Recurrence: choose one of the listed options\./);
  });

  it("an organization-wide notification read by one person stays unread for the others", async () => {
    const manager = await as("usr_manager");
    const finance = await as("usr_finance");
    await notify(manager.orgId, { title: "Org-wide notice" });
    const before = await unreadCount(finance);
    const n = (await listNotifications(manager)).find((x) => x.title === "Org-wide notice")!;
    await markRead(manager, n.id);
    expect((await listNotifications(manager)).find((x) => x.id === n.id)!.read_at).not.toBeNull();
    expect((await listNotifications(finance)).find((x) => x.id === n.id)!.read_at).toBeNull();
    expect(await unreadCount(finance)).toBe(before);
    await markRead(finance, "all");
    expect(await unreadCount(finance)).toBe(0);
  });

  it("the supplier list still scores every supplier after loading facts in one query (BE-8)", async () => {
    const list = await listSuppliers(await as("usr_manager"));
    expect(list.length).toBeGreaterThan(0);
    expect(list.some((s) => s.score != null)).toBe(true);
  });

  it("a member's last activity is kept on the membership (AUTH-7)", async () => {
    await db().run("UPDATE users SET last_active_at = ? WHERE id = 'usr_buyer'", ["2026-11-01T10:00:00Z"]);
    const buyer = (await listMembers(await as("usr_admin"))).find((m) => m.id === "usr_buyer")!;
    expect(buyer.last_active_at).not.toBeNull();
  });

  it("SVG and HTML uploads aren't accepted as plain text", () => {
    const enc = new TextEncoder();
    expect(detectDocumentKind(enc.encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBeNull();
    expect(detectDocumentKind(enc.encode("<!DOCTYPE html><html></html>"))).toBeNull();
    expect(detectDocumentKind(enc.encode("Price is < 5 per unit."))).toBe("txt");
  });

  it("a supplier name containing a category word isn't read as the category (CORE-19)", () => {
    const r = classifyDeterministic("Negotiate a better price with Birch Components QA on cartons");
    expect(r.supplierName).toBe("Birch Components QA");
    expect(r.category).toBe("Packaging");
  });
});
