/**
 * End-to-end check in a real browser against a production build:
 * Google sign-up (through a local OpenID provider), organization onboarding, a supplier,
 * a purchase request routed for approval, an invitation accepted by a second person,
 * and that person's approval. Also checks security headers and console errors.
 *
 * Needs: `npm run build` first, and E2E_DATABASE_URL pointing at an empty PostgreSQL
 * database whose name contains "e2e" (it is wiped). Run with `npm run e2e`.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync } from "node:fs";
import { chromium, type Page } from "playwright";
import { createPostgresDb, migrate } from "../src/server/db/client";
import { startFakeIssuer } from "../tests/fake-oidc";

const PORT = Number(process.env.E2E_PORT ?? 3100);
const BASE = `http://localhost:${PORT}`;
const OUT = "test-results/e2e";
const steps: string[] = [];
const consoleErrors: string[] = [];
const openPages: Page[] = [];

function check(cond: unknown, what: string): asserts cond {
  if (!cond) throw new Error(`FAILED: ${what}`);
  steps.push(`ok  ${what}`);
}

async function waitForServer(proc: ChildProcess) {
  for (let i = 0; i < 120; i++) {
    if (proc.exitCode != null) throw new Error("The Next.js server exited during startup.");
    try {
      if ((await fetch(`${BASE}/api/health`)).ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("The Next.js server did not become healthy.");
}

async function shot(page: Page, name: string) {
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true, caret: "initial" });
}

async function main() {
  const dbUrl = process.env.E2E_DATABASE_URL;
  if (!dbUrl || !/e2e/i.test(new URL(dbUrl).pathname)) throw new Error('Set E2E_DATABASE_URL to a database whose name contains "e2e" (it will be wiped).');
  mkdirSync(OUT, { recursive: true });

  const d = createPostgresDb(dbUrl);
  await d.exec("DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;");
  await migrate(d);

  const issuer = await startFakeIssuer("margin-e2e", "margin-e2e-secret");
  const server = spawn("npx", ["next", "start", "-p", String(PORT)], {
    env: {
      ...process.env,
      NODE_ENV: "production",
      DATABASE_URL: dbUrl,
      APP_URL: BASE,
      AUTH_SECRET: "e2e-auth-secret-0123456789abcdef0123456789abcdef",
      TOKEN_ENCRYPTION_KEY: "e2e-token-key-0123456789abcdef0123456789abcdef",
      GOOGLE_CLIENT_ID: "margin-e2e",
      GOOGLE_CLIENT_SECRET: "margin-e2e-secret",
      GOOGLE_OIDC_ISSUER: issuer.url,
      MARGIN_LLM: "off",
    },
    stdio: ["ignore", "pipe", "pipe"],
    detached: true, // its own process group, so the whole server tree can be stopped
  });
  server.stderr?.on("data", (b: Buffer) => process.stderr.write(b));
  const browser = await chromium.launch();
  try {
    await waitForServer(server);

    // Security headers on a server-rendered page.
    const res = await fetch(`${BASE}/login`);
    const csp = res.headers.get("content-security-policy") ?? "";
    check(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/.test(csp), "login page sends a nonce-based Content Security Policy");
    check(res.headers.get("strict-transport-security"), "HSTS is set in production");
    check(res.headers.get("x-frame-options") === "DENY", "pages can't be framed");
    const anon = await fetch(`${BASE}/app`, { redirect: "manual" });
    check(anon.status === 307 && anon.headers.get("location")?.includes("/login"), "signed-out visitors are sent to sign in");

    // Person 1 signs up and creates the organization.
    const owner = await browser.newContext();
    const page = await owner.newPage();
    openPages.push(page);
    page.on("console", (m) => m.type() === "error" && consoleErrors.push(`[owner] ${m.text()}`));
    issuer.nextUser = { sub: "e2e-dana", email: "dana@acme-e2e.example", email_verified: true, name: "Dana Ortiz" };
    await page.goto(`${BASE}/signup`);
    await shot(page, "01-signup");
    await page.getByRole("link", { name: "Sign up with Google" }).click();
    await page.waitForURL(/\/onboarding/);
    check(true, "Google sign-up lands on onboarding for a new account");
    await shot(page, "02-onboarding");
    await page.fill('input[name="name"]', "Acme E2E Manufacturing");
    await page.fill('input[name="country"]', "United States");
    await page.fill('input[name="approvalThreshold"]', "5000");
    await page.fill('input[name="approvalLimit"]', "50000");
    await page.getByRole("button", { name: "Create organization" }).click();
    await page.waitForURL(/\/app\/setup/);
    check(await page.getByText("Getting started").first().isVisible(), "organization created; getting-started page shown");

    // First sign-in: the guided tour opens on its own and teaches with real pages.
    const welcome = page.getByRole("dialog", { name: "Welcome to Margin" });
    await welcome.waitFor({ timeout: 15000 });
    check(true, "the first visit opens the Margin tour");
    await shot(page, "03a-tour-welcome");
    await welcome.getByRole("button", { name: "Start the tour" }).click();
    const reqStep = page.getByRole("dialog", { name: "Every purchase starts as a request" });
    await reqStep.waitFor({ timeout: 15000 });
    await page.waitForURL(/\/app\/requests$/, { timeout: 15000 });
    await page.locator(".tour[data-ready]").waitFor({ timeout: 15000 });
    check(true, "the tour takes you to Purchase Requests and spotlights New request");
    await page.waitForTimeout(600);
    await shot(page, "03b-tour-spotlight");
    await page.locator('[data-tour="new-request"]').click();
    const formStep = page.getByRole("dialog", { name: "Describe the need in plain terms" });
    await formStep.waitFor({ timeout: 15000 });
    await page.waitForURL(/\/app\/requests\/new$/, { timeout: 15000 });
    await page.locator(".tour[data-ready]").waitFor({ timeout: 15000 });
    check(true, "clicking the spotlighted control moves the tour forward");
    await formStep.getByRole("button", { name: "Back" }).click();
    await reqStep.waitFor({ timeout: 15000 });
    await page.waitForURL(/\/app\/requests$/, { timeout: 15000 });
    await page.locator(".tour[data-ready]").waitFor({ timeout: 15000 });
    check(true, "Back returns to the previous step");
    await reqStep.getByRole("button", { name: "Next" }).click();
    await formStep.waitFor({ timeout: 15000 });
    await page.waitForURL(/\/app\/requests\/new$/, { timeout: 15000 });
    await page.locator(".tour[data-ready]").waitFor({ timeout: 15000 });
    await formStep.getByRole("button", { name: "Skip tutorial" }).click();
    await formStep.waitFor({ state: "detached" });
    await page.reload();
    await page.waitForTimeout(2000);
    check((await page.getByRole("dialog").count()) === 0, "a skipped tour doesn't reopen on the next visit");
    await page.getByLabel("Help and tutorials").click();
    await page.getByRole("button", { name: /Continue the tour/ }).click();
    await formStep.waitFor({ timeout: 15000 });
    await page.locator(".tour[data-ready]").waitFor({ timeout: 15000 });
    check(true, "Help continues the tour where it stopped");
    await page.keyboard.press("Escape");
    await formStep.waitFor({ state: "detached" });
    await page.goto(`${BASE}/app/learn`);
    check(await page.getByText(/Stopped at step \d+ of \d+/).first().isVisible(), "Learn Margin shows saved progress");
    await shot(page, "03c-learn");
    await page.goto(`${BASE}/app/setup`);
    await shot(page, "03-setup");

    // A supplier with a contact.
    await page.goto(`${BASE}/app/suppliers/new`);
    await page.fill('input[name="name"]', "Keller Fasteners");
    await page.fill('input[name="website"]', "keller-fasteners.example");
    const otherCats = page.locator('input[name="otherCategories"]');
    if (await otherCats.count()) await otherCats.fill("Fasteners");
    await page.fill('input[name="contactEmail"]', "sales@keller-fasteners.example");
    await page.getByRole("button", { name: /Add supplier|Save supplier|Create supplier/ }).click();
    await page.waitForURL(/\/app\/suppliers\/sup_/);
    check(await page.getByRole("heading", { name: "Keller Fasteners" }).isVisible(), "supplier created");
    await shot(page, "04-supplier");

    // A request above the threshold.
    await page.goto(`${BASE}/app/requests/new`);
    await page.fill('input[name="title"]', "M8 stainless bolts");
    await page.fill('input[name="category"]', "Fasteners");
    await page.locator('select[name="department"]').selectOption({ index: 1 });
    await page.fill('input[name="quantity"]', "4000");
    await page.fill('input[name="estimatedUnitPrice"]', "2.5");
    await page.getByRole("button", { name: /Submit request|Create request/ }).click();
    await page.waitForURL(/\/app\/requests\/pr_/);
    check(await page.getByText("Pending approval").first().isVisible(), "request over the threshold waits for approval");
    await shot(page, "05-request");
    const requestUrl = page.url();

    // Every page in the app renders for a new organization (catches SQL and rendering errors).
    const pages = ["/app", "/app/setup", "/app/activity", "/app/notifications", "/app/requests", "/app/discovery", "/app/suppliers", "/app/sourcing", "/app/comparisons", "/app/negotiations", "/app/negotiations/new", "/app/contracts", "/app/contracts/upload", "/app/performance", "/app/opportunities", "/app/market", "/app/approvals", "/app/reports", "/app/policies", "/app/people", "/app/integrations", "/app/settings", "/app/search?q=bolts"];
    for (const path of pages) {
      const r = await page.goto(`${BASE}${path}`);
      const broken = (await page.getByText("This page couldn't load").count()) > 0;
      check(r?.status() === 200 && !broken, `${path} renders`);
    }
    await page.goto(`${BASE}/app/suppliers`);
    await page.getByRole("link", { name: "Keller Fasteners" }).first().click();
    await page.waitForURL(/\/app\/suppliers\/sup_/, { timeout: 10_000 });
    check(await page.getByRole("heading", { name: "Keller Fasteners" }).isVisible(), "in-app navigation from a list opens the detail page");
    const probe = await owner.newPage(); // its expected 404 would otherwise count as a console error
    const missing = await probe.goto(`${BASE}/app/suppliers/sup_doesnotexist`);
    check(missing?.status() === 404, "a record that doesn't exist returns 404");
    await probe.close();
    await page.goto(`${BASE}/app`);
    await shot(page, "05b-command-center");

    // Invite a finance approver.
    await page.goto(`${BASE}/app/people`);
    await page.fill('input[name="email"]', "fin@acme-e2e.example");
    await page.locator('select[name="role"]').first().selectOption("finance_approver");
    await page.locator('input[name="approvalLimit"]').last().fill("100000");
    await page.getByRole("button", { name: "Send invitation" }).click();
    const linkBox = page.getByLabel("Invitation link");
    await linkBox.waitFor();
    const inviteLink = await linkBox.inputValue();
    check(inviteLink.startsWith(`${BASE}/invite/`), "invitation link created (no mailbox connected, so it's shown to copy)");
    await shot(page, "06-people");

    // Person 2 accepts the invitation and approves the request.
    const second = await browser.newContext();
    const p2 = await second.newPage();
    openPages.push(p2);
    p2.on("console", (m) => m.type() === "error" && consoleErrors.push(`[approver] ${m.text()}`));
    issuer.nextUser = { sub: "e2e-fin", email: "fin@acme-e2e.example", email_verified: true, name: "Farah Iqbal" };
    await p2.goto(inviteLink);
    await shot(p2, "07-invite");
    await p2.getByRole("link", { name: "Accept with Google" }).click();
    await p2.waitForURL(/\/app(\/|$|\?)/);
    check(true, "invited person joined and reached the app");
    const welcome2 = p2.getByRole("dialog", { name: "Welcome to Margin" });
    await welcome2.waitFor({ timeout: 15000 });
    await welcome2.getByRole("button", { name: "Not now" }).click();
    await welcome2.waitFor({ state: "detached" });
    check(true, "an invited member gets the tour too and can put it off");
    await p2.goto(`${BASE}/app/approvals`);
    await shot(p2, "08-approvals");
    await p2.getByRole("button", { name: "Approve" }).first().click();
    await p2.waitForURL(/decided=/);
    check(await p2.getByText(/Request approved; sourcing can start/).isVisible(), "the approver sees what the approval did");
    await p2.goto(requestUrl);
    check(await p2.getByText("Approved under your organization's rules.").isVisible(), "the approver's decision updated the request");
    await shot(p2, "09-request-approved");

    // Rejecting really rejects (a QA agent found Reject recorded as Approve): a second request, refused with a reason.
    await page.goto(`${BASE}/app/requests/new`);
    await page.fill('input[name="title"]', "Spare motor brushes");
    await page.fill('input[name="category"]', "Electrical");
    await page.locator('select[name="department"]').selectOption({ index: 1 });
    await page.fill('input[name="quantity"]', "1000");
    await page.fill('input[name="estimatedUnitPrice"]', "9");
    await page.getByRole("button", { name: /Submit request/ }).click();
    await page.waitForURL(/\/app\/requests\/pr_/);
    const rejectUrl = page.url();
    await p2.goto(`${BASE}/app/approvals`);
    const card = p2.locator(".gov-queue > *").filter({ hasText: "Spare motor brushes" }).first();
    await card.locator('[name="note"]').fill("Use the stock in the Plant 2 store first");
    await card.getByRole("button", { name: "Reject" }).click();
    await p2.waitForURL(/decided=/);
    await p2.goto(rejectUrl);
    check(await p2.getByText(/^Rejected/).first().isVisible(), "Reject records a rejection, not an approval");

    // Scenario C: the finance approver can approve but can't run sourcing.
    check((await p2.getByRole("button", { name: "Start sourcing" }).count()) === 0, "a finance approver isn't offered sourcing actions");

    // Scenario B, continued: source, compare, award, order, confirm, receive.
    await page.goto(requestUrl);
    await page.getByRole("button", { name: "Start sourcing" }).click();
    await page.waitForURL(/\/app\/sourcing\/(?!new)[^/]+$/);
    const eventUrl = page.url();
    check(true, "a sourcing event is created from the approved request");
    await page.getByRole("checkbox", { name: /Keller Fasteners/ }).check();
    await page.getByRole("button", { name: /Add selected|Add suppliers|Add to the list/ }).click();
    await page.getByText(/added to the invitation list/).waitFor({ timeout: 15000 });
    check(true, "a supplier is invited to the event");
    await page.getByRole("button", { name: "Record a proposal" }).click();
    await page.locator('select[name="supplierId"]').selectOption({ label: "Keller Fasteners" });
    await page.fill('input[name="unitPrice"]', "2.4");
    await page.fill('input[name="quantity"]', "4000");
    await page.fill('input[name="shipping"]', "120");
    await page.fill('input[name="taxesFees"]', "0");
    await page.fill('input[name="deliveryDays"]', "10");
    await page.fill('input[name="paymentTerms"]', "Net 30");
    await page.getByRole("button", { name: "Record proposal" }).click();
    await page.getByRole("link", { name: /Compare 1 proposal/ }).waitFor({ timeout: 15000 });
    check(true, "a supplier proposal is recorded");
    await page.goto(eventUrl.replace("/sourcing/", "/comparisons/"));
    check(await page.getByText("Keller Fasteners").first().isVisible(), "the comparison lists the proposal");
    await shot(page, "09b-comparison");
    await page.getByRole("button", { name: "Request award" }).first().click();
    await page.getByText("Award waiting for approval").waitFor({ timeout: 15000 });
    await p2.goto(`${BASE}/app/approvals`);
    await p2.getByRole("button", { name: "Approve" }).first().click();
    await p2.waitForURL(/decided=/);
    check(true, "the award is approved by someone else");

    await page.goto(eventUrl);
    await page.getByRole("button", { name: "Raise purchase order" }).click();
    await page.getByText("The purchase order is waiting for approval.").waitFor({ timeout: 15000 });
    check(true, "the purchase order is raised from the award, at the quoted price");
    await p2.goto(`${BASE}/app/approvals`);
    await p2.getByRole("button", { name: "Approve" }).first().click();
    await p2.waitForURL(/decided=/);
    check(await p2.getByText(/PO-\d+ created/).isVisible(), "approving the order issues a numbered purchase order");

    await page.goto(`${BASE}/app/orders`);
    await page.getByRole("link", { name: /^PO-\d+$/ }).first().click();
    await page.waitForURL(/\/app\/orders\/po_/);
    const orderUrl = page.url();
    check(await page.getByText("$9,720.00").first().isVisible(), "the order document shows the quoted price and freight ($9,720)");
    await page.fill('input[name="supplierReference"]', "KF-2231");
    await page.getByRole("button", { name: "Record confirmation" }).click();
    await page.getByText("KF-2231").waitFor({ timeout: 15000 });
    await page.getByText("Acknowledged").first().waitFor({ timeout: 15000 });
    await page.locator('input[name="deliveredDate"]').fill(new Date().toISOString().slice(0, 10));
    await page.fill('input[name="quantity"]', "4000");
    await page.getByRole("button", { name: "Record receipt" }).click();
    // Wait for the page to show the saved result (the button's label changes while it saves, so its absence proves nothing).
    await page.getByText("4,000 of 4,000").first().waitFor({ timeout: 15000 });
    await page.reload();
    check(await page.getByText("4,000 of 4,000").first().isVisible() && (await page.getByText("Delivered").first().isVisible()), "the delivery is recorded and the order is fully received");
    await shot(page, "09c-order");
    await page.goto(`${BASE}/app/performance`);
    check(await page.getByText("Keller Fasteners").first().isVisible(), "supplier performance is computed from the recorded delivery");
    await page.goto(`${BASE}/app/reports`);
    check(await page.getByText(/9,720/).first().isVisible(), "spend reports include the delivered order");

    // Scenario E: sign out, sign back in, and everything is still there.
    await page.goto(`${BASE}/app`);
    await page.getByRole("button", { name: "Sign out" }).first().click();
    await page.waitForURL(/\/login/);
    issuer.nextUser = { sub: "e2e-dana", email: "dana@acme-e2e.example", email_verified: true, name: "Dana Ortiz" };
    await page.getByRole("link", { name: "Continue with Google" }).click();
    await page.waitForURL(/\/app(\/|$|\?)/);
    await page.goto(orderUrl);
    check(await page.getByText("4,000 of 4,000").first().isVisible() && (await page.getByText("KF-2231").first().isVisible()), "records persist across sign-out and a new session");

    // An outsider who signs in without an invitation sees no organization.
    const third = await browser.newContext();
    const p3 = await third.newPage();
    issuer.nextUser = { sub: "e2e-outsider", email: "outsider@elsewhere.example", email_verified: true, name: "Out Sider" };
    await p3.goto(`${BASE}/login`);
    await p3.getByRole("link", { name: "Continue with Google" }).click();
    await p3.waitForURL(/\/onboarding/);
    check(true, "signing in without an invitation never joins an existing organization");
    const leak = await p3.goto(requestUrl);
    check(leak && (leak.status() === 404 || /select-organization|onboarding|login/.test(p3.url())), "an outsider can't open another organization's request by URL");

    check(consoleErrors.length === 0, `no browser console errors${consoleErrors.length ? `: ${consoleErrors.join(" | ")}` : ""}`);
  } catch (err) {
    for (const [i, p] of openPages.entries()) await p.screenshot({ path: `${OUT}/failure-${i}.png`, fullPage: true, caret: "initial" }).catch(() => undefined);
    throw err;
  } finally {
    await browser.close();
    if (server.pid) process.kill(-server.pid, "SIGTERM");
    await issuer.close();
    await d.close();
    console.log(steps.join("\n"));
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
