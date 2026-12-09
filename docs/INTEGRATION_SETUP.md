# Integrations: status and setup

Status uses the categories from the production acceptance criteria:

- **A:** fully implemented and verified against the real provider.
- **B:** implemented, awaiting credentials (tested only against local stand-ins).
- **C:** partially implemented.
- **D:** not implemented.
- **E:** blocked by an external provider.

An integration in category B is never described in the product as working until it is configured. The Integrations page reports "Not configured" or "Not connected" until it is, and nothing claims a message was sent unless the provider accepted it.

| Integration | Status | What works | What's needed from you |
|---|---|---|---|
| Google sign-in | **A** for the live site; **B** for a new deployment | OpenID Connect with PKCE, `state` and `nonce`; verified emails only. You sign in on https://margin-six-alpha.vercel.app with it today. The browser test runs it against a local OpenID provider. | For a new deployment: an OAuth client and the redirect URI (DEPLOYMENT.md §3). Publish the consent screen before inviting anyone outside the test-user list. |
| Gmail (send RFQs, purchase orders and negotiation messages; read replies) | **B**, and **E** for external users | OAuth with offline access; tokens encrypted with AES-256-GCM and refreshed automatically. Sending and reply sync are tested against a Gmail stand-in that follows the API. Failures are stored per message, and a revoked grant marks the mailbox "needs reconnecting" and notifies administrators. | Enable the Gmail API and add the scopes. **`gmail.send` and `gmail.readonly` are restricted scopes:** an *External* app needs Google's verification (including a security assessment) before people outside your test users can connect Gmail. An *Internal* Google Workspace app doesn't. |
| Outlook / Microsoft 365 | **B** | The same send and reply-sync design through Microsoft Graph, with delegated `Mail.Send` and `Mail.Read`. | An Entra app registration, a client secret (note its expiry) and admin consent if your tenant requires it (DEPLOYMENT.md §4). |
| Claude (Anthropic API) | **B** | Command understanding, quote extraction and message drafting, with schema-validated structured output, a 30-second timeout and one retry. Supplier text is wrapped as untrusted. Drafts must contain the approved price. On any failure the deterministic engine answers and the log says why. AI commands are rate-limited per person (20 per 10 minutes). | `ANTHROPIC_API_KEY` and `MARGIN_MODEL`. Set a monthly spend limit in the Anthropic Console as a cost ceiling. |
| OpenCorporates company lookup | **B** | Registry search when adding a supplier; the record is fetched again on the server before import, and only registry facts are copied. Errors and "no results" are shown as such, never as a verified company. | `OPENCORPORATES_API_TOKEN` from an OpenCorporates API account. |
| Scheduled reply check (Vercel Cron) | **A** on Vercel | Daily on Hobby, protected by `CRON_SECRET`. | `CRON_SECRET`; a Pro plan for more frequent checks. |
| ERP (SAP, Oracle, NetSuite, Dynamics) | **D** | Shown on the Integrations page as "Not available". | See the architecture below. |
| Accounting and invoicing (QuickBooks, Xero), payments | **D** | Not built. Purchase orders can be exported as CSV from Reports. | See below. |
| External price feeds | **D** | Not built. Market Intelligence uses only your own quotes and orders and says so. | See below. |

AI never approves a purchase, signs a contract, issues an order or goes past a limit a person set. Those actions are absent from the agents' permission table (`REQUIRED_LEVEL` in `src/server/domain/policy.ts`), and the service layer checks a person's permission and approval limit on every commitment.

## Verifying an integration after you add credentials

1. **Google sign-in:** sign in with a Google account in a private window. A new account should reach onboarding; an invited one should reach the organization.
2. **Gmail or Outlook:** on Integrations, press **Connect** and complete the consent screen. Status should read "Connected" with the mailbox address.
   - Create a supplier whose contact email is a mailbox you control, and send an RFQ or a purchase order to it. Check that the email arrives, and that Margin shows "Sent" with the time.
   - Reply from that mailbox, then press **Check for replies**. The reply should appear on the event or negotiation as "new", not applied.
   - Revoke Margin's access in your Google or Microsoft account settings and send again. Margin should show "not sent" with the provider's reason and mark the mailbox "needs reconnecting".
3. **Claude:** with the key set, the Integrations page shows Claude as configured. Paste a supplier quote into **Record a proposal**; the proposal shows "Extracted from supplier text". In AI Activity, under Audit log, the `sourcing.quotation_recorded` entry's detail should read `extracted:anthropic` (`extracted:deterministic` means Claude wasn't used). Watch the logs for "Claude request failed".
4. **OpenCorporates:** on Add supplier, search a company name. Results show registry facts and the jurisdiction. Import one and check the supplier's history says it came from the registry.

Record the date and result of each check in `docs/PRODUCTION_TEST_RESULTS.md`.

## Architecture for future integrations

Integrations live in `src/server/integrations/<area>/` behind a small interface. The service layer calls the interface, never a vendor SDK directly, and `src/server/integrations/registry.ts` reports each one's real status. A new connector should follow the same rules:

- **Credentials:** per-organization OAuth tokens are encrypted like mailbox tokens (`src/server/security/crypto.ts`), and app-level keys come from environment variables. Nothing is sent to the browser.
- **Direction and source of truth:** exports (purchase orders out to an ERP or accounting system) are idempotent, keyed by the PO number. Imports (invoices, receipts, item masters) land in staging tables, and a person confirms them before they change commitments or performance.
- **Status:** "Connected" only after a successful authenticated call. Every sync records its last success, last error and counts, shown on the Integrations page, like mailboxes today.
- **Untrusted data:** text from external systems goes through `scanUntrustedText` and `asUntrustedBlock` before any language model sees it.
- **Tests:** a local stand-in that speaks the provider's protocol, like `tests/fake-gmail.ts`, plus one manual check against the real provider recorded in the test results.

Order of value for a first connector: (1) purchase order export to accounting (QuickBooks or Xero) or the ERP, (2) goods receipts and invoices back for three-way matching, (3) an item and price feed for the categories you buy most.
