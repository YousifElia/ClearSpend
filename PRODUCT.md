# Product

<!-- impeccable:product-schema 1 -->

> Provenance: written without Impeccable's init interview. Every fact below comes from the owner's written briefs for ClearSpend (build brief, review brief, MVP-hardening brief and the UI-transformation brief) and from the repository. The owner asked not to be stopped for design decisions, so nothing here was confirmed in a separate interview. Items marked *(inferred)* are reasonable readings of those briefs, not quotes.

## Platform

web

## Users

People managing their own household money who want to understand where it goes and make better decisions. They are not finance professionals. They open the app to record or import transactions, check how the current month is going, review bills and goals, and learn money basics. Many sessions are short and on a phone *(inferred)*. Others are longer desktop sessions for importing statements, editing budgets and settings.

## Product Purpose

ClearSpend tracks spending, budgets, recurring bills and savings goals, and explains what the numbers mean in plain language with one next step at a time. Success means a person can answer "how is my month going, what changed, and what should I do next?" in seconds, and can trust every figure because they can open the records behind it.

## Positioning

ClearSpend is local-first and honest. The app always works from a copy in the browser; by default nothing leaves it. With accounts turned on, records sync to the person's own account (email and password, per-account access rules, not end-to-end encrypted), and the app says exactly that. A bank connection is always the person's choice: optional, through Plaid, never with the bank password passing through ClearSpend, and labelled as test-only while it runs on Plaid's Sandbox. There is never tracking. Every number is calculated from what the person recorded. Estimates such as expected bills and tracked account balances are always labelled as estimates and never presented as a bank balance. Insights are deterministic rules that state what was observed and link to the underlying transactions.

## Operating Context

- Data comes from manual entry, bank CSV exports (column mapping, duplicate detection, undo) and JSON backups.
- The app is used month by month, and any past month can be browsed. There is also a weekly check-in ritual.
- Sample data can be loaded for exploration. Sample records must always be clearly identifiable as not the person's own.

## Capabilities and Constraints

- Transactions are income, expense, refund (reduces category spending) and transfer (never income or spending). An excluded flag keeps a record in history but out of reports.
- Monthly budgets have pacing. Recurring bills support mark paid, link, skip, pause and undo. Savings goals record contributions and withdrawals.
- Other features: insights with a month summary, a weekly check-in, 12 lessons and 8 challenges, CSV import/export, backup/restore and a privacy panel.
- Money is integer minor units. Financial rules are documented in `docs/FINANCIAL_RULES.md` and must not change for UI reasons.
- Storage is IndexedDB and is not encrypted by ClearSpend. The app must never claim otherwise.
- There are no real bank integrations, and none may be faked.

## Brand Commitments

- Name: ClearSpend. Tagline: "Track your money. Understand your habits. Make better financial decisions." (`src/config/brand.ts`)
- The voice is calm, factual and non-judgmental. It is never speculative or moralising about the person's behaviour.
- The owner pinned the visual direction "Editorial Fintech": calm, precise, trustworthy, intelligent, warm, personal, modern, premium without pretension. It calls for warm ivory backgrounds, deep forest text and navigation, refined green accents, muted sage surfaces, occasional citrus-lime highlights, soft warm neutral borders, and muted, accessible status colours. It requires a display face plus a UI face, tabular numerals and legitimate font sources, with colours defined as light and dark tokens.

## Evidence on Hand

- Sample data generator: `src/data/demo.ts`. It is synthetic and labelled "Sample" in the UI.
- Lesson content: `src/content/lessons.ts`.
- There are no testimonials, customers, press, logos or partner integrations, and none may be invented.

## Product Principles

1. Every figure is traceable: a number links to the records that produced it.
2. Estimates look and read differently from recorded facts.
3. One clear next step beats a list of alerts.
4. Privacy is a product feature, stated plainly and never overstated.
5. Calm by default: nothing is gamified and nothing creates urgency that the data doesn't justify.

## Accessibility & Inclusion

- The owner requires WCAG AA contrast in both light and dark themes, full keyboard operation, visible focus, labelled controls, text descriptions or tables for charts, respect for reduced-motion preferences, and adequate touch targets on mobile.
