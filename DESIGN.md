---
name: ClearSpend
description: A private, browser-only spending ledger set like a good financial page.
colors:
  canvas: "#f4efe4"
  paper: "#fbf8f1"
  subtle-wash: "#ece6d8"
  sage: "#e4e9da"
  sage-strong: "#d3dcc6"
  sunken: "#e9e3d5"
  hairline: "#ddd5c3"
  hairline-strong: "#c5bba5"
  control-border: "#8e8371"
  ink: "#15261c"
  ink-2: "#46544a"
  ink-3: "#5c685e"
  forest: "#13321f"
  forest-2: "#1c4430"
  forest-line: "#2b5440"
  on-forest: "#eef0e4"
  on-forest-2: "#b4c4b2"
  accent: "#1d6a45"
  accent-strong: "#14532f"
  accent-soft: "#dceadc"
  on-accent: "#ffffff"
  lime: "#d4eb65"
  lime-strong: "#c3df3f"
  lime-soft: "#edf5c8"
  on-lime: "#13321f"
  warn: "#8a5210"
  warn-soft: "#f3e4cc"
  danger: "#a23a2b"
  danger-soft: "#f5dfd8"
  info: "#335980"
  info-soft: "#dfe7ef"
  focus: "#1f62b0"
  bar: "#76896b"
  bar-selected: "#13321f"
  uncategorized: "#8a8f88"
typography:
  lead-figure:
    fontFamily: "'Literata Variable', 'Literata', Georgia, 'Times New Roman', serif"
    fontSize: "46px (phone) / 64px (sm+) on Home; 44px / 56px on other screens"
    fontWeight: 560
    lineHeight: 1.02
    letterSpacing: "-0.025em"
    fontFeature: "tnum, lnum"
    fontVariation: "opsz auto"
  display:
    fontFamily: "'Literata Variable', 'Literata', Georgia, 'Times New Roman', serif"
    fontSize: "30px (phone) / 40px (sm+) on Home; 28px / 36px page titles"
    fontWeight: 600
    lineHeight: 1.1
    letterSpacing: "-0.012em"
    fontVariation: "opsz auto"
  headline:
    fontFamily: "'Literata Variable', 'Literata', Georgia, serif"
    fontSize: "21px"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "-0.012em"
  title:
    fontFamily: "'Literata Variable', 'Literata', Georgia, serif"
    fontSize: "18px"
    fontWeight: 600
    lineHeight: 1.375
    letterSpacing: "-0.012em"
  body:
    fontFamily: "'Hanken Grotesk Variable', 'Hanken Grotesk', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.5
  body-small:
    fontFamily: "'Hanken Grotesk Variable', 'Hanken Grotesk', ui-sans-serif, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: "'Hanken Grotesk Variable', 'Hanken Grotesk', ui-sans-serif, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 600
    lineHeight: 1.5
    letterSpacing: "0.02em"
  data:
    fontFamily: "'Hanken Grotesk Variable', 'Hanken Grotesk', ui-sans-serif, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 600
    fontFeature: "tnum, lnum"
rounded:
  badge: "5px"
  md: "6px"
  lg: "8px"
  xl: "12px"
  2xl: "16px"
  full: "9999px"
spacing:
  card-x: "20px"
  card-top: "16px"
  section-gap: "32px"
  section-break: "40px"
  main-x-phone: "16px"
  main-x-tablet: "24px"
  main-x-desktop: "40px"
  main-max: "1152px"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.on-accent}"
    rounded: "{rounded.lg}"
    padding: "0 16px"
    height: "44px (phone) / 40px (sm+)"
  button-primary-hover:
    backgroundColor: "{colors.accent-strong}"
  button-secondary:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    padding: "0 16px"
    height: "44px (phone) / 40px (sm+)"
  button-secondary-hover:
    backgroundColor: "{colors.subtle-wash}"
  button-ghost:
    textColor: "{colors.ink-2}"
    rounded: "{rounded.lg}"
    padding: "0 16px"
  button-ghost-hover:
    backgroundColor: "{colors.subtle-wash}"
    textColor: "{colors.ink}"
  button-highlight:
    backgroundColor: "{colors.lime}"
    textColor: "{colors.on-lime}"
    rounded: "{rounded.lg}"
    padding: "0 16px"
  button-highlight-hover:
    backgroundColor: "{colors.lime-strong}"
  button-danger:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.danger}"
    rounded: "{rounded.lg}"
  button-danger-hover:
    backgroundColor: "{colors.danger-soft}"
  button-danger-solid:
    backgroundColor: "{colors.danger}"
    textColor: "{colors.canvas}"
    rounded: "{rounded.lg}"
  input:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    padding: "0 12px"
    height: "44px (phone) / 40px (sm+)"
  panel-card:
    backgroundColor: "{colors.paper}"
    rounded: "{rounded.xl}"
    padding: "16px 20px 20px"
  panel-sage:
    backgroundColor: "{colors.sage}"
    rounded: "{rounded.2xl}"
    padding: "16px 20px 20px"
  panel-forest:
    backgroundColor: "{colors.forest}"
    textColor: "{colors.on-forest}"
    rounded: "{rounded.2xl}"
    padding: "20px (phone) / 24px (sm+)"
  badge-sample:
    textColor: "{colors.info}"
    rounded: "{rounded.badge}"
    padding: "1px 6px"
  badge-attention:
    backgroundColor: "{colors.warn-soft}"
    textColor: "{colors.warn}"
    rounded: "{rounded.badge}"
    padding: "1px 6px"
  segmented-track:
    backgroundColor: "{colors.sunken}"
    rounded: "{rounded.lg}"
    padding: "3px"
  segmented-selected:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
  nav-rail-item-active:
    backgroundColor: "{colors.forest-2}"
    textColor: "{colors.on-forest}"
    rounded: "{rounded.lg}"
    padding: "10px 12px"
  toast:
    backgroundColor: "{colors.forest}"
    textColor: "{colors.on-forest}"
    rounded: "{rounded.xl}"
    padding: "12px 16px"
---

# Design System: ClearSpend

## Overview

**Creative North Star: "The Editorial Ledger"**

ClearSpend is set like the money pages of a good newspaper: warm ivory paper, deep forest ink, a serif for the figures that matter, and a quiet grotesk for everything you work with. Each screen leads with one figure in Literata, follows it with the evidence, and closes true totals the way an accountant does, with a double rule. The world was pinned by the owner's brief ("Editorial Fintech") and every value below is taken from the shipped build.

Density is that of an operating tool. Sections mostly sit directly on the page, opened by a rule, with no box. Boxes are kept for working lists and forms (paper cards), supporting material (sage panels) and a single featured block per screen (forest). The deep forest shell rail frames the app on desktop. Citrus lime is a highlight mark only: the selected item on forest, the featured figure, the one primary action on a forest ground.

Honesty is drawn into the visual language. Estimates are hatched and say "≈ … estimate". Sample records carry a dashed "Sample" tag that reads as "not real" without colour. Red appears only for a real overspend or an error. No money figure ever animates; amounts always render their final value.

**Key Characteristics:**
- Warm ivory canvas, forest ink and shell, sage secondary panels, refined green actions, lime highlight.
- Literata (variable, optical sizing) for headings and lead figures; Hanken Grotesk for UI and data; tabular lining numerals on every amount.
- Hairline rules instead of card borders; the accounting double rule closes true totals.
- One forest featured block per screen.
- State-only motion, 100–420ms deceleration curves, no overshoot, no animated money.
- Light and dark themes share one role vocabulary; dark is a deep green night, not grey.

## Colors

A warm paper-and-forest palette with one refined green for action and one citrus mark for emphasis; status colours are muted and never alarming. Values above are the light theme. The dark theme (`:root.dark` in `src/styles/tokens.css`) remaps the same roles: canvas #0e1611, paper #151f19, sage #1b2920, ink #eceee3, ink-3 #929d90, forest #0b140f, forest-2 #1e3b2a (featured panels use forest-2 in dark so they read greener than cards), accent #7fcc9c, lime #d4eb65 unchanged, warn #e3a862, danger #ef907e, info #93b4de, focus #7db2ee, bar #62775f, bar-selected becomes lime.

Contrast, as recorded in the tokens header and checked for both themes (WCAG 2.2): ink-3 and every status colour reach at least 4.5:1 on canvas, paper and sage; lime on forest at least 8:1; chart bars and control borders at least 3:1 on canvas (bar measured 3.3:1).

### Primary
- **Ledger Green** (accent): every action. Primary buttons, text links, caret, checkbox and radio accent, positive values (a positive net cash flow, under-budget messages), the income tick in the trend chart. Accent-strong is its hover; accent-soft is the positive badge ground.

### Secondary
- **Deep Forest** (forest, forest-2, forest-line, on-forest, on-forest-2): the shell. The desktop rail, the single featured block per screen, toasts, the spent band of the month runway, the selected trend column, the imminent-bill date stamp. Forest-2 is the active rail item and hover; forest-line is the inset ring and rail dividers.
- **Sage** (sage, sage-strong): secondary, borderless panels (upcoming bills, savings goals), empty-state icon tiles, the active pill in the mobile nav, the ground under hatched estimates.

### Tertiary
- **Citrus Lime** (lime, lime-strong, lime-soft, on-lime): the highlight mark. The "Add transaction" button on the rail, active rail icons, links and figures inside forest panels, the toast success tick, text selection (lime-soft). In dark mode it also fills the runway spent band and the selected trend column.

### Neutral
- **Ivory Canvas** (canvas): the page.
- **Paper** (paper): cards, inputs, dialogs, the mobile bottom nav, the segmented control's selected segment.
- **Subtle Wash** (subtle-wash): hover ground on ivory for ghost buttons, rows and icon buttons.
- **Sunken Well** (sunken): progress tracks, the runway track, the segmented-control track.
- **Warm Hairline** (hairline, hairline-strong): dividers, card strokes, page-header rule; strong for secondary-button and switcher strokes and the scrollbar thumb.
- **Control Border** (control-border): input and checkbox strokes, at 3:1.
- **Forest Ink** (ink, ink-2, ink-3): primary text and the double rule; secondary text; tertiary text, captions and the select chevron.

### Status
- **Higher-spending Amber** (warn, warn-soft): spending that rose, a negative net cash flow, attention insights, import warnings, the uncategorised dot.
- **Over-budget Red** (danger, danger-soft): only a real overspend (runway overflow band, "over" category bars, budget remaining below zero), overdue bills, errors and destructive actions.
- **Information Blue** (info, info-soft): the sample-data banner, Sample and Subscription tags.
- **Focus Blue** (focus): the focus ring only.

### Data
- **Chart Sage** (bar) for other months; **bar-selected** for the selected month; **uncategorized** grey for spending with no category. Category colours are the user's own and are applied through the category chip tint (15% mix on light, 26% on dark with the glyph lifted toward white).

### Named Rules
**The Red Means Over Rule.** Red marks only a real over-budget amount, an overdue bill, an error or a destructive action. Higher spending, a negative net and warnings are amber.

**The Lime Is a Mark Rule.** Lime is never a surface on ivory. It highlights on forest, marks the selected item, or carries the one primary action on a forest ground.

**The No Raw Colour Rule.** Feature code reads colour only through the theme roles; no hex values live in components, so both themes stay complete.

## Typography

**Display Font:** Literata Variable (with Literata, Georgia, Times New Roman, serif), optical sizing on.
**Body Font:** Hanken Grotesk Variable (with Hanken Grotesk, ui-sans-serif, system-ui, Segoe UI, sans-serif).

Both faces are self-hosted from @fontsource-variable packages.

**Character:** A literary serif with real optical sizes sets the figures and headings like a financial page; a warm, plain grotesk carries forms, lists and data without competing.

### Hierarchy
- **Lead Figure** (560, 46px phone / 64px sm+ on Home; 44px / 56px on Budgets, Goals and Recurring; line-height 1.02, -0.025em, tabular lining): the one figure a screen leads with. Smaller figure sizes (40px, 32px, 26px, 24px) set secondary figures such as the net cash flow total.
- **Display** (600, 30/40px on Home, 28/36px page titles, line-height 1.1, -0.012em): page mastheads over a warm hairline rule.
- **Headline** (600, 21px, tight): dialog titles; empty-state titles at 19px.
- **Title** (600, 18px, snug): section and panel headings.
- **Body** (400, 15px, 1.5): running text and descriptions; inputs at 16px on phones so iOS never zooms, 15px from sm.
- **Body Small** (13–14px): row metadata, panel descriptions, hints, legends.
- **Label** (600, 12px, +0.02em, sentence case, ink-3): small column and legend labels. Never uppercase.
- **Data** (600, 14px, tabular): amounts in lists and ledgers.

### Named Rules
**The Tabular Money Rule.** Every amount uses tabular lining numerals, in either face, so columns of money align.

**The Serif Is for Figures Rule.** Literata sets headings and lead figures only; buttons, fields, nav and data rows are Hanken Grotesk.

## Layout

The app shell is a fixed 256px forest rail on the left from 1024px (lg), holding the wordmark, the lime "Add transaction" button, the main nav and a privacy note. Below lg the rail is replaced by a sticky ivory top bar (wordmark plus a primary "Add" button) and a fixed paper bottom nav with five slots: four primary routes and "More", which opens a bottom-sheet list of the rest.

Main content is centred at a 1152px max width with 16px side padding on phones, 24px from 640px and 40px from 1024px; bottom padding of 112px on phones clears the bottom nav and its safe-area inset. The sample-data banner spans the top of the content column.

Home uses a 12-column grid on desktop: the lead band (7 columns, figure, sentence, runway) beside a ruled cash-flow ledger (5 columns), then an 8/4 split with the trend, recent transactions and category breakdown on the left and the forest featured insight, bills, goals and accounts on the right. On phones the right column dissolves (`display: contents`) and items are reordered so the featured insight follows the lead band, then recent activity, bills, trend, breakdown, goals, accounts.

Rhythm: 24–32px between sections inside a grid, 40px between major bands, 20px panel side padding, 12–16px between a heading and its content. Grid children are forced to `min-width: 0` so long names and amounts truncate instead of widening columns on phones.

Responsive data: the month runway legend is three columns from 640px and one ledger line per item (label left, amount right) on phones. On phones the Transactions filter selects fold behind a "Filters" button (with a count of filters applied) so the list starts on the first screen; search stays visible. Dialogs become bottom sheets below 640px. Touch targets are 44px on phones and step down to 40px (36px for small) from 640px. Keyboard-only hints ("Press N…") are hidden on phones.

## Elevation & Depth

Mostly flat, with warm-tinted shadows used sparingly. Depth comes first from tonal layering (ivory canvas, paper cards, sage panels, forest featured block) and from rules; shadows only lift paper off ivory, raise the selected segment, and float dialogs and toasts.

### Shadow Vocabulary
- **Card** (`0 1px 2px rgb(60 48 24 / 0.06), 0 1px 1px rgb(60 48 24 / 0.04)`): paper cards and the primary button.
- **Raised** (`0 2px 4px rgb(60 48 24 / 0.05), 0 8px 24px -12px rgb(60 48 24 / 0.18)`): the selected segment of a segmented control.
- **Pop** (`0 24px 60px -18px rgb(19 50 31 / 0.35), 0 4px 12px rgb(60 48 24 / 0.08)`): dialogs, toasts, the skip link.
- Dark theme swaps these for black-based shadows of the same geometry; the dialog backdrop is `rgb(19 30 23 / 0.42)` light and `rgb(3 7 5 / 0.62)` dark.

### Named Rules
**The Paper on Paper Rule.** Sections that belong to the page sit on it, opened by a rule; only working lists and forms get a paper card, and sage panels carry no shadow or stroke.

## Shapes

Gently rounded and consistent: 8px for buttons, inputs, icon buttons and category chips; 12px for paper cards and toasts; 16px for sage panels, forest blocks and dialogs (square bottom corners when a dialog is a phone sheet); 5px for badges; full rounds for progress tracks, the runway and the mobile nav pill. Strokes are 1px hairlines throughout. The plain section opens with a 1px rule in ink at 80%. True totals close with a 3px double rule in ink. Focus is a 2px focus-blue outline offset 2px with a 4px radius. The brand mark is an open "C" closed by a ledger rule on a 9px-radius tile.

## Components

### Buttons
Confident and quiet; a small immediate press, never a bounce.
- **Shape:** gently rounded (8px), semibold label, 44px tall on phones and 40px from 640px (small: 36px / 32px, 13px text), 16px side padding, optional 16px leading icon.
- **Primary:** ledger green with white text and the card shadow; hover deepens to accent-strong.
- **Secondary (default):** paper with a strong hairline stroke; hover washes to subtle and darkens the stroke to control-border.
- **Ghost:** ink-2 text; hover washes subtle and darkens to ink.
- **Highlight:** lime with forest text, reserved for the one primary action on a forest ground (the rail's "Add transaction").
- **Danger / Danger solid:** red text on paper with a red-tinted hover, or solid red with canvas text, for destructive confirmations only.
- **Press / Focus / Disabled:** press settles by 1px and scales to 0.985 in 100ms; colour transitions in 160ms; focus is the global focus ring; disabled is 50% opacity with a not-allowed cursor; loading swaps the icon for a small spinner and sets aria-busy.
- **Icon buttons:** 44px / 40px (36px small) squares, ink-2, subtle wash on hover, always labelled.

### Chips and Badges
- **Badges:** 12px semibold, 5px radius, 1px stroke. Tones: neutral (subtle ground, hairline), positive (accent-soft), attention (warn-soft), danger (danger-soft), info (info-soft).
- **Sample tag:** transparent ground, info text, a dashed info stroke at 70%, on every made-up record, so sample data reads as not real even without colour.
- **Category chips:** 28px or 36px rounded-square tiles tinted from the category's own colour with a Lucide line glyph.

### Cards / Containers
The Panel vocabulary, chosen by role, not by habit:
- **Card:** paper, 1px hairline, card shadow, 12px radius; for working lists and forms.
- **Sage:** sage ground, no stroke or shadow, 16px radius; for supporting material such as upcoming bills and goals. Inner dividers use sage-strong.
- **Plain:** no box; opened by a 1px ink rule at 80%, title 12px below; for sections that sit on the page itself (trend, recent transactions, breakdown, accounts, cash flow).
- **Forest:** forest ground (forest-2 in dark) with an inset forest-line ring, 16px radius, 20px / 24px padding; one featured block per screen (Home's featured insight, the Insights next step, the weekly check-in next step, Learn's suggested lesson, a lesson's exercise). Links and key figures inside it are lime.
- **Padding:** 16px top, 20px sides, 20px bottom for card and sage.

### Inputs / Fields
- **Style:** paper ground, 1px control-border stroke (3:1), 8px radius, 12px side padding, 44px / 40px tall, 16px text on phones and 15px from 640px, ink-3 placeholder. Selects draw their own ink-3 chevron. Money inputs are text inputs with a leading currency symbol and tabular figures.
- **Label and help:** 13px semibold ink label, "(optional)" in ink-3; 13px ink-3 hint below or a 13px red error with role alert.
- **Hover / Focus:** hover darkens the stroke to ink-2; focus turns it focus-blue with a 3px focus ring at 20%.
- **Error / Disabled:** aria-invalid turns the stroke red with a red ring; after a failed submit focus moves to the first invalid field. Disabled is 60% opacity.
- **Segmented control:** a sunken 3px-padded track; the selected segment is paper with the raised shadow; arrow keys move the selection.

### Navigation
- **Desktop rail:** forest, 256px. Items are 14px, on-forest-2 with 18px icons; hover takes forest-2 at 70%; active is forest-2, semibold on-forest, with a lime icon.
- **Mobile bottom nav:** paper with a hairline top, 56px-tall slots, 11px labels; the active slot gets a 28×48px sage-strong pill behind its icon (lime icon in dark) and semibold ink label; inactive is ink-3.
- **Month switcher:** the month title in Literata acts as the header, beside a paper group of previous/next icon buttons with a strong hairline stroke; "Back to this month" appears only off the current month.

### Dialogs
Native modal dialogs: paper, hairline stroke, 16px radius, pop shadow, header with a 21px Literata title and a hairline under it, a footer on canvas at 70% with right-aligned actions. Below 640px every dialog is a full-width bottom sheet with square bottom corners and safe-area padding. Opening rises in 280ms (sheet slides up in 320ms); closing plays a 140–160ms exit while the last content stays visible. Focus goes to the first form field.

### Toasts
Forest pills (12px radius, pop shadow, inset forest-line ring) centred above the bottom nav on phones and at the bottom of the content column on desktop. Success shows a lime tick that pops in; errors use a danger-soft icon. One optional lime text action, such as Undo.

### Month Runway (signature)
One 16px rounded bar for the whole month's budget, on a sunken track with an inset hairline. Bands, clipped from their own start: spent in forest (lime in dark), any overspend in red past an ink limit tick, bills still expected hatched over sage-strong. An ink pace tick with a small diamond head marks where an even month would be today. The bar is decorative (aria-hidden); every figure is written out in the legend below, three columns from 640px and one ledger line per item on phones, with estimates prefixed "≈" and labelled "estimate". The spent band is labelled "Spent in budgeted categories", never just "spent", so it can't be confused with the month's total spending above it; spending outside budgets is named in the note under the bar.

### Accounting Double Rule (signature)
A true total, such as Home's net cash flow or Recurring's monthly total, sits under a 1px ink rule at 70% and is closed by a 3px double rule in ink, with the figure set in Literata. Used only on real totals, never as decoration.

### Hatched Estimates (signature)
Anything estimated (expected bills in the runway and its legend swatch) is filled with a -45° hatch of ink-3 at 38% (2px line, 6px repeat) and never solid, so it can't be mistaken for a recorded amount.

### Date Stamps (signature)
Bills carry a calendar-style stamp: on Recurring, a 48px-wide 8px-radius tile with a short month at 11px over the day in 20px Literata. Neutral bills are canvas with a strong hairline; bills due within a week invert to forest (lime in dark); overdue bills are danger-soft with red text. On Home's bill list the stamp collapses to a 12px semibold tabular date column, red when overdue.

### Trend Chart
Six square-topped columns (chart sage, the selected month in bar-selected) over a 1px ink baseline, a dashed ink-2 average line with an "avg" label, and a 3px green income tick per month ringed in canvas. Values sit above the columns; a screen-reader table carries the data. Columns are buttons that select the month.

### Motion
State, feedback and continuity only, all behind `prefers-reduced-motion: no-preference`. Easing: out `cubic-bezier(0.16, 1, 0.3, 1)` for arrivals, in `cubic-bezier(0.55, 0, 1, 0.45)` for exits; no overshoot. Durations: press 100ms, quick 160ms, state 240ms, data 420ms. Sections rise 6px in 240ms (list stagger 30ms per item, capped at 120ms); route changes cross-fade only the main column (120ms out, 260ms in) while the shell stays put. Horizontal bars grow once in 640ms, trend columns rise in 560ms, runway bands unroll in 720ms with the estimate 220ms after the record, then each eases between values in 420ms. With reduced motion, entrances become a 120ms fade, view transitions are off, and colour and opacity feedback remains. No money figure animates: amounts always render their final value; only bar geometry moves.

## Do's and Don'ts

### Do:
- **Do** lead each screen with one Literata figure (560 weight, tabular) and follow it with the evidence.
- **Do** choose the panel by role: plain and ruled for page sections, paper card for working lists and forms, sage for supporting material, forest for one featured block per screen.
- **Do** close true totals with the 3px ink double rule, and only true totals.
- **Do** hatch every estimate and word it "≈ … estimate"; mark every sample record with the dashed "Sample" tag.
- **Do** write out every figure a chart shows in text; charts and the runway are decorative to assistive tech.
- **Do** use amber for higher spending, a negative net and warnings; keep red for a real overspend, overdue, error or destructive action.
- **Do** keep amounts in tabular lining numerals everywhere.
- **Do** keep touch targets at 44px on phones and open dialogs as bottom sheets below 640px.
- **Do** read colour only through the theme roles so light and dark stay complete.
- **Do** keep motion to state and feedback with the ease-out curve, and give every motion a reduced-motion path.

### Don't:
- **Don't** animate a money figure: no count-ups, tickers or rolling digits.
- **Don't** add eyebrows or kickers (small uppercase tracked labels above headings); labels are sentence case at 12px.
- **Don't** use coloured side borders thicker than 1px as a card or alert accent.
- **Don't** use red for spending that merely rose or for a negative net cash flow.
- **Don't** put more than one forest featured block on a screen, or use lime as a surface on ivory.
- **Don't** wrap every section in an identical white card or build a strip of equal metric tiles.
- **Don't** draw an estimate solid or present it as a balance.
- **Don't** use Literata for buttons, fields, nav or data rows.
- **Don't** use bounce, spring or overshoot easing.
