---
name: integration-verification
description: Use when adding, changing or checking a Margin external integration (Google sign-in, Gmail, Outlook, Claude, OpenCorporates, future ERP or accounting connectors) or when reporting which integrations work. Enforces honest status reporting and real-provider checks.
---

# Verifying Margin integrations

Read `docs/INTEGRATION_SETUP.md`, which holds the status table (categories A to E) and the manual check for each provider.

## Rules

- An integration is **A (verified)** only after a successful call against the real provider, recorded with its date in `docs/PRODUCTION_TEST_RESULTS.md`. Tests against `tests/fake-gmail.ts` or `tests/fake-oidc.ts` make it **B**.
- Never invent credentials or put real ones in code, tests or docs. Ask the user for them, and use the environment's credential tools when available.
- Status on the Integrations page comes from `src/server/integrations/registry.ts` and the real connection rows. "Connected" means an authenticated call succeeded.
- Outbound sends store the provider's answer: `sent` with a message id, or `failed` or `not_sent` with the reason. A revoked token marks the connection `error` and notifies administrators (`markError` in `services/mail.ts`).
- Provider calls have timeouts (`AbortSignal.timeout`, or the SDK's `timeout`) and fall back or fail visibly. They never hang a request.
- Text that comes back from a provider is untrusted (`scanUntrustedText`).

## Adding a connector

1. Put the interface and adapter in `src/server/integrations/<area>/`; services call the interface.
2. Store tokens encrypted (`encryptToken`), scoped to the organization.
3. Write a local stand-in that speaks the provider's protocol, plus tests for success, auth failure, revocation and timeout.
4. Add it to the registry with `implemented: true` only when the stand-in tests pass. Document the setup and the manual check in INTEGRATION_SETUP.md.
5. Mark it A only after the manual check against the real provider.
