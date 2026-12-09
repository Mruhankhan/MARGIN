# Margin design system ("Margin daylight")

Tokens live in `src/app/globals.css` (`:root` for light, `html[data-theme="dark"]` for dark). The application's components are in `src/styles/app.css`, with page-specific styles in `src/styles/screens/*.css`. The guided tour is in `src/styles/tour.css`. The marketing and sign-in pages are in `src/styles/site.css` and `marketing.css`. This file explains the choices; the CSS is the source of truth.

## Direction

Margin should feel calm, exact and trustworthy, because people approve real money in it. The app shares the marketing site's daylight palette: warm ivory surfaces, navy ink, periwinkle for action, lavender for decisions a person must make, and powder blue for information and agents. There are no dark marketing bands, gradients only as faint washes, and no decorative illustration.

- **Numbers are the content:** prices and savings use tabular figures and are large where a decision depends on them.
- **Provenance is visible:** supplier facts carry a label (verified, supplier-provided, third-party, AI estimate, not available), and missing data is shown as missing.
- **Restraint:** motion only for state changes and the guided tour, and reduced motion is respected.

## Colour (light; dark is a separately chosen palette)

| Token | Light | Use |
|---|---|---|
| `--paper` | #f8f6f1 | Page background (ivory) |
| `--surface` / `--raised` | #fdfcfa / #ffffff | Panels, cards, dialogs |
| `--sunken` | #f1f2f7 | Sidebar rail, table headers |
| `--ink`, `--ink-2`, `--ink-3` | #141a2e, #474f66, #5f677d | Text, from primary to tertiary |
| `--forest` (periwinkle) | #4c60c4 | Primary actions, focus, the brand accent. The token name is historical. |
| `--copper` (lavender) | #7a66d6 | Human authority: approvals, decisions waiting on a person |
| `--info` (powder blue) | #1d6690 | Information and agent activity |
| `--good` / `--warn` / `--bad` | see CSS | Status only, always with a label or icon |
| `--field-*` | wash #f6f7fc, edge #9a9fb2, placeholder #6b7289 | Text fields: a soft wash with a 3:1 edge, white with a periwinkle ring on focus |
| `--tour-*` | navy veil, periwinkle ring and glow | The guided tour's spotlight and card |
| `--print-*` | black on white | Printed documents (purchase orders), whatever the theme |

The marketing page (`.mk`) and the sign-in frame (`.auth`) always render in daylight, even when the app theme is dark.

## Type

- **Geist** (`--font-head`) for headings: page titles at 30px/600, panel and section titles at 600.
- **IBM Plex Sans** (`--font-ui`) for interface text, tables and numbers, with tabular figures (`.tnum`).
- **Newsreader** (`--font-display`) only for the wordmark and for contract and clause text.
- **Case:** sentence case everywhere. There are no all-caps labels, no middle-dot meta strings and no arrow suffixes on links.

## Layout

- **App shell:** a 248px sidebar in four groups (Workspace, Procurement, Commercial intelligence, Administration). Below 960px it becomes a drawer; when closed it is hidden from keyboard and screen readers, and when open Escape closes it.
- **Top bar:** search (an icon on phones), Ask Margin (⌘K), notifications, Help (the guided tour), theme and the account menu. The menus close on Escape and on a click outside.
- **Pages:** `PageHeader` (title, one-line purpose, primary action), then `Metrics` where numbers lead, then panels. Detail pages use `grid-main-aside`. Every column can shrink (`minmax(0, 1fr)`), and wide tables scroll inside their panel.
- **Radii:** `--r-sm` 6px, `--r-md` 10px, `--r-lg` 14px. Buttons and badges are pills.

## Components

- **Status and data:** `Badge` and `StatusBadge`, `Provenance`, `Metric` and `Metrics`, `Notice`, `Empty` (a title plus the next action).
- **Tables:** `DataTable` with search, status tabs with counts, sortable headers (`aria-sort`), row links and pagination.
- **Forms:** `ActionForm` and `Submit`:
  - the pending state disables the button;
  - the server's error is shown, and what was typed is kept;
  - fields reset after a success;
  - a button's value (approve or reject) is always sent;
  - optional confirmation for destructive actions.

  Plain server-action forms use `PendingButton`.
- **Charts** (`components/client/charts.tsx`): inline SVG with a legend for two or more series, hover and focus tooltips, and a "Show table" alternative.
- **Guided tour** (`components/client/tour.tsx`): a spotlight on real elements; a card beside the element (a sheet on phones); Tab stays inside the card; Escape pauses; progress is saved per member.

## Accessibility

- Keyboard focus is always visible. Buttons and links get a 2px periwinkle outline; elements inside clipping containers get an inset ring.
- A skip link and landmark regions on every page; every control has a name and every field a label.
- Text meets WCAG AA in both themes, and field edges meet 3:1.
- On touch devices fields are 16px, so iOS doesn't zoom on focus.
- Charts are keyboard-focusable and have table views. Status is never shown by colour alone.
