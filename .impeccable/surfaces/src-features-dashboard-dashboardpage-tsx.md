---
version: 1
slug: "src-features-dashboard-dashboardpage-tsx"
primary_target: "src/features/dashboard/DashboardPage.tsx"
related_targets: ["src/components/layout/AppShell.tsx"]
---

# Home (dashboard) surface brief

Scope: Home route `/` (DashboardPage) and the app shell it sits in; the same world extends to every route. Mode: Operate.
Audience and job: a person checking how their month is going, then scanning what changed and what's next. Constraints: never present an estimate as a bank balance; every figure traceable to records; sample data visibly labelled; financial rules unchanged.

## Direction contract

THESIS: Home is the month's ledger, set like a good financial page: one lead figure (spent so far), its runway against the budget, then the evidence. It refuses the four-equal-metric strip and the wall of identical white cards.

OWN-WORLD: Warm ivory paper ground; a deep forest shell rail and forest ink; sage panels for secondary material; refined green for actions; citrus lime only as the highlight mark (selected month, today tick on forest, featured figure). Literata for headings and lead figures, Hanken Grotesk for UI and data, tabular numerals throughout. Warm hairline rules instead of card borders, totals closed with an accounting double rule, estimates hatched and worded as estimates.

STORY: In one glance the person knows how much they've spent, how that sits against budget and the day of the month, and which numbers are recorded vs estimated. One factual insight links to its records. Recent activity is a scannable ledger; bills and goals sit quietly to the side.

FIRST VIEWPORT: Desktop: forest rail left (wordmark, Add transaction, nav, privacy note). Main: month title acting as the switcher. Lead band on ivory, no card: "Spent in <month>" Literata figure ~56px with one factual sentence, the month runway bar (spent, expected bills hatched, left, today tick) under it; a three-line ledger (Income, Spending, Net with double rule) to the right. Below: six-month trend (two thirds) beside a forest featured-insight panel (one third). Mobile: compact bar, one-line sample notice, switcher, lead figure + runway + ledger inside the first screen, featured insight next.

FORM: pinned by the owner's brief ("Editorial Fintech"); concept-seed not run because a brief-pinned direction beats the roll; no seed key. Signature move: the month runway bar plus the ledger's double-ruled total. Motion grammar: state-only, 150-300 ms ease-out; the runway and trend bars settle once per period change; dialogs rise; buttons press; reduced motion keeps colour/opacity feedback only.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Unresolved

- No image generation in this build; code-led by contract (Operate surface).
