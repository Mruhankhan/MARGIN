import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// A cookie jar standing in for the browser, so the real session code runs end to end.
const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
  headers: async () => new Headers({ "user-agent": "vitest" }),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));

import { db } from "@/server/db/client";
import { freshDb } from "./helpers";
import { startFakeIssuer, type FakeIssuer, type FakeUser } from "./fake-oidc";
import { beginGoogleFlow, completeGoogleFlow } from "@/server/auth/google";
import { resolveAccount } from "@/server/services/identity";
import { createSession, getCtx, getSession, membershipsFor, selectMembership, signOut } from "@/server/auth/session";
import { createOrganization, setupProgress } from "@/server/services/organizations";
import { acceptInvitation, inviteMember, previewInvitation, renewInvitation, revokeInvitation, setMemberStatus, updateMember, InvitationError } from "@/server/services/members";
import { addContact, createSupplier, getSupplier, listSuppliers } from "@/server/services/suppliers";
import { createRequest, getRequest, listRequests } from "@/server/services/procurement";
import { decideApproval, listApprovals } from "@/server/services/approvals";
import { ctxForUser, ForbiddenError, NotFoundError, type Ctx } from "@/server/services/context";
import { uploadSupplierDocument } from "@/server/services/documents";
import { GET as downloadDocument } from "@/app/app/documents/[id]/route";

const CLIENT_ID = "margin-test-client";
let issuer: FakeIssuer;

beforeAll(async () => {
  issuer = await startFakeIssuer(CLIENT_ID, "margin-test-secret");
  vi.stubEnv("GOOGLE_CLIENT_ID", CLIENT_ID);
  vi.stubEnv("GOOGLE_CLIENT_SECRET", "margin-test-secret");
  vi.stubEnv("GOOGLE_OIDC_ISSUER", issuer.url);
  vi.stubEnv("APP_URL", "http://localhost:3000");
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await issuer.close();
});
beforeEach(async () => {
  await freshDb({ empty: true });
  jar.clear();
});

const person = (n: string, over: Partial<FakeUser> = {}): FakeUser => ({ sub: `google-${n}`, email: `${n}@acme-industrial.example`, email_verified: true, name: n[0].toUpperCase() + n.slice(1), ...over });

/** The full Google round trip: authorization URL, consent at the provider, callback, token validation. */
async function googleSignIn(user: FakeUser, tamper?: Parameters<FakeIssuer["authorize"]>[2]) {
  const { url, flow } = await beginGoogleFlow({ returnTo: "/app", invite: null });
  expect(url.origin).toBe(issuer.url);
  const callback = issuer.authorize(url, user, tamper);
  return completeGoogleFlow(callback, flow);
}

async function signIn(user: FakeUser) {
  const identity = await googleSignIn(user);
  const r = await resolveAccount(identity);
  if (!r.ok) throw new Error(r.code);
  jar.clear();
  const memberships = await membershipsFor(r.accountId);
  await createSession(r.accountId, memberships.length === 1 ? { userId: memberships[0].user_id, orgId: memberships[0].org_id } : null);
  return { accountId: r.accountId, email: r.email, name: identity.name };
}

const orgInput = { name: "Acme Industrial", industry: "manufacturing", companySize: "51-200", country: "United States", approvalLimit: 25000, approvalThreshold: 5000, maxTotalPurchase: 200000, maxContractValue: 500000 };

async function ctxOf(userId: string): Promise<Ctx> {
  return (await ctxForUser(userId))!;
}

describe("Scenario A: sign up with Google, create an organization and submit the first request", () => {
  it("works end to end, and the request waits for someone else's approval", async () => {
    const founder = await signIn(person("dana"));
    expect((await getSession())?.ctx).toBeNull(); // signed in, but no organization yet
    const { userId, orgId } = await createOrganization(founder.accountId, orgInput);
    const session = (await getSession())!;
    const ctx = await selectMembership(session, userId);
    expect(ctx).toMatchObject({ orgId, role: "admin", approvalLimit: 25000 });
    expect((await getCtx())?.userId).toBe(userId);

    // A brand-new organization starts empty: no suppliers, requests or demo data.
    expect(await listSuppliers(ctx)).toEqual([]);
    expect(await listRequests(ctx)).toEqual([]);
    expect(await setupProgress(ctx)).toMatchObject({ supplierAdded: false, requestCreated: false, teamInvited: false });

    const supplierId = await createSupplier(ctx, { name: "Keller Fasteners", website: "keller-fasteners.example", categories: ["Fasteners"], contactName: "Sales", contactEmail: "sales@keller-fasteners.example" });
    await addContact(ctx, supplierId, { name: "Mira Keller", email: "mira@keller-fasteners.example", role: "Owner" });
    expect((await getSupplier(ctx, supplierId)).contacts.length).toBeGreaterThanOrEqual(1);

    const requestId = await createRequest(ctx, { title: "M8 stainless bolts", category: "Fasteners", department: "Maintenance", quantity: 4000, unit: "units", recurrence: "one_time", estimatedUnitPrice: 2.5 });
    expect((await getRequest(ctx, requestId)).request.status).toBe("pending_approval"); // $10,000 > $5,000 threshold
    const approval = (await listApprovals(ctx)).find((a) => a.entity_id === requestId)!;
    await expect(decideApproval(ctx, approval.id, "approve")).rejects.toThrow(/different person/);
    expect(await setupProgress(ctx)).toMatchObject({ supplierAdded: true, requestCreated: true });
  });

  it("signs the same Google account into the same account every time (no duplicates)", async () => {
    const a = await signIn(person("dana"));
    const b = await signIn(person("dana", { name: "Dana O." }));
    expect(b.accountId).toBe(a.accountId);
    expect((await db().get<{ c: number }>("SELECT COUNT(*) c FROM accounts"))!.c).toBe(1);
  });

  it("refuses unverified emails and a second Google account claiming the same address", async () => {
    expect(await resolveAccount(await googleSignIn(person("eve", { email_verified: false })))).toEqual({ ok: false, code: "email_unverified" });
    await signIn(person("dana"));
    expect(await resolveAccount(await googleSignIn(person("dana", { sub: "google-someone-else" })))).toEqual({ ok: false, code: "account_conflict" });
  });

  it("rejects ID tokens with a wrong nonce, a wrong audience or an expired lifetime", async () => {
    await expect(googleSignIn(person("dana"), { nonce: "replayed" })).rejects.toThrow();
    await expect(googleSignIn(person("dana"), { audience: "another-app" })).rejects.toThrow();
    await expect(googleSignIn(person("dana"), { expiresIn: -600 })).rejects.toThrow();
  });

  it("never sends the user to the provider without PKCE, state and nonce", async () => {
    const { url } = await beginGoogleFlow({ returnTo: "/app", invite: null });
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("state")).toBeTruthy();
    expect(url.searchParams.get("nonce")).toBeTruthy();
    expect(url.searchParams.get("redirect_uri")).toBe("http://localhost:3000/auth/google/callback");
  });
});

describe("Scenario B: invite an employee", () => {
  async function orgWithAdmin() {
    const admin = await signIn(person("dana"));
    const { userId, orgId } = await createOrganization(admin.accountId, orgInput);
    return { admin: await ctxOf(userId), orgId };
  }

  it("lets the invited person join with exactly the role and limit they were given", async () => {
    const { admin, orgId } = await orgWithAdmin();
    const inv = await inviteMember(admin, { email: "Sam@Acme-Industrial.example", role: "buyer", approvalLimit: 0 });
    expect(await previewInvitation(inv.token)).toMatchObject({ status: "valid", orgName: "Acme Industrial" });
    const sam = await signIn(person("sam"));
    const { userId } = await acceptInvitation(inv.token, { id: sam.accountId, email: sam.email, name: sam.name });
    const ctx = await ctxOf(userId);
    expect(ctx).toMatchObject({ orgId, role: "buyer", approvalLimit: 0 });
    await expect(acceptInvitation(inv.token, { id: sam.accountId, email: sam.email, name: sam.name })).rejects.toMatchObject({ code: "invitation_used" });
  });

  it("refuses the invitation for a different Google account, an expired link and a withdrawn link", async () => {
    const { admin } = await orgWithAdmin();
    const inv = await inviteMember(admin, { email: "sam@acme-industrial.example", role: "buyer" });
    const mallory = await signIn(person("mallory"));
    await expect(acceptInvitation(inv.token, { id: mallory.accountId, email: mallory.email, name: "Mallory" })).rejects.toMatchObject({ code: "invitation_email_mismatch" });

    await db().run("UPDATE invitations SET expires_at = now() - interval '1 minute' WHERE id = ?", [inv.invitationId]);
    const sam = await signIn(person("sam"));
    await expect(acceptInvitation(inv.token, { id: sam.accountId, email: sam.email, name: "Sam" })).rejects.toMatchObject({ code: "invitation_expired" });

    const renewed = await renewInvitation(admin, inv.invitationId);
    await expect(acceptInvitation(inv.token, { id: sam.accountId, email: sam.email, name: "Sam" })).rejects.toBeInstanceOf(InvitationError); // the old link is dead
    await revokeInvitation(admin, (await db().get<{ id: string }>("SELECT id FROM invitations WHERE accepted_at IS NULL AND revoked_at IS NULL"))!.id);
    await expect(acceptInvitation(renewed.token, { id: sam.accountId, email: sam.email, name: "Sam" })).rejects.toMatchObject({ code: "invitation_used" });
    await expect(acceptInvitation("not-a-real-token", { id: sam.accountId, email: sam.email, name: "Sam" })).rejects.toMatchObject({ code: "invitation_invalid" });
  });

  it("does not let someone join an existing organization just by signing in", async () => {
    await orgWithAdmin();
    const outsider = await signIn(person("sam"));
    expect(await membershipsFor(outsider.accountId)).toEqual([]);
    expect((await getSession())?.ctx).toBeNull();
  });
});

describe("Scenario C: approval workflow across two people", () => {
  it("routes a request to a colleague whose limit covers it", async () => {
    const dana = await signIn(person("dana"));
    const { userId: danaId } = await createOrganization(dana.accountId, orgInput);
    const admin = await ctxOf(danaId);
    const inv = await inviteMember(admin, { email: "sam@acme-industrial.example", role: "buyer", approvalLimit: 0 });
    const sam = await signIn(person("sam"));
    const { userId: samId } = await acceptInvitation(inv.token, { id: sam.accountId, email: sam.email, name: sam.name });
    const buyer = await ctxOf(samId);

    const requestId = await createRequest(buyer, { title: "Safety gloves", category: "PPE", department: "Warehouse", quantity: 2000, unit: "pairs", recurrence: "one_time", estimatedUnitPrice: 6 });
    const approval = (await listApprovals(admin)).find((a) => a.entity_id === requestId)!;
    expect(approval.amount).toBe(12000);
    await decideApproval(admin, approval.id, "approve", "Fine");
    expect((await getRequest(buyer, requestId)).request.status).toBe("approved");
    const audit = await db().get<{ actor_id: string; authorization_basis: string }>("SELECT actor_id, authorization_basis FROM audit_events WHERE action = 'approval.approved' AND entity_id = ?", [requestId]);
    expect(audit).toMatchObject({ actor_id: danaId });
  });
});

describe("Scenario D: tenant isolation", () => {
  it("keeps every record, action and document inside its organization", async () => {
    const a = await signIn(person("dana"));
    const { userId: aId } = await createOrganization(a.accountId, orgInput);
    const b = await signIn(person("rival", { email: "rival@other.example" }));
    const { userId: bId } = await createOrganization(b.accountId, { ...orgInput, name: "Rival Foods", industry: "food_production" });
    const ctxA = await ctxOf(aId);
    const ctxB = await ctxOf(bId);

    const supplierId = await createSupplier(ctxA, { name: "Keller Fasteners", categories: ["Fasteners"] });
    const requestId = await createRequest(ctxA, { title: "M8 bolts", category: "Fasteners", department: "Maintenance", quantity: 100, unit: "units", recurrence: "one_time", estimatedUnitPrice: 1 });
    const docId = await uploadSupplierDocument(ctxA, supplierId, "certificate.txt", new TextEncoder().encode("ISO 9001 certificate for Keller Fasteners."));

    expect(await listSuppliers(ctxB)).toEqual([]);
    await expect(getSupplier(ctxB, supplierId)).rejects.toThrow(NotFoundError);
    await expect(getRequest(ctxB, requestId)).rejects.toThrow(NotFoundError);
    await expect(addContact(ctxB, supplierId, { name: "Intruder", email: "x@x.example" })).rejects.toThrow(NotFoundError);
    await expect(setMemberStatus(ctxB, aId, "suspended")).rejects.toThrow(NotFoundError);
    await expect(updateMember(ctxB, aId, { role: "viewer", approvalLimit: 0 })).rejects.toThrow(NotFoundError);

    // The download route: B's session asks for A's document by id.
    jar.clear();
    await createSession(b.accountId, { userId: bId, orgId: ctxB.orgId });
    const denied = await downloadDocument(new Request(`http://localhost/app/documents/${docId}`), { params: Promise.resolve({ id: docId }) });
    expect(denied.status).toBe(404);
    jar.clear();
    await createSession(a.accountId, { userId: aId, orgId: ctxA.orgId });
    const allowed = await downloadDocument(new Request(`http://localhost/app/documents/${docId}`), { params: Promise.resolve({ id: docId }) });
    expect(allowed.status).toBe(200);
    expect(allowed.headers.get("content-disposition")).toMatch(/^attachment;/);
    expect(allowed.headers.get("content-security-policy")).toMatch(/sandbox/);
    expect(allowed.headers.get("x-content-type-options")).toBe("nosniff");
    jar.clear();
    const anonymous = await downloadDocument(new Request(`http://localhost/app/documents/${docId}`), { params: Promise.resolve({ id: docId }) });
    expect(anonymous.status).toBe(401);
  });

  it("never lets a session switch into an organization the account doesn't belong to", async () => {
    const a = await signIn(person("dana"));
    await createOrganization(a.accountId, orgInput);
    const b = await signIn(person("rival", { email: "rival@other.example" }));
    const { userId: bId } = await createOrganization(b.accountId, { ...orgInput, name: "Rival Foods" });
    jar.clear();
    await createSession(a.accountId, null);
    await expect(selectMembership((await getSession())!, bId)).rejects.toThrow();
  });
});

describe("Scenario E: unauthorized actions", () => {
  async function team() {
    const dana = await signIn(person("dana"));
    const { userId: danaId } = await createOrganization(dana.accountId, orgInput);
    const admin = await ctxOf(danaId);
    const join = async (n: string, role: string, approvalLimit = 0) => {
      const inv = await inviteMember(admin, { email: `${n}@acme-industrial.example`, role, approvalLimit });
      const acct = await signIn(person(n));
      return ctxOf((await acceptInvitation(inv.token, { id: acct.accountId, email: acct.email, name: acct.name })).userId);
    };
    return { admin, buyer: await join("sam", "buyer"), viewer: await join("vic", "viewer"), manager: await join("max", "procurement_manager", 1000) };
  }

  it("never lets an employee raise their own access", async () => {
    const { admin, buyer, manager } = await team();
    await expect(updateMember(buyer, buyer.userId, { role: "admin", approvalLimit: 1e9 })).rejects.toThrow(ForbiddenError);
    await expect(updateMember(manager, manager.userId, { role: "procurement_manager", approvalLimit: 1e9 })).rejects.toThrow(ForbiddenError);
    await expect(inviteMember(buyer, { email: "friend@acme-industrial.example", role: "admin" })).rejects.toThrow(ForbiddenError);
    await expect(updateMember(admin, admin.userId, { role: "admin", approvalLimit: 1e9 })).rejects.toThrow(/own/);
    await expect(setMemberStatus(admin, admin.userId, "removed")).rejects.toThrow();
  });

  it("keeps viewers read-only and limits approvals to the approver's limit", async () => {
    const { buyer, viewer, manager } = await team();
    await expect(createSupplier(viewer, { name: "Nope Ltd", categories: ["X1"] })).rejects.toThrow(ForbiddenError);
    await expect(createRequest(viewer, { title: "Paper", category: "Office", department: "Admin", quantity: 1, unit: "box", recurrence: "one_time", estimatedUnitPrice: 1 })).rejects.toThrow(ForbiddenError);
    const requestId = await createRequest(buyer, { title: "Pallet racking", category: "Facilities", department: "Warehouse", quantity: 10, unit: "bays", recurrence: "one_time", estimatedUnitPrice: 900 });
    const approval = (await listApprovals(manager)).find((a) => a.entity_id === requestId)!;
    await expect(decideApproval(manager, approval.id, "approve")).rejects.toThrow(/exceeds your approval limit/);
  });

  it("cuts off a suspended member's session at once", async () => {
    const { admin, buyer } = await team();
    jar.clear();
    await createSession(buyer.accountId!, { userId: buyer.userId, orgId: buyer.orgId });
    expect((await getCtx())?.userId).toBe(buyer.userId);
    await setMemberStatus(admin, buyer.userId, "suspended");
    expect(await getCtx()).toBeNull();
    expect(await ctxForUser(buyer.userId)).toBeNull();
  });
});

describe("Sessions", () => {
  it("expires idle sessions and ends them on sign-out", async () => {
    const dana = await signIn(person("dana"));
    await createOrganization(dana.accountId, orgInput);
    expect(await getSession()).not.toBeNull();
    await db().run("UPDATE sessions SET expires_at = now() - interval '1 second'");
    expect(await getSession()).toBeNull();

    await signIn(person("dana"));
    expect(await getSession()).not.toBeNull();
    await signOut();
    expect(await getSession()).toBeNull();
    expect((await db().get<{ c: number }>("SELECT COUNT(*) c FROM sessions WHERE expires_at > now()"))!.c).toBe(0);
  });

  it("stores only a hash of the session token", async () => {
    await signIn(person("dana"));
    const token = [...jar.values()][0];
    expect(await db().get("SELECT 1 FROM sessions WHERE id = ?", [token])).toBeUndefined();
  });
});
