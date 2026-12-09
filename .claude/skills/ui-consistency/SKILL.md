---
name: ui-consistency
description: Use when adding or changing any signed-in Margin page, form, table or dialog. Keeps new UI on the "Margin daylight" design system (ivory, periwinkle, lavender, Geist headings, shared components) instead of one-off styling. Not for the public homepage, which has its own stylesheet and must not change without the owner asking.
---

# Margin UI consistency

## Building blocks (`src/components/ui.tsx`, `src/components/client/`)

- Page: `PageHeader` (title, sub, crumbs, actions), then `Metrics`/`Metric` for headline numbers, then `Panel`s in `grid-main-aside` (main plus a 340px aside).
- Lists: `DataTable` with search, `tabs: true` status filters, sorting and `hideSm` for less important columns on phones.
- Forms: `ActionForm` + `Submit` (pending state, server errors and success messages built in), with `.field`, `.field-label`, `.input`, `.select`, `.textarea`, `.checkline`, and `DateInput` for dates.
- States: `Empty` for empty states (say what to do next), `Notice` (info, warn, bad, good) for explanations, and `StatusBadge` for statuses (add new statuses to `STATUS_TONES`).
- Help: steps in the guided tour use `data-tour` anchors (`src/shared/tutorials.ts`).

## Rules

- Colours and fonts only through the tokens in `src/app/globals.css` `:root` (and the dark block). No hex values in screen CSS. Page-specific CSS goes in `src/styles/screens/<area>.css`, imported by the page.
- Headings use Geist at weight 600; body text is IBM Plex Sans. No all-caps labels and no emoji icons. Use `Icon`.
- Write copy in plain sentence case. Buttons say what they do ("Record receipt"), and the result message uses the same verb.
- Never show success before the server confirms it, and never show demo or seeded data as real.
- Every control needs a label, a visible focus state and keyboard access. Charts need a table view.
- An uncontrolled `<select defaultValue={x}>` that must follow server state needs `key={x}`, or it keeps showing the old value after the page refreshes.

## Check visually

Start the app, sign in (the browser test's fake OIDC, or the design harness), and screenshot the page at 1440 and 390 wide. Compare it with neighbouring pages before calling it done.
