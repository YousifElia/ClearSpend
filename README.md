# ClearSpend

**Track your money. Understand your habits. Make better financial decisions.**

ClearSpend is a local-first personal finance web app. You can record or import transactions, set monthly budgets, track recurring bills and savings goals, and get plain-language insights that explain what happened, why it matters, and what to do next. There are also short lessons and optional challenges that build money skills.

It runs in one of two modes:

- **Local-only (default):** everything stays in your browser. No server, no account, no tracking.
- **With accounts (optional):** connect a Supabase project and ClearSpend asks you to sign in with email and password, then syncs your records to your account so they're the same on every device. See [Accounts and sync](#accounts-and-sync).

## Features

- **Home dashboard:** the month's spending up front, with a budget runway showing what's spent, bills still expected (marked as an estimate), what's left and where an even pace would be today. Beside it, a cash-flow slip (income minus spending). Below: one featured insight linked to its records, a six-month trend, recent transactions, spending by category with budget markers, upcoming bills, goals, and tracked account balances. You can browse any month.
- **Transactions:** income, expenses, **refunds** (which lower spending in their category instead of counting as income) and transfers. Add, edit and delete them, with undo. Search and filter by type, category, account or date range, and sort by date or amount. Bulk actions let you recategorize, exclude or delete many at once. You can create categories while entering a transaction, and you can export the filtered list.
- **Budgets:** each month has its own budgets per category. Budgets can be copied to or from another month, and each shows used, remaining, warnings and pacing. Spending in categories without a budget is reported separately.
- **Recurring bills:** set a schedule (weekly to yearly) and mark bills paid, either by recording a new payment or linking an existing transaction. A bill can't be paid twice for the same due date. You can also skip, pause, cancel and undo payments, and subscriptions get their own total.
- **Savings goals:** record contributions and withdrawals, optionally with a matching transfer between accounts. Each goal shows how much to save per month and an estimated finish date with its assumptions stated.
- **Insights:** a short “at a glance” summary for each month (spending vs. a fair previous period, budgets, biggest category changes, savings progress) with one suggested next step, then the top few rule-based insights, each labelled as observed or estimated. There is also a fair month-to-month comparison table and a weekly check-in.
- **Learn:** 12 short lessons, each with an example, an exercise and a quick check, plus 8 optional habit challenges. Each lesson shows the same idea applied to your own records (or says exactly what history is still needed), and the Learn page suggests lessons with the factual reason for each. Progress is tracked.
- **Data:** CSV import (column mapping, validation, duplicate detection, undo), CSV export, and JSON backup and restore (merge or replace).

## Tech stack

React 19, TypeScript (strict), Vite 7, Tailwind CSS 4, Dexie 4 (IndexedDB), Zod 4, PapaParse, React Router 7, lucide icons and self-hosted fonts (Literata and Hanken Grotesk from Fontsource, both SIL Open Font License; see [docs/THIRD_PARTY_NOTICES.md](docs/THIRD_PARTY_NOTICES.md)). Charts are hand-built in HTML/SVG, and each one has a table alternative for screen readers. Motion is plain CSS (no animation library) and follows the reduced-motion setting. Tests use Vitest, fake-indexeddb, Testing Library and jsdom.

## Design

The visual direction is "Editorial Fintech":
- **Colors:** warm ivory paper, deep forest ink and navigation, sage for secondary surfaces, a refined green for actions, and citrus lime used only as a highlight.
- **Type:** Literata sets headings and lead figures; Hanken Grotesk sets the interface. All amounts use tabular numerals.
- **Signature details:** the month runway and the cash-flow slip with its double-ruled total.

Details live in:
- `src/styles/tokens.css`: every color, shadow and motion value, for light and dark.
- `src/styles/index.css`: the Tailwind mapping and the motion layer.
- `DESIGN.md`: the design system's rules.
- `PRODUCT.md`: the product context the design follows.

### Design tooling (optional)

The redesign used three Claude Code skills. They are third-party tools installed into `.claude/`, so they are not version-controlled (see `.gitignore`); the design record they produced (`DESIGN.md`, `PRODUCT.md`, `.impeccable/design.json`, `.impeccable/surfaces/`) is. To reinstall them in a fresh checkout:

```bash
npx impeccable install --providers=claude --scope=project
```

```bash
npx ui-ux-pro-max-cli init --ai claude
```

```bash
npx motion-ai
```

Review screenshots go to `.impeccable/review/` (ignored; `index.html` there is a local gallery).

## Getting started

Prerequisites: Node.js 20.19+ or 22.12+ (required by Vite 7; tested with 22.17) and npm.

```bash
npm install
```

```bash
npm run dev
```

Then open http://localhost:5173. Stop the server with Ctrl+C; your data stays in the browser.

| Command | What it does |
|---|---|
| `npm run dev` | Start the app at http://localhost:5173 (stops with an error if that port is already in use) |
| `npm test` | Unit tests, data-layer integration tests (in-memory IndexedDB) and UI integration tests (jsdom) |
| `npm run test:watch` | The same tests, re-run on every change |
| `npm run typecheck` | TypeScript strict check |
| `npm run lint` | ESLint |
| `npm run build` | Type-check and production build into `dist/` |
| `npm run preview` | Serve the production build at http://localhost:4173 (a different address, so it has its own, separate data) |

## Using ClearSpend day to day

ClearSpend keeps everything in your browser's storage, and browsers keep that storage separately for every **browser, browser profile and exact address**. To always see the same data:

- Start it with `npm run dev` and open **http://localhost:5173**, in the same browser and profile every time. `http://127.0.0.1:5173` and `http://localhost:4173` (`npm run preview`) count as different sites and start empty.
- If port 5173 is busy, the dev server stops with "Port 5173 is already in use" rather than moving to another port, so you can't land on an empty copy by accident. Close whatever is using the port and start again.
- Don't use a private or incognito window: its storage is thrown away when the window closes.
- The first time, go to Settings → Privacy and ask the browser to keep ClearSpend's data, so it isn't cleared automatically when the disk is low.
- Download a backup regularly from Settings → Data. It's the only copy outside this browser. Backups are plain, **unencrypted** JSON containing every record, so keep them somewhere private.
- To move to another browser or computer, restore that backup there (on the welcome screen or in Settings → Data), or turn on accounts and sign in on both.

## Accounts and sync

Optional. Without the two settings below, ClearSpend stays local-only and never loads the Supabase library.

**Try it locally first (Docker):** the official Supabase CLI (a dev dependency) runs the real Supabase services on your computer: Postgres, Auth, the REST API, Studio and a development mailbox. Configuration is in [`supabase/config.toml`](supabase/config.toml); the stack applies the migrations in `supabase/migrations/` when it starts.

| Step | Command |
|---|---|
| Start Docker Desktop, then the local services | `npm run supabase:start` |
| Write the app's local settings (`.env.local-supabase.local`: local URL and publishable key only) | `npm run supabase:env` |
| Run the app against them, at http://localhost:5175 | `npm run dev:local-supabase` |
| Read sign-up and reset emails | Mailpit at http://127.0.0.1:54324 |
| Look at the data | Studio at http://127.0.0.1:54323 |
| Re-apply the migrations from scratch (deletes local data) | `npm run supabase:reset` |
| Stop the local services (local data is kept in Docker volumes) | `npm run supabase:stop` |

The local app runs on port 5175, a different address from the everyday 5173, so test accounts never share browser storage with your real local records. Local settings stay in `.env.local-supabase.local`, hosted ones in `.env.local`; both are git-ignored.

**Tests that need the local stack** (run them after `npm run supabase:start`; `npm test` doesn't need Docker):

| Command | What it checks |
|---|---|
| `npm run test:db:local` | [`supabase/security-tests/records_security.sql`](supabase/security-tests/records_security.sql) inside the local Supabase database, as the `postgres` role (rolled back; leaves nothing behind) |
| `npm run test:integration:local` | Node tests through `@supabase/supabase-js`: sign-up, email confirmation and password reset via the local mailbox, wrong passwords, redirect allow-list, expired sessions, network failures (`src/integration/auth.integration.ts`); access rules for two disposable users and signed-out visitors through the REST API (`access.integration.ts`); and the full sync scenario suite through the app's real Supabase adapter (`engine.integration.ts`) |
| `npm run test:e2e:local` | The whole app in your installed Chrome (Playwright), with separate browser profiles: sign-up and confirmation through the app, every record type syncing between two profiles, edits and deletions, reloads and restarts, an unreachable server, the browser's offline mode, an interrupted sync, switching accounts, sample data, upload consent, password reset and an expired session (`e2e/`). Needs `npm run supabase:env` first. |

All test users and records are synthetic and are deleted afterwards. The local mailbox catches every email the local Auth service sends; that proves the flows and links work, **not** that a hosted project's email provider delivers mail.

**Connect a hosted project later:**

1. Create a Supabase project (the Free plan is enough for personal use), then apply the migration in `supabase/migrations/` with the SQL editor, the Supabase CLI (`supabase link`, then `supabase db push`) or the Supabase MCP.
2. Run [`supabase/security-tests/records_security.sql`](supabase/security-tests/records_security.sql) on the project. It checks the access rules with two made-up users inside a transaction that is rolled back, and ends with "records security tests passed". Don't run `local_supabase_shim.sql` there: it's only for the PGlite tests.
3. In Authentication → Sign In / Providers, keep **Email** on with **Confirm email** on, minimum password length 8, and anonymous sign-ins off. In Authentication → URL Configuration, set the Site URL to the address you open ClearSpend from (`http://localhost:5173` for everyday local use) and add any other addresses (for example your computer's LAN address) to the Redirect URLs.
4. Copy `.env.example` to `.env.local` and fill in the Project URL and the **publishable** key from Project Settings → API. Never put the secret (service-role) key in any `VITE_` variable: those are built into the page.
5. Restart `npm run dev`.

**Email:** Supabase's built-in email service only delivers to members of your Supabase organization, about 2 emails per hour, and isn't meant for production. Until you add a custom SMTP provider (Authentication → Emails → SMTP settings), nobody outside your team can confirm a new account or receive a password reset.

**Security model:**

- Every row belongs to one user. The server sets the owner from the signed-in session and never lets it change, so a crafted request can't create or move rows into another account.
- Row level security limits reading, adding, changing and deleting to the owner's own rows. Signed-out visitors (the `anon` role) have no access at all, and anonymous Supabase sign-ins are refused.
- The client only ever holds the public publishable key.
- [`supabase/security-tests/records_security.sql`](supabase/security-tests/records_security.sql) checks all of this, and `npm test` runs it against the real migration on PGlite (Postgres compiled to WebAssembly), together with deliberately weakened copies of the migration to prove the checks catch them.

**First sign-in on a browser that already has records:** ClearSpend lists what it holds (transactions, accounts, budgets, bills, goals and so on) and asks before uploading anything. You can download a backup first. **Add them to my account** merges them: nothing in the account is replaced, records both sides have keep the account's version, and only the rest is uploaded. **Not now** signs you out and leaves the browser's records untouched. Sample records are never uploaded. Records from a different account are never merged: if a browser still holds another account's unsynced changes, ClearSpend warns and only removes them if you say so.

**Syncing and conflicts:**

- Changes save on the device first and sync about a second and a half later, when the window regains focus, when the connection comes back, and every minute. Offline changes wait on the device and are sent when you reconnect; a failed or repeated send is safe to retry.
- **When two devices change the same record, the newer edit wins**, judged by when each change was made on its device, not by when it reached the server. An older offline edit that arrives late never overwrites a newer one, and an edit made before a deletion never brings the record back (an edit made after it does). Whole records win or lose: changes to different fields of the same record aren't combined.
- Device clocks decide "newer". A clock set noticeably wrong can make the wrong edit win; edit times are capped at server time, so a clock running fast can't win indefinitely.
- Two devices offline can each create a record that must be unique (a budget for the same month and category, a payment for the same bill due date, the same challenge period). Every device keeps the one with the lower id and removes the other.
- Deleted records stay on the server as tombstones (an id with no data) so every device learns about the deletion.

**Other behaviour:**

- Sign-in is required. After the first sign-in, the app opens offline; the first sign-in on each device needs a connection.
- **Sign out** (Settings → Account and sync) removes the records from that browser only, after warning if changes haven't synced yet. If a session expires, **Sign in again** keeps the unsynced changes and resumes.
- **Delete everything** and **Restore backup → Replace** apply to the account, so they reach every signed-in device.

**What has and hasn't been verified:**

| Layer | Fake / simulated | PGlite (real Postgres, Supabase shim) | Local Supabase stack | Hosted Supabase |
|---|---|---|---|---|
| Access rules (RLS, grants, ownership) | — | `npm test` | `test:db:local`, `test:integration:local` | not yet |
| Sync engine scenarios | `npm test` | `npm test` | `test:integration:local` | not yet |
| Sign-in, email links, sessions | `npm test` (fake account service) | — | `test:integration:local`, `test:e2e:local` | not yet |
| Whole app across browser profiles | — | — | `test:e2e:local` | not yet |

Real email delivery, a hosted project's settings and rate limits, and production hosting haven't been tested.

**Troubleshooting Docker Desktop on Windows:** if it quits at start-up with "remove `…\Docker\run\dockerInference`: The file cannot be accessed by the system" (or the same error for `docker-secrets-engine\engine.sock`), a socket file left by an earlier run can't be removed by Windows. Quit Docker Desktop and delete that file from WSL, for example `wsl --exec rm -f /mnt/c/Users/<you>/AppData/Local/Docker/run/dockerInference`, then start Docker Desktop again.

## Project layout

```
src/domain/     Pure financial logic: money, dates, summaries, budgets, recurring bills,
                goals, insights, weekly check-in, challenges, CSV import/export, backup. No UI.
src/data/       Persistence (Dexie/IndexedDB) and the data-access functions screens call.
src/sync/       Optional sync: change tracking, push/pull engine, Supabase adapter, status.
src/auth/       Optional accounts: sign-in screens, session, linking a device to an account.
supabase/       Local stack configuration (config.toml), database migrations, and their security tests
                (security-tests/).
src/integration/ Tests against the local Supabase stack (Node).
e2e/            Browser tests against the local Supabase stack (Playwright).
scripts/        Local Supabase helpers (settings file, database security tests).
src/hooks/      Live data context, formatters, theme, selected month.
src/components/ Design system (ui/), charts, layout and navigation.
src/features/   One folder per section (dashboard, transactions, budgets, ...).
src/content/    Lesson content.
src/config/     Branding (name, tagline). Colors live in src/styles/tokens.css.
```

## Financial rules (summary)

The complete rules are in [docs/FINANCIAL_RULES.md](docs/FINANCIAL_RULES.md); the backup file is documented in [docs/BACKUP_FORMAT.md](docs/BACKUP_FORMAT.md).

- Money is stored as integer cents and never as floating point.
- Income adds to income and expenses add to spending. **Refunds** subtract from spending in their category. **Transfers** between your own accounts, including credit-card payments and moves to savings, are never income or spending.
- **Excluded** transactions stay in your history but never count in reports or budgets. They still affect tracked account balances.
- **Savings-goal contributions** are allocations, not spending, so they can't be double-counted.
- **Recurring bills** are expected amounts until you mark them paid. Bill payments count as committed spending in budget pacing, so rent paid on the 1st doesn't look like overspending.
- Comparisons for a month or week that is still in progress use the same days of the previous period.
- **Tracked balances** come only from your opening balance plus recorded transactions. They are not your bank's balance.

## How data is stored

The app always works from a copy in this browser's IndexedDB, so screens are instant and it keeps working offline.

- **Local-only mode:** that copy is the only one. Nothing is sent anywhere, and data doesn't sync between devices or browsers.
- **With accounts:** the copy also syncs to your account's rows in the Supabase database (see below). Sample data never syncs.
- Neither copy is **end-to-end encrypted**. The browser copy isn't encrypted by ClearSpend; the server copy is protected by your password and row level security, and the project's administrator can read it.
- Clearing site data (or your browser's history "cookies and site data") erases it, so download a backup regularly (Settings → Data).
- Backups and CSV exports are plain files and aren't encrypted either.
- Settings → Privacy can ask the browser for persistent storage and can delete everything.

## Importing and exporting

- **Import:** go to Transactions → Import CSV. Choose a file, confirm the column mapping, date format and amount convention, match categories, then review and confirm. Re-imported rows are detected as duplicates, even if you edited them after the first import, and duplicates are only matched within the same account. On a credit-card account, credits are imported as refunds, and rows that look like card payments are unticked because they're transfers. Rows that look like transfers between your own accounts get a warning. Every import can be undone from the result screen or from Settings → Data.
- **Export:** a CSV of all transactions or the filtered list (ClearSpend can import its own CSV back, apart from transfers). A full **JSON backup** is in Settings → Data.
- **Restore:** a backup can be restored in Settings or on the welcome screen. The file is validated in full first, and restore offers merge or replace.

## Sample data

On first run you can load six months of sample data. Every sample record is labelled "Sample" and can be removed in one click from the banner or Settings, which leaves your own records untouched.

## Current limitations

- Single currency: changing the display currency relabels amounts and doesn't convert them. Only two-decimal currencies are supported.
- Reporting periods are calendar months. Custom pay-cycle months aren't supported.
- Budgets don't roll unused amounts over to the next month.
- Transfers can't be imported from CSV; use a JSON backup for them.
- No notifications. Alerts appear only inside the app.
- **No bank connection.** Transactions come only from manual entry or CSV files you download from your bank yourself.
- **Sync is optional and new.** Without a Supabase project, data stays in one browser on one device. With one, sync uses last-write-wins per record (no field-level merging) and isn't instant: changes reach other devices within about a minute.
- **Not a production service.** ClearSpend hasn't had a security audit, isn't hosted at a public address, and has no account deletion inside the app (delete a user in the Supabase dashboard; their records go with them).
- **Testing is incomplete in real browsers.** The automated suite (unit, data-layer and UI integration tests) runs in jsdom, not a real browser, and there is no Playwright-style real-browser test suite yet. Scripted checks in desktop Chrome have covered first run, navigation, adding and removing sample data, persistence after a reload, backup and restore, CSV export and re-import, and Home/Budgets totals against the stored records, at 1440px and a 390px phone viewport, in light and dark themes. **Not yet tested:** Safari, Firefox, real phones and tablets, screen readers, and automated accessibility scanning (such as axe). Accessibility so far rests on semantic roles and labels exercised by the tests, visible keyboard focus, colour contrast calculated for the theme colours, and reduced-motion support.
- Card-payment and transfer detection in CSV imports uses description patterns (e.g. “PAYMENT – THANK YOU”), so unusual bank wording may need manual unticking.
- Refunds can't be split across several categories.

## Features that would need external services

- **Bank connections:** not implemented, and the app says so. A real connection needs a banking data provider, credentials and a secure server. The insight engine and data layer are separated so a provider could be added later.
- **AI-powered insights:** not used. Insights come from documented rules (`src/domain/insights`). An AI provider could implement the same `InsightProvider` interface, provided it is clearly labelled as AI.
- **Cloud sync:** optional, through Supabase (see [Accounts and sync](#accounts-and-sync)).

## Disclaimer

ClearSpend provides general financial information and education. It is not personalized legal, tax, investment or professional financial advice.
