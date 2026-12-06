# Design: Margin

The locked system. Every Hallmark run reads this first, and every page shares it. Change it on purpose; this file is the rule. `docs/DESIGN_SYSTEM.md` explains the components in more depth.

## System
- Genre: modern-minimal
- Shape of the first page: Bento Grid (`/`); app screens behind sign-in (`/app`)
- Theme: brand (Margin's own palette and faces, kept)
- Axes: light/roman-serif/cool · posture: Restrained
- Signature: the decision that waits for a person. On the site it's the negotiation that stops and escalates. In the app it's the decision queue.

## Tokens
`src/app/globals.css` is the source of truth, and the project's own names are used everywhere. Hallmark's roles (`--color-paper`, `--color-ink`, `--color-accent`…) alias them.
```css
:root {
  --paper: #eeede8;  --surface: #f8f7f4;  --raised: #fcfcfa;  --sunken: #e6e5df;  --line: #d8d7d0;  --line-strong: #bcbbb3;
  --ink: #1c2024;  --ink-2: #4f555b;  --ink-3: #62676c (muted, 4.5:1 on paper);  --field-edge: #8a8a82 (3:1 control edges);
  --forest: #1e4636 (the one accent: primary action, current item, focus);  --copper: #a65a2c (the mark), --copper-ink: #9a5126 (copper text);
  --band: #1b2421 with --band-ink, --band-ink-2, --band-line, --band-mark, --band-copper (the dark band, both themes);
  --font-display: "Newsreader Variable", Georgia, serif;  --font-ui: "IBM Plex Sans", Arial, sans-serif;
  --r-sm: 3px (controls, badges);  --r-md: 6px (panels);  --r-lg: 10px (dialogs);
}
```
Dark mode is `html[data-theme="dark"]` and is derived, not inverted. App space uses the 4px grid `--s1`…`--s16`; the site uses `--space-*` and `--section-gap*`. Motion uses `--dur-micro` (120ms), `--dur-short` (220ms) and `--ease-out`. Never a literal colour outside the token block.

## Type
- Newsreader at weight 400 for the display: page titles, section heads, the empty-state title, the one big figure. Never for labels, buttons or data.
- IBM Plex Sans for everything else, at weights 400, 500 and 600. The app's base is 14px (`--t-base`); the site's body is 16px.
- Labels, table heads, tabs and badges are sentence case and untracked. No eyebrow above a heading.
- Figures that compare use tabular numerals (`.tnum`).

## Controls
- Primary: forest fill, `--r-sm`, 36px tall in the app (`--control-h`), 48px on the site. One primary per screen or dialog.
- Secondary: raised fill with a `--field-edge` border, same radius and height. Ghost for toolbars. Danger is outlined red.
- Every control: hover is a colour step, `:active` moves it down 1px, `:focus-visible` shows an instant 2px forest ring (an inset outline on inputs), and disabled is opacity 0.55 with the native attribute.

## App screens
- The shell stays: the sidebar with grouped destinations, a 56px top bar, and content capped at 1320px.
- Every screen leads with its object: the queue, the table, the record. No greeting above stat cards. A figure strip (`.metrics`) shows only figures the data has, and comes after what needs a decision.
- Tables before cards, horizontal rules only, the row's name column at weight 500. Panels are one surface level, never a panel inside a panel.
- Every region that loads data shows its empty state: what belongs there and the one action that fills it.
- The accent marks only the primary action, the current item and state.

## Marketing page: "Margin daylight"
The public home page (`/`) and the sign-in, onboarding, invitation and organization-picker frame share a light pastel palette in `src/styles/daylight.css`. The home page applies it in `src/styles/marketing.css` (`.site.mk`); the auth frame re-points the shared tokens under `.auth` in `src/styles/site.css`. The signed-in app keeps the system above. No dark sections anywhere on the page.
- Colour: warm ivory ground (`--mk-bg` #f8f6f1), navy ink #141a2e, periwinkle #4c60c4 for the one primary action, powder blue #86c1e4 for anything an agent does, lavender #a593e8 for human authority (limits, approvals, people), soft amber and rose for risk. Each pastel marks (lines, dots, fills); its `-ink` partner (e.g. `--mk-cyan-ink`) carries text, so contrast holds. Literals live only in `:root` as `--mk-*`.
- Light: low-saturation washes only, powder blue to ivory with a breath of lavender at one corner, on the hero and the close. Never a purple-to-blue gradient.
- Surfaces: light glass (white at 72% with a backdrop blur and a white hairline) for the hero workspace, its floating cards, the sticky nav and secondary buttons; soft periwinkle-tinted shadows. The contract is a paper document.
- Signature: the lavender authority line, the limit agents work beneath and only people cross.
- Type: Geist for the marketing voice, IBM Plex Sans inside product pictures, Newsreader for the contract document and the wordmark.
- Motion: GSAP with ScrollTrigger only, plus a live activity feed and cursor parallax. Everything renders complete without JavaScript; under reduced motion nothing moves.
- Truth: every company, person and figure on the page is illustrative and labelled so.

## Motion
- Character: still. Motion is state only (press, menu, drawer); no reveals. Under reduced motion, everything ends at once.

## Exports
`src/app/globals.css` in this project. Tailwind, DTCG or shadcn blocks get added here on request.
