# Remaining blockers before a public launch

Margin's code passes its acceptance tests. What stands between it and a public launch is mostly configuration and accounts only the owner can set up, plus two pieces of product work. Nothing on this list is hidden behind a "working" label in the product.

## Must do before inviting customers

| # | Blocker | Owner | Why it blocks | How to clear it |
|---|---|---|---|---|
| B1 | Confirm preview deployments don't use the production database. | You (Vercel settings) | Builds run migrations. A preview sharing `DATABASE_URL` with production would migrate production from an unmerged branch. | Vercel > Settings > Environment Variables: give Preview its own `DATABASE_URL`, or none. |
| B2 | Backups: point-in-time recovery and an off-provider daily dump, restored once. | You (database provider) | Customer purchasing records and contracts can't be lost. | PRODUCTION_DEPLOYMENT.md, "Backups and recovery". |
| B3 | Error alerts and uptime monitoring. | You (Vercel log drain, monitor) | Errors are logged as structured lines, but nobody is alerted. | A log drain with alerts on `"level":"error"`, and an uptime check on `/api/health`. |
| B4 | Verify each advertised integration against the real provider. | You (credentials), then a 15-minute check | Gmail, Outlook, Claude and OpenCorporates are built and tested only against stand-ins (category B). | Add the credentials, then follow "Verifying an integration" in INTEGRATION_SETUP.md and record the result. |
| B5 | Gmail for external customers needs Google's restricted-scope verification. | You and Google (weeks) | Without it, only test users (or your own Workspace, as an Internal app) can connect Gmail. | Start verification now, or launch with Outlook and Workspace-internal Gmail. |
| B6 | Publish the Google OAuth consent screen (production client). | You | In Testing mode only listed test users can sign in at all. | Google Cloud Console > OAuth consent screen > Publish. |
| B7 | Terms of service, privacy policy, data-processing terms and a support contact. | You (legal) | Businesses will ask before uploading contracts and supplier data. | Not part of the code. Add the pages and links once written. |

## Should do soon after launch

| # | Item | Notes |
|---|---|---|
| L1 | Email notifications for approvals (P-M9). | In-app notifications work. Emailing approvers needs a per-person setting and consent to send from the organization's mailbox. |
| L2 | Pagination in the services (P-M10). | Lists are capped in the browser and orders at 2,000 rows. Add keyset pagination before any organization passes a few thousand records of one kind. |
| L3 | Object storage for files. | Files are durable in PostgreSQL today (4 MB each). Move bodies to private object storage before large volumes. |
| L4 | First ERP or accounting connector. | Not built (category D). See the architecture in INTEGRATION_SETUP.md. |
| L5 | Independent penetration test and a screen-reader audit. | This round was a code and configuration review, plus keyboard and focus checks. |
| L6 | More frequent reply checks. | Needs Vercel Pro (the cron schedule) or another scheduler. |

## Not blockers, by design

- Market intelligence uses only the organization's own quotes and orders, and says so. Nothing is invented.
- Realized savings must be entered by someone with approval authority. Estimated and negotiated savings are reported separately.
- AI can't approve, sign, issue orders or exceed limits; these need a person by design.
