# Meridian design system

Tokens live in `src/app/globals.css`. Application components are in `src/styles/app.css`, and the marketing and sign-in pages are in `src/styles/site.css`. This file explains the choices; the CSS is the source of truth.

## Research note

The brief asked for a review of reference products before designing. Web access from the build environment failed (DNS lookups returned ENOTFOUND), so no reference sites were reviewed. The direction below comes from the subject itself: purchasing, contracts and supplier ledgers.

## Direction

Meridian should feel like a well-kept commercial ledger rather than a generic dashboard. It needs to be calm, exact and trustworthy, because people approve real money in it.

- **One signature element: the price corridor.** The negotiation chart shows the band between target and walk-away price, with each side's offers stepping toward it. It appears on the marketing hero and in the negotiation workspace, and the logo echoes it with two offset bars.
- **Numbers are the content.** Prices and savings use tabular figures and are large where a decision depends on them, such as $11.20 and $96,000.
- **Provenance is visible.** Every supplier fact carries a label: verified, supplier-provided, third-party, AI estimate or not available. Missing data is shown as missing.
- **Restraint.** No gradients, no decorative illustration and no motion except loading shimmer and state changes. Reduced motion is respected.

## Colour

Light is the default. Dark is a separately chosen palette, not an inversion. It is set by `html[data-theme="dark"]`, chosen in the top bar or Settings, and stored in `localStorage` under `meridian-theme`.

| Token | Light | Dark | Use |
|---|---|---|---|
| `--paper` | #eeede8 | #141719 | Page background |
| `--surface` | #f8f7f4 | #1b1f22 | Panels |
| `--ink` | #1c2024 | #e7e5df | Text |
| `--ink-2` | #4f555b | #b2b4b1 | Secondary text |
| `--forest` | #1e4636 | #6fb08f | Primary actions, brand |
| `--copper` | #a65a2c | #d98d5e | Brand accent, attention that is not an alert |
| `--good` / `--warn` / `--bad` / `--info` | see CSS | see CSS | Status only, always with an icon or label |
| `--series-ours` | #00826f | #4fa37c | Our offers in charts |
| `--series-supplier` | #d0702f | #d4743a | Supplier offers in charts |

The marketing site's oversight section and the sign-in side panel use a dark green-black (#1b2421) band in both themes.

## Type

- **Newsreader** (variable serif) for page titles and marketing headlines. It gives the ledger voice.
- **IBM Plex Sans** for interface text, tables and numbers, with tabular figures (`.tnum`).
- **Scale:** 11.5, 12.5, 14 (base), 15.5, 18, 22, 28 and 40 px. Marketing headlines are fluid with `clamp()`.
- **Case:** labels and buttons use sentence case. There are no all-caps eyebrow labels, and no middle-dot meta strings or arrow suffixes on links.

## Layout

- **App shell:** a fixed sidebar with four groups (Workspace, Procurement, Commercial intelligence, Administration) and a top bar holding search, Ask Meridian (⌘K), notifications, theme and the user menu.
- **Pages:** each page opens with `PageHeader` (title, one-line purpose, primary action), followed by panels. Detail pages use a main/aside grid. The negotiation workspace has three columns: authority and supplier, then corridor and conversation, then recommendation and next step.
- **Marketing:** left-aligned, with an asymmetric 5:7 grid. Numbered markers appear only where the content is a real sequence (How it works).
- **Spacing:** a 4px base (`--s1` to `--s16`). Radius is 3px for chips, 6px for panels and 10px for the preview window.

## Components

- **Status and data:** `Badge` and `StatusBadge`, `Provenance`, `Metric`, `Notice`, `Empty`.
- **Tables:** `DataTable`, with search, filters, sortable headers (`aria-sort`), row links and pagination.
- **Forms:** `ActionForm` and `Submit`, with pending state, inline errors and confirmation for destructive actions.
- **Charts** (`components/client/charts.tsx`): `Bars`, `HBars`, `PriceCorridor`, `Sparkline`.
  - Inline SVG with round axis ticks, a legend whenever there are two or more series, hover and focus tooltips, and a "Show table" alternative.
  - Series colours are not reused for status.

## States

- **Loading:** a skeleton shimmer, via `loading.tsx`.
- **Empty:** a title plus the next action to take.
- **Error:** what failed and how to retry, via `error.tsx`.
- **Not found:** "That record isn't in your workspace", which also covers records belonging to another tenant.
- **Permission:** the action is shown but blocked, naming the permission or approval limit that stops it and who can do it instead.

## Accessibility

- Visible focus ring (`--focus`), a skip link and landmark regions.
- Charts are keyboard-focusable and have table views.
- Status is never shown by colour alone.
- Layouts are responsive down to phone width; the sidebar becomes a drawer.
