# Folio — iOS Spending Tracker · Build Plan

> Status: **DRAFT FOR REVIEW**. Nothing gets built until you approve this plan.
> "Folio" is a working name; see [Open decisions](#13-open-decisions-for-you).

---

## 1. The idea in one paragraph

Folio is a private, on-device spending tracker built around **your real bank statements**. You file statements from any month or year (PDF, CSV, OFX, or a photo of a paper statement). Folio pulls out every transaction, checks that the numbers add up against the statement's own balances, files everything into a local database, and shows where your money went: this month, across years, by category, and by merchant. Nothing leaves the phone. There's no bank login and no server.

The look comes from **an accountant's ledger printed on a Risograph**: warm paper, ink-black type, red ink for spending, green for income, hairline rules instead of floating cards, and a few tactile moments like a rubber stamp when a statement balances and a monthly recap that prints out as a receipt.

---

## 2. Tech stack decision

You're on **Windows**. Native Swift/SwiftUI apps need Xcode, and Xcode only runs on macOS. So the stack below is the one you can actually build, preview, and ship from this PC.

| Layer | Choice | Why |
|---|---|---|
| Framework | **Expo SDK 58** (React Native, New Architecture, TypeScript strict) | Builds iOS apps from Windows. Cloud builds and TestFlight upload go through EAS. |
| Native bits | **Local Expo module written in Swift** (`modules/statement-reader`) | Gives direct access to Apple's PDFKit, Vision OCR, VisionKit scanner, and the on-device Foundation Models. EAS compiles it in the cloud, so no Mac is needed. |
| Navigation | `expo-router` (tabs + modal stacks) | File-based routing and native stack transitions |
| Database | `expo-sqlite` + **Drizzle ORM** (typed schema, migrations, live queries) | Real relational DB on the device. Screens update live when data changes. |
| Encryption at rest | iOS Data Protection set to **Complete** (entitlement), DB key material in Keychain, and a **Face ID** app lock | The data is unreadable while the phone is locked. This also keeps the App Store export-compliance answer simple. Optional extra: SQLCipher (see §13). |
| Charts | `@shopify/react-native-skia` with custom-drawn charts (`victory-native` only where it saves time) | Lets us draw charts by hand. Stock chart libraries are a big part of why apps look generic. |
| Motion | Reanimated 4, Gesture Handler, `expo-haptics` | 120 Hz springs, swipe gestures, tactile feedback |
| Icons | SF Symbols via `expo-symbols` | Native icons, never emoji |
| Fonts | Instrument Serif (display numbers), SF Pro (UI), IBM Plex Mono (receipts) | All free-licensed (OFL) or system fonts |
| File intake | `expo-document-picker`, `expo-file-system`, `expo-crypto` (SHA-256), "Open in Folio" via registered document types | Import from the Files app, Mail, AirDrop, or the share sheet |
| Parsing | `papaparse` (CSV), a small custom OFX/QFX parser, and Swift PDFKit/Vision for PDFs and scans | See §6 |
| State | Drizzle live queries for data; Zustand for UI-only state | Fewer layers to maintain |
| Quality | Jest + React Native Testing Library, parser fixture suite, ESLint, Prettier, `tsc --noEmit`, Maestro e2e (later) | |
| Ship | **EAS Build → EAS Submit → TestFlight** | One command from Windows |

**Alternative, if you have or can borrow a Mac:** a pure SwiftUI + SwiftData + Swift Charts app. It's a bit more native, but every UI change would need a Mac or a cloud Mac CI round-trip. I recommend Expo for your setup. (Decision #1 in §13.)

---

## 3. Skills to install (found with FindSkills)

✅ **Already done:** `find-skills` (vercel-labs/skills, 3.8M installs) is installed at `~/.claude/skills/find-skills/SKILL.md`. I read the file before installing it. It contains only instructions and runs no scripts.

Using it, I searched the skills.sh registry for this project. **Proposed installs (after your approval):**

| Skill | Source | Why we need it |
|---|---|---|
| `expo-overview`, `expo-project-structure`, `expo-router` | **expo/skills** (official, by Expo) | Correct project setup and navigation patterns for SDK 58 |
| `expo-native-ui`, `expo-design-system`, `expo-animation` | expo/skills | Native look and feel, design tokens, Reanimated and haptics patterns |
| `expo-module`, `expo-dev-client` | expo/skills | The Swift PDF/OCR module and development builds on your iPhone |
| `eas-app-stores` | expo/skills | EAS Build, Submit, and TestFlight (includes a TestFlight reference) |
| `vercel-react-native-skills` | vercel-labs/agent-skills (~239K installs) | React Native performance (long transaction lists, renders) |
| `emil-design-eng` | emilkowalski/skills (~347K installs) | Design-engineering taste and animation craft, which helps avoid a template look |

Optional, to review first: `leonxlnx/taste-skill → design-taste-frontend` (~600K installs, anti-generic-AI design rules, but web-focused and from a less established author). If we went the SwiftUI route instead: `twostraws` SwiftUI Pro and SwiftData Pro (Paul Hudson).

I'll read each skill's SKILL.md before installing it and install globally (`~/.claude/skills`).

---

## 4. Design direction: "Ledger, printed on a Riso"

### 4.1 What makes it *not* look AI-made
**Banned:** purple/blue gradients, glassmorphism everywhere, ✨ "AI insights", emoji category icons, identical rounded cards with drop shadows, centered-everything hero layouts, Inter/Poppins defaults, pie charts with 9 rainbow slices.

**Used instead:**
- **Typography does the hierarchy.** Huge serif numbers, small caps labels, tabular digits.
- **Hairline rules and paper.** Sections are separated like a printed ledger: 0.5 pt rules and margin notes instead of floating cards.
- **A restrained "ink" palette.** One red, one green, one ochre, plus 8 muted Risograph-style category inks.
- **Asymmetric layouts.** Left-aligned numbers with labels in the margin, like an annotated page.
- **A faint paper grain** on backgrounds (under 3% opacity). Charts get a slight ink "overprint" effect where colors overlap.
- **Copy with a voice.** Dry and plain, like a good accountant: *"You're $84 under last month's pace."* · *"Nothing filed for March 2024."* · *"Balanced to the cent."*

### 4.2 Palette

| Token | Paper (light) | Night ledger (dark) | Use |
|---|---|---|---|
| `bg` | `#F3EFE6` warm paper | `#121110` warm black | App background |
| `surface` | `#FBF9F4` | `#1C1A18` | Sheets, lists |
| `ink` | `#1C1B19` | `#EDE8DE` | Primary text |
| `ink-2` | `#6B6760` | `#9A948A` | Secondary text |
| `rule` | `#DDD6C8` | `#2E2B27` | Hairlines |
| `vermilion` | `#D9452B` | `#EF6A4F` | Spending, "in the red" |
| `ledger-green` | `#2F6B4F` | `#5FA883` | Income, under budget |
| `ochre` | `#C8922A` | `#E0AE4C` | Warnings, pace alerts |

Category inks (Riso-inspired): teal `#2C7A7B`, plum `#7A3E65`, cobalt `#2E5AAC`, rust `#B5532E`, sage `#6E8B5E`, slate `#5A6473`, rose `#C46A7A`, mustard `#B8892F`.

### 4.3 Type scale
- **Display / big amounts:** Instrument Serif, 56/64 pt, with tight tracking and a smaller-size currency symbol.
- **UI:** SF Pro Text/Display at Apple's Dynamic Type sizes, so accessibility text sizes work.
- **Numbers in lists:** SF Pro with `tabular-nums`, so decimals line up in a column.
- **Receipts and statement IDs:** IBM Plex Mono.

### 4.4 Signature moments (the creative touch)
1. **The Ink Calendar.** The month is shown as a grid of days. Each day is an ink dot whose size and density reflect how much you spent. Tap a day to see its transactions.
2. **The Pace Line.** On the home screen, a thin line shows this month's cumulative spending against last month's at the same day. Being ahead or behind pace is the headline, not a raw total.
3. **"Balanced" stamp.** When an imported statement reconciles (opening balance + transactions = closing balance), a rubber stamp lands on it with a haptic thud. If it doesn't balance, an ochre "Check me" tab appears instead.
4. **The Receipt (monthly recap).** Each finished month prints out as a long thermal-paper receipt: torn edges, monospaced lines, and a "printing" reveal. It lists categories, top merchants, and biggest day. You can share it as an image.
5. **The Statement Vault.** Statements are stored like a filing drawer, one row per account and year, with 12 month tabs. Filed months are inked in; missing months are hollow, so gaps in your history are obvious.
6. **Odometer numbers.** Totals roll digit by digit when they change.
7. **App icon.** A folded ledger corner with one vermilion ink dot. No dollar signs or piggy banks.

Before writing feature code, I'll build a **design-system screen** (tokens and components on one page) so you can approve the look on your iPhone.

---

## 5. App structure (screens)

Bottom tabs, with native iOS tab bar behavior:

| Tab | Screen | Contents |
|---|---|---|
| **Now** | Month at a glance | Month-to-date spending (big serif), Pace Line, Ink Calendar, top 4 categories as ink bars, the latest 5 transactions, and an "Unfiled months" nudge |
| **Ledger** | All transactions | Grouped by day with sticky date headers. Full-text search, filters (account, category, amount, date range), swipe to recategorize, multi-select bulk edit. *"Apply to all 14 'STARBUCKS' transactions?"* creates a rule. |
| **Trends** | Insights | Month/Year/All switcher. Category breakdown as horizontal ink bars, 12-month trend, same month vs. last year, top merchants, subscriptions and recurring charges, income vs. spending, and a list of "The Receipts" |
| **Vault** | Statements & accounts | Filing drawer per account and year, coverage gaps, statement detail (reconciliation status, original file viewer, transactions), and the primary **"File a statement"** action |

Modals and stacks: Import flow (§6), Transaction detail (edit category, merchant, note, split), Category & Rules editor, Budgets, Settings (Face ID lock, currency, backup/export, erase all), Receipt recap viewer, Onboarding (3 screens: what Folio is, privacy promise, file your first statement).

---

## 6. Statement import: the core feature

### 6.1 Ways to get a statement in
- **Files picker:** multi-select, so you can bring in years of statements at once.
- **"Open in Folio"** from Mail, Files, Safari, or AirDrop. The app registers PDF, CSV, OFX, QFX, and QBO as document types.
- **Scan paper:** the VisionKit document camera with automatic edge detection.
- **Photos:** a screenshot or photo of a statement.

### 6.2 Supported formats and how each is read

| Format | How |
|---|---|
| **CSV / XLS-exported CSV** | papaparse, then auto-detect columns (date, description, amount, or separate debit/credit columns, and balance) from header names and value patterns |
| **OFX / QFX / QBO** | A small custom parser. These are structured, so they're the easiest and most exact. |
| **PDF with a text layer** (most bank PDFs) | Swift PDFKit extracts text **with x/y positions**. We rebuild rows and columns from those positions, find the transaction table by date and amount patterns, and join multi-line descriptions. |
| **Scanned PDF / photo** | Swift Vision OCR with bounding boxes, then the same row-rebuilding pipeline |
| **Messy layouts** (optional, iOS 26+ with Apple Intelligence) | Apple's **on-device** Foundation Models turn page text into structured transactions using guided generation. This runs entirely on the iPhone and is never sent anywhere. |

### 6.3 Pipeline

```
file → fingerprint (SHA-256; reject exact duplicate files)
     → detect format → extract raw rows
     → map columns (auto; you confirm once per bank → saved as an Import Profile)
     → normalize (dates, sign conventions for credit cards vs. checking, currency, integer cents)
     → VERIFY: running-balance check row by row + opening/closing reconciliation
     → dedupe against existing data (handles overlapping statements)
     → categorize (your rules → learned merchant memory → built-in merchant dictionary → optional on-device model)
     → detect transfers between your own accounts & card payments (so they aren't counted as spending)
     → REVIEW screen (what's new, what's a duplicate, anything low-confidence highlighted)
     → commit in one DB transaction → "Balanced" stamp
```

**Why the balance check matters:** bank PDFs vary wildly. Statements usually print a running balance, so every parsed row can be checked: `previous balance + amount = printed balance`. A row that fails is flagged immediately. This catches sign mistakes, missed rows, and OCR errors without guessing, so you can trust the data.

**"Teach it once":** the first statement from a new bank may need a quick column confirmation. After that, the layout is remembered and later statements from that bank import with one tap.

---

## 7. Database design (SQLite on device, via Drizzle)

Money is always stored as **integer minor units** (cents), never floating point. Every table has `created_at` and `updated_at`.

```
accounts         id, name, institution, type(checking|savings|credit|cash), currency,
                 last4, ink_color, archived
statements       id, account_id→accounts, file_name, file_sha256 UNIQUE, stored_path,
                 format(pdf|csv|ofx|scan), period_start, period_end,
                 opening_minor, closing_minor, reconciled(bool), diff_minor,
                 import_profile_id, imported_at, txn_count
transactions     id, account_id, statement_id, posted_date, amount_minor, currency,
                 raw_description, merchant_id, category_id, note, is_transfer,
                 transfer_pair_id, recurring_id, dedupe_hash UNIQUE, confidence,
                 split_parent_id
merchants        id, display_name, match_key UNIQUE, default_category_id, ink_color
categories       id, name, parent_id, kind(expense|income|transfer), ink_color,
                 sf_symbol, sort, is_system
rules            id, match(contains|starts|regex|exact), pattern, amount_min, amount_max,
                 account_id?, set_category_id, set_merchant_id, priority, origin(user|learned)
import_profiles  id, institution, fingerprint, column_map(json), date_format,
                 sign_convention, sample_header
budgets          id, category_id, month(YYYY-MM | 'default'), limit_minor
recurring        id, merchant_id, cadence(weekly|monthly|yearly), typical_minor,
                 next_expected, active
transactions_fts FTS5 virtual table (raw_description, merchant name, note) for instant search
meta             schema_version, settings key/values
```

**Indexes:** `transactions(posted_date)`, `(account_id, posted_date)`, `(category_id, posted_date)`, `(merchant_id)`. These keep the queries fast even with many years of data (tens of thousands of rows).

**Statement files:** originals are copied into the app's private sandbox, also protected with Data Protection Complete, so you can always open the source PDF from any transaction.

**Backup and restore:** export everything as a single `.folio` archive (the DB plus statement files) through the share sheet to iCloud Drive or Files, with an optional password. Restore imports it back. CSV export is available for spreadsheets. (iCloud sync is out of scope for v1; see §12.)

**Migrations:** Drizzle-generated SQL migrations run at startup inside a transaction. Each one has a test.

---

## 8. Project layout

```
TrackSpending/
├─ app/                         expo-router routes
│  ├─ (tabs)/index.tsx          Now
│  ├─ (tabs)/ledger.tsx
│  ├─ (tabs)/trends.tsx
│  ├─ (tabs)/vault.tsx
│  ├─ import/                   pick → map → review → done
│  ├─ transaction/[id].tsx
│  ├─ statement/[id].tsx
│  ├─ receipt/[month].tsx
│  └─ settings/…
├─ src/
│  ├─ db/                       schema.ts, client.ts, migrations/, queries/
│  ├─ import/                   detect, csv, ofx, pdf-rows, normalize, verify,
│  │                            dedupe, transfers, profiles
│  ├─ categorize/               rules engine, merchant dictionary, learning
│  ├─ domain/                   money.ts, dates.ts, recurring.ts, pace.ts
│  ├─ design/                   tokens, typography, grain, components/
│  │                            (MoneyText, Odometer, InkBar, InkCalendar,
│  │                             Stamp, Receipt, Rule, MarginLabel, Sheet…)
│  └─ features/                 now/, ledger/, trends/, vault/, onboarding/
├─ modules/statement-reader/    Swift: PDFKit text+positions, Vision OCR,
│                               VisionKit scanner, FoundationModels (iOS 26+)
├─ __tests__/fixtures/          SYNTHETIC statements for multiple bank layouts
├─ assets/ fonts, icon, splash
├─ app.config.ts  eas.json  drizzle.config.ts
└─ PLAN.md
```

Note: your home folder `C:\Users\yousi` is itself a git repo. I'll run `git init` **inside TrackSpending** so this project gets its own clean repository.

---

## 9. Build phases and milestones

Each phase ends with something you can see on your iPhone and approve.

| # | Phase | What gets built | You review |
|---|---|---|---|
| **0** | Setup | Install approved skills, create the Expo project, git, ESLint/Prettier/TS strict, `eas init`, fonts | The project runs in Expo Go on your phone |
| **1** | Design system | Tokens, light/dark, paper grain, type scale, core components, a static "kitchen sink" screen, and static mock screens for all 4 tabs | **Look and feel sign-off** before any logic |
| **2** | Database | Drizzle schema, migrations, seeded categories, money/date utils, queries, plus unit tests | Tests pass; demo data appears in the mock screens |
| **3** | Import v1 | CSV and OFX import, column mapper, Import Profiles, verify/reconcile, dedupe, review screen, Vault filing drawer, Balanced stamp | Import a real CSV/OFX export from your bank |
| **4** | Core screens live | Now (pace, Ink Calendar), Ledger (search, filters, bulk edit, rules), Trends, transaction detail, transfer detection, recurring detection | Use it with real data |
| **5** | PDF and scans | Swift `statement-reader` module (PDFKit + Vision + scanner), row rebuilding, running-balance checks, optional on-device Apple model, and the switch to an **EAS development build** | Import your real PDF statements |
| **6** | Polish and trust | The Receipt recap, odometer, haptics, Face ID lock, backup/restore, CSV export, budgets, onboarding, empty states, VoiceOver and Dynamic Type pass, app icon and splash | Full app walkthrough |
| **7** | TestFlight | `eas.json` profiles, bundle ID, `ITSAppUsesNonExemptEncryption`, privacy manifest, `eas build -p ios --profile production` → `eas submit`, internal testers, then the external tester group (Beta App Review) | You install it from TestFlight |

---

## 10. TestFlight path (from Windows)

1. **You:** join the Apple Developer Program ($99/yr) at developer.apple.com. Your Apple ID and payment have to be entered by you.
2. **You:** create a free Expo account at expo.dev and run `npx eas-cli login` in the terminal.
3. **Me:** configure `app.config.ts` (bundle ID, e.g. `com.yousifelia.folio`, version, build number auto-increment, entitlements, document types, privacy manifest) and `eas.json` (development / preview / production profiles).
4. **Both:** the first `eas build -p ios --profile production` asks you to sign in to Apple *in your terminal*. EAS then generates and stores the certificates and provisioning profiles. I never handle your Apple password.
5. **Me:** `eas submit -p ios --latest` uploads to App Store Connect. This can create the app record and an App Store Connect API key on the first run.
6. **You (App Store Connect):** add yourself and up to 100 internal testers in TestFlight. No review is needed for internal testers. External testers (up to 10,000) need a short Beta App Review, a test description, a feedback email, and a privacy policy page (I'll write a simple one).
7. **App Privacy label:** "Data Not Collected", because everything stays on the device. **Export compliance:** the app uses only Apple's built-in encryption, so `ITSAppUsesNonExemptEncryption = false`.

Later builds are just `eas build --auto-submit`. JavaScript-only fixes can also ship through EAS Update without a new build.

---

## 11. Privacy and security
- No accounts, no servers, no analytics SDKs, and no third-party network calls. The app has no reason to touch the network at all.
- Data Protection **Complete**, so files are encrypted whenever the phone is locked.
- Optional Face ID or passcode lock. The app hides its content in the iOS app switcher.
- Statement parsing, OCR, and the optional AI step all run **on device**.
- "Erase everything" in Settings is permanent and requires confirmation.
- Test fixtures are **synthetic statements I generate**. Your real statements never go into the repo.

---

## 12. Out of scope for v1 (good v2 candidates)
- iCloud sync across devices (CloudKit)
- Live bank connections (Plaid and similar need a server, compliance work, and fees)
- Multi-currency conversion. v1 tracks each account in its own currency and totals per currency.
- Home-screen widgets (Now and pace), an "Annual Report" year-in-review, and shared or household budgets
- An Android build (Expo makes this cheap later)

---

## 13. Open decisions for you

1. **Stack:** Expo + a Swift module, built from Windows (**recommended**), or native SwiftUI (needs a Mac)?
2. **Name:** *Folio* (working name), *Margins*, *Stub*, *Ebb*, or your own? It has to be unique on the App Store.
3. **Which banks or countries and currency?** This tells me which date formats, CSV layouts, and PDF layouts to build synthetic test statements for first.
4. **What files do your banks give you?** PDF only, or also CSV/OFX? This sets the order of Phases 3 and 5.
5. **Your iPhone model and iOS version.** The on-device AI parsing step needs iOS 26 and Apple Intelligence (iPhone 15 Pro or newer). Everything else works without it.
6. **Do you already have an Apple Developer account?** If not, start enrollment now, because approval can take a day or two.
7. **Extra encryption:** Data Protection only (**recommended**, simpler export compliance), or also SQLCipher database encryption?
8. **Design direction:** do you like the "Ledger on a Riso" look, or want me to explore alternatives in Phase 1?
