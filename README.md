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
| Read sign-up and reset emails (written in [`supabase/templates/`](supabase/templates/); restart the services after changing one) | Mailpit at http://127.0.0.1:54324 |
| Look at the data | Studio at http://127.0.0.1:54323 |
| Re-apply the migrations from scratch (deletes local data) | `npm run supabase:reset` |
| Stop the local services (local data is kept in Docker volumes) | `npm run supabase:stop` |

The local app runs on port 5175, a different address from the everyday 5173, so test accounts never share browser storage with your real local records. Local settings stay in `.env.local-supabase.local`, hosted ones in `.env.local`; both are git-ignored.

**Tests that need the local stack** (run them after `npm run supabase:start`; `npm test` doesn't need Docker):

| Command | What it checks |
|---|---|
| `npm run test:db:local` | [`supabase/security-tests/records_security.sql`](supabase/security-tests/records_security.sql) and [`plaid_security.sql`](supabase/security-tests/plaid_security.sql) inside the local Supabase database, as the `postgres` role, twice: with the local stack's automatic grants, and without them, as on a project created today (rolled back; leaves nothing behind) |
| `npm run test:integration:local` | Node tests through `@supabase/supabase-js`: sign-up, email confirmation and password reset via the local mailbox, wrong passwords, redirect allow-list, expired sessions, network failures (`src/integration/auth.integration.ts`); access rules for two disposable users and signed-out visitors through the REST API (`access.integration.ts`); and the full sync scenario suite through the app's real Supabase adapter, including bank refreshes racing with unsynced edits (`engine.integration.ts`) |
| `npm run test:e2e:local` | The whole app in your installed Chrome (Playwright), with separate browser profiles: sign-up and confirmation through the app, every record type syncing between two profiles, edits and deletions, reloads and restarts, an unreachable server, the browser's offline mode, an interrupted sync, switching accounts, sample data, upload consent, password reset and an expired session (`e2e/`). Needs `npm run supabase:env` first. |

All test users and records are synthetic and are deleted afterwards. The local mailbox catches every email the local Auth service sends; that proves the flows and links work, **not** that a hosted project's email provider delivers mail.

**Connect a hosted project later:**

1. Create a Supabase project (the Free plan is enough for personal use), then apply the migrations in `supabase/migrations/` with the Supabase CLI, as in [step 1 of Private beta](#private-beta-hosted). That's the only route: it keeps the project's migration history matching these files.
2. Run [`records_security.sql`](supabase/security-tests/records_security.sql) and [`plaid_security.sql`](supabase/security-tests/plaid_security.sql) on the project, each pasted whole into the dashboard's SQL editor. They check the access rules with made-up users inside a transaction that is rolled back, and the last result says "… security tests passed"; an error starting "FAIL:" means a check failed. The editor may warn about destructive statements: they only touch the scripts' own made-up rows. (`supabase db query --local` refuses files with several statements and `--linked` hasn't been tried, so don't rely on `db query` for these.) Don't run `local_supabase_shim.sql` there: it's only for the PGlite tests.
3. In Authentication → Sign In / Providers, keep **Email** on with **Confirm email** on, minimum password length 8, and anonymous sign-ins off. In Authentication → URL Configuration, set the Site URL to the address you open ClearSpend from (`http://localhost:5173` for everyday local use) and add any other addresses (for example your computer's LAN address) to the Redirect URLs.
4. Copy `.env.example` to `.env.local` and fill in the Project URL (`https://<project-ref>.supabase.co`) and the **publishable** key (`sb_publishable_…`, from Project Settings → API Keys). Never put a secret key (`sb_secret_…`, or the older service-role key) in any `VITE_` variable: those are built into the page.
5. Restart `npm run dev`.

**Email:** Supabase's built-in email service only delivers to members of your Supabase organization, about 2 emails per hour, and isn't meant for production. Until you add a custom SMTP provider (Authentication → Emails → SMTP settings), nobody outside your team can confirm a new account or receive a password reset.

**Security model:**

- Every row belongs to one user. The server sets the owner from the signed-in session and never lets it change, so a crafted request can't create or move rows into another account.
- Row level security limits reading, adding, changing and deleting to the owner's own rows. Signed-out visitors (the `anon` role) have no access at all, and anonymous Supabase sign-ins are refused.
- The client only ever holds the public publishable key.
- [`supabase/security-tests/records_security.sql`](supabase/security-tests/records_security.sql) checks all of this, and `npm test` runs it against the real migration on PGlite (Postgres compiled to WebAssembly), together with deliberately weakened copies of the migration to prove the checks catch them.
- The migrations grant every privilege the app needs explicitly. Projects created since May 2026 give the API roles no automatic access to new tables and functions, while the local stack still does, so the checks also run without automatic grants. Either way, a new function can be called by everyone until its migration revokes that: it's Postgres's built-in default, and the per-schema revoke in Supabase's guide can't remove it.

**First sign-in on a browser that already has records:** ClearSpend lists what it holds (transactions, accounts, budgets, bills, goals and so on) and asks before uploading anything. You can download a backup first. **Add them to my account** merges them: nothing in the account is replaced, records both sides have keep the account's version, and only the rest is uploaded. **Not now** signs you out and leaves the browser's records untouched. Sample records are never uploaded. Records from a different account are never merged: if a browser still holds another account's unsynced changes, ClearSpend warns and only removes them if you say so.

**Syncing and conflicts:**

- Changes save on the device first and sync about a second and a half later, when the window regains focus, when the connection comes back, and every minute. Offline changes wait on the device and are sent when you reconnect; a failed or repeated send is safe to retry.
- **When two devices change the same record, the newer edit wins**, judged by when each change was made on its device, not by when it reached the server. An older offline edit that arrives late never overwrites a newer one, and an edit made before a deletion never brings the record back (an edit made after it does). Whole records win or lose: changes to different fields of the same record aren't combined.
- Device clocks decide "newer". A clock set noticeably wrong can make the wrong edit win; edit times are capped at server time, so a clock running fast can't win indefinitely. An edit refused as older is sent back: that device receives the account's version on its next sync, so it never keeps showing something the account doesn't hold.
- **Bank transactions and accounts are different:** the bank and you control different fields of them, so a bank refresh never competes with your edits on time and no clock is involved. See [who controls what](#who-controls-what-on-a-bank-transaction).
- Two devices offline can each create a record that must be unique (a budget for the same month and category, a payment for the same bill due date, the same challenge period). Every device keeps the one with the lower id and removes the other.
- Deleted records stay on the server as tombstones (an id with no data) so every device learns about the deletion.

**Other behaviour:**

- Sign-in is required. After the first sign-in, the app opens offline; the first sign-in on each device needs a connection.
- **Sign out** (Settings → Account and sync) removes the records from that browser only, after warning if changes haven't synced yet. If a session expires, **Sign in again** keeps the unsynced changes and resumes.
- **Delete everything** and **Restore backup → Replace** apply to the account, so they reach every signed-in device.

**What has and hasn't been verified:**

| Layer | Fake / simulated | PGlite (real Postgres, Supabase shim) | Local Supabase stack | Hosted Supabase |
|---|---|---|---|---|
| Access rules (RLS, grants, ownership) | — | `npm test` | `test:db:local`, `test:integration:local` | `test:hosted`; the SQL checks in `supabase/security-tests` not yet |
| Sync engine scenarios | `npm test` | `npm test` | `test:integration:local` | `test:hosted` |
| Sign-in, email links, sessions | `npm test` (fake account service) | — | `test:integration:local`, `test:e2e:local` | `test:hosted` (sign-in and sessions); email links not yet |
| Whole app across browser profiles | — | — | `test:e2e:local` | `test:hosted:e2e` |
| Sign in with Google | `npm test` (button and flow) | — | redirect to Google checked with a placeholder client; a real Google login needs your OAuth client | not yet |
| Bank connections (Plaid) | `npm test` (conversion rules, Settings panel with a fake bank) | `npm test` (token storage rules, server-only database functions) | `test:db:local` (Vault, function privileges), `test:integration:local` (the function against Plaid's real Sandbox) and `test:e2e:local` (the whole journey in Chrome); the Sandbox tests run once Sandbox keys are set | `test:hosted` (the function with a Sandbox bank); Plaid's window opens on the live site (checked by hand), connecting a bank through it not yet |
| Installable app, offline start | — | — | `test:e2e:local` (`pwa` project: production build) | `test:hosted:e2e`; opening offline checked by hand; a real phone not yet |
| The site's security rules (content security policy) | `npm test` (what they allow) | — | checked by hand: `test:hosted:e2e` against a production build with these headers and the local stack; injected scripts were refused | not yet |
| The API key variables hosted projects provide | `npm test` (choosing and parsing the keys) | — | checked by hand: the function in a throwaway container with only those variables. The stack itself provides only the older ones | `test:hosted` (signed-in calls work with the keys the project provides) |
| Database dump and restore | — | checked by hand: records restored from a local dump with an identical fingerprint | dump commands checked by hand with `--local` | not yet |

The hosted column was last checked on 2026-12-29. Real email delivery, Supabase's own sign-in limits, real banks and real phones haven't been tested.

**Troubleshooting Docker Desktop on Windows:** if it quits at start-up with "remove `…\Docker\run\dockerInference`: The file cannot be accessed by the system" (or the same error for `docker-secrets-engine\engine.sock`), a socket file left by an earlier run can't be removed by Windows. Quit Docker Desktop and delete that file from WSL, for example `wsl --exec rm -f /mnt/c/Users/<you>/AppData/Local/Docker/run/dockerInference`, then start Docker Desktop again.

**If `npm run supabase:start` stops with `postgrest:… not found`:** `supabase link` saves the hosted project's version numbers in `supabase/.temp`, and the local services then ask for the same ones, which aren't all published. Rename `supabase/.temp/rest-version` and start again. Local data isn't affected.

## Sign in with Google

Optional, on top of email and password. The "Continue with Google" button only appears when the server has Google turned on. If someone signs in with Google using the same address as an existing email account, Supabase links both to the same account.

1. In Google Cloud (Google Auth Platform → Clients), create an OAuth client of type **Web application**. Add the authorized redirect URI `http://127.0.0.1:54321/auth/v1/callback` for the local stack, or `https://<your-project-ref>.supabase.co/auth/v1/callback` for a hosted project.
2. **Local stack:** copy [`supabase/.env.example`](supabase/.env.example) to `supabase/.env` (git-ignored), fill in the client ID and secret, set `enabled = true` under `[auth.external.google]` in `supabase/config.toml`, then `npm run supabase:stop` and `npm run supabase:start`.
3. **Hosted project:** Authentication → Sign In / Providers → Google: paste the client ID and secret.

The App Store requires an equivalent privacy-focused option (such as Sign in with Apple) when an app offers Google sign-in; that only matters for a native App Store app, not the installable web app.

## Bank connections (Plaid)

Optional, and only with accounts turned on. ClearSpend uses [Plaid](https://plaid.com) to bring bank transactions in automatically; CSV import keeps working either way.

**How it works:** you pick your bank and sign in to it in Plaid's own window, so ClearSpend never sees your bank password. Plaid gives the server an access token for that bank, which the `plaid` Edge Function ([`supabase/functions/plaid`](supabase/functions/plaid/index.ts)) stores **encrypted in Supabase Vault**, referenced from a `private` schema that the REST API doesn't expose and the app's users have no access to ([migration](supabase/migrations/20261016120000_plaid_items.sql), [checks](supabase/security-tests/plaid_security.sql)). The function writes the bank's transactions into your own synced records, so they reach every device through the normal sync. Connections refresh when ClearSpend opens (at most every 6 hours) and when you choose **Refresh**; **Disconnect** revokes the token at Plaid and deletes it.

**Server privileges:** the function takes the user from the caller's validated session (`auth.getUser`; signed-out and anonymous callers are refused), never from the request. It has no database connection of its own: it uses the secret key Supabase gives every Edge Function (the `default` key in `SUPABASE_SECRET_KEYS` on a hosted project; the local stack only provides the older `SUPABASE_SERVICE_ROLE_KEY`, see [`apiKeys.ts`](supabase/functions/_shared/apiKeys.ts)) only to call eight database functions ([migration](supabase/migrations/20261017120000_plaid_server_functions.sql), [rate limits](supabase/migrations/20261018130000_sync_hardening.sql)), each doing one job for that one user and connection. Only `service_role`, the role that key acts as, may call them (not signed-in users or visitors); they run as `SECURITY DEFINER` with an empty `search_path`, and even `service_role` can't read the `private` tables or Vault directly, nor `public.records` on a project created today. A refresh only writes bank records (ids starting `plaid-`) and skips any record that changed after it read it, so it can't overwrite an edit that synced meanwhile; the skipped change is read again next time. The Plaid secret and access tokens never reach the browser: the browser tests check every response and everything the app stores.

**Rate limits:** per person, at most 40 refreshes a minute, 20 Plaid windows an hour, 10 new connections a day and 20 disconnections an hour ([`index.ts`](supabase/functions/plaid/index.ts), counted in a table only the server can reach). Past that the function answers 429 and the app says how long to wait. Generous for a person, but a stuck script or a stolen session can't run up Plaid usage or new-connection fees.

**Which sites may call it from a browser (CORS):** only the addresses in the `ALLOWED_ORIGINS` function secret (comma-separated, exact, for example `https://clearspend.example.com`; `*` is ignored). Unset, only local development pages (`http://localhost`, `127.0.0.1` or `[::1]`, any port) may, and with production Plaid keys no site at all. A browser request from any other site is refused before the function does anything. This isn't authentication: every request still needs a valid session, and requests from outside a browser carry no origin ([`cors.ts`](supabase/functions/_shared/cors.ts), [tests](src/sync/plaidCors.test.ts)). The local stack's API gateway adds its own `Access-Control-Allow-Origin: *` to every function response, so locally only the refusals can be checked; check the headers again on a hosted project (see below).

**Conversion rules** ([`plaidMapping.ts`](supabase/functions/_shared/plaidMapping.ts)):

- Money out becomes an expense in the closest default category; paycheques and interest become income; money back from a merchant becomes a refund.
- Transfers between your own accounts, credit-card payments, the payment side arriving on a loan account, and loan disbursements are kept but **excluded** from reports, because they can't be paired reliably.
- Pending transactions wait until they post.
- The bank owns the amount and date. Until you edit a transaction it follows the bank's latest view, including a changed category: Plaid sometimes re-categorizes a transaction seconds after first sending it (seen in the Sandbox: a card purchase first sent as a transfer, then as groceries). Once you edit it, your category, description, notes and "excluded" are kept when the bank updates it. A transaction you deleted stays deleted.
- Each bank account becomes a ClearSpend account whose tracked balance matches the bank's reported balance at each refresh, until you edit that account yourself.

### Who controls what on a bank transaction

| | The bank | You, once you've edited it |
|---|---|---|
| Bank transaction | Amount and date. Whether it exists: one the bank removes stays removed. Until you edit it, everything else too (Plaid sometimes re-categorizes a transaction after sending it). | Type, category, description, notes, "excluded", the account it's in, links to bills and goals. Deleting it. |
| Bank account | The opening balance that keeps its tracked balance equal to the bank's, until you edit the account. | Everything, once you've edited it. |

What that means when your edits and the bank's updates cross ([migration](supabase/migrations/20261018120000_bank_edit_merge.sql), [tests](src/sync/bankSyncScenarios.ts)):

- **An edit that hasn't synced yet is never lost to a bank refresh**, whether you made it offline or the refresh arrived first. You end up with your changes and the bank's latest amount and date. A bank refresh isn't counted as an edit, so device clocks don't matter here.
- **A device that missed a refresh can't send the bank's old amount or date back**: the server remembers every value the bank has sent and keeps its current one. A value the bank never sent is your own change and is kept.
- **Your own amount or date** stays until the bank next sends an update for that transaction. Setting it back to a value the bank sent earlier counts as an old value: the bank's current one stays.
- **Deleting a bank transaction** wins over a bank update made at the same time, and later refreshes never bring it back. **A transaction the bank removes** stays removed, even if you edited it offline.
- **Pending transactions** aren't imported. When one posts, Plaid gives it a new id, and it's imported once, however often the refresh is repeated.
- **A failed or interrupted sync or refresh is retried safely**: a refresh that collides with an edit skips that transaction and applies it next time, on top of your edit.
- **Two devices editing the same bank transaction:** the newer edit wins, as for every record; the bank's amount and date still apply.

**Try it with Plaid's test banks (free):**

1. Create a Plaid account at [dashboard.plaid.com](https://dashboard.plaid.com) and copy your **Sandbox** client ID and secret (Developers → Keys).
2. Copy [`supabase/functions/.env.example`](supabase/functions/.env.example) to `supabase/functions/.env` (git-ignored), fill them in, then `npm run supabase:stop` and `npm run supabase:start`. The `[edge_runtime.secrets]` section of `supabase/config.toml` passes these values to the function; without it the panel says "Not set up on this server yet". If it still says so after Docker Desktop restarted, the function's container may not have come back: `docker start supabase_edge_runtime_clearspend`.
3. In the local app (`npm run dev:local-supabase`), go to Settings → Bank connections → **Connect a bank**. Plaid's window may first ask for a phone number; in the Sandbox it shows a test number at the bottom of the window. Pick "First Platypus Bank" and sign in with `user_good` / `pass_good`. Plaid sends the last few weeks first and older history seconds later; the app waits briefly, and anything later arrives with **Refresh**.
4. With the keys set, the Sandbox tests run too (they're reported as skipped otherwise):
   - `npm run test:integration:local`: the function against Plaid's Sandbox. Linking, tokens kept only in Vault, balances and classification checked against Plaid's own data, repeated refreshes without duplicates, pending transactions posting (Sandbox user `user_transactions_dynamic`), edits kept, an expired bank sign-in, another user unable to touch the connection, and disconnecting.
   - `npx playwright test e2e/plaid-sandbox.spec.ts`: the whole journey in Chrome. The real Plaid window opens with a Sandbox link token and is closed without signing in. Two journeys then sign in, connect, review the transactions, balances and month summary, edit a transaction, refresh, and disconnect. In those journeys a stand-in for Plaid's script returns a public token for the test bank, created by the test through Plaid's Sandbox API, so the tests never sign in to Plaid's window. Signing in there with `user_good` / `pass_good` is the one step to try by hand.

**Real banks:** Plaid's free **Trial plan** (new US and Canadian Plaid teams created on or after April 15, 2026) allows **10 Production Items**. An Item is one bank login, not one person, and disconnecting one doesn't free its slot. Apply from the Plaid dashboard; once approved, use the production keys with `PLAID_ENV=production`. Many banks sign in through their own website (OAuth): set `PLAID_REDIRECT_URI` to your app's `https://…/settings` address and register it in the Plaid dashboard. For a hosted project, deploy the function with `npx supabase functions deploy plaid` and set the same values with `npx supabase secrets set`.

**Before deploying the function to a hosted project:**

1. Apply the five migrations and run both files in `supabase/security-tests/` on the project: [Private beta, step 1](#private-beta-hosted).
2. `npx supabase secrets set ALLOWED_ORIGINS=https://<your app's address>` along with the Plaid secrets. Hosted functions receive every project secret; `config.toml` only maps them for the local stack. Don't set `SUPABASE_*` secrets: Supabase provides the URL and API keys to the function itself.
3. `npx supabase functions deploy plaid`. Keep JWT verification on, the default: the app calls the function with the person's session, which is what it checks. The function then validates that session itself with `auth.getUser`.
4. Check the address: `curl -i -X OPTIONS https://<project-ref>.supabase.co/functions/v1/plaid -H "Origin: https://<your app's address>" -H "Access-Control-Request-Method: POST"` should answer with that origin in `Access-Control-Allow-Origin` (never `*`), and the same request with `Origin: https://example.com` should get 403.

**Not built yet:** Plaid webhooks (refreshes happen on open, every few hours and on demand), investment and loan details, and splitting a bank transaction.

## Install on your phone

ClearSpend is an installable web app (PWA): a production build has an app manifest, icons, and a service worker that keeps the app itself available offline. Your records were always offline-capable; they live in the browser's database.

1. **Host it at an https address** (see [Private beta](#private-beta-hosted) for the full steps). Any static host works, for example Cloudflare Pages or Netlify (both have free plans): build command `npm run build:hosted`, output folder `dist`. [`public/_redirects`](public/_redirects) makes every route serve the app. The phone can't use the local Supabase stack on your computer.
2. **iPhone:** open the address in Safari → Share → **Add to Home Screen**. **Android:** open it in Chrome → menu → **Install app**.
3. It opens full-screen like an app, starts without a connection once it has been opened online, and shows "A new version of ClearSpend is ready" after an update.

Each address keeps its own data: the installed app starts empty unless you sign in (with accounts) or restore a backup.

**App Store and TestFlight instead?** Possible later by wrapping the app with Capacitor, but it needs the Apple Developer Program ($99 US a year), a Mac or a paid cloud Mac build service (Xcode and the iPhone simulator don't run on Windows), Sign in with Apple alongside Google, account deletion inside the app, and Apple's review, which can reject apps that mostly wrap a website.

## Private beta (hosted)

The steps to put ClearSpend on the internet for you and a few friends, with Plaid Sandbox only. Each step says who does it; anything that needs an account, a password, a secret or money is yours, and nothing here connects a real bank or creates a paid service.

**1. Supabase project** (you create it and apply the migrations from your own terminal; Claude then checks the result):

1. Create the project: region Canada (Central) (`ca-central-1`), Free plan. Keep the database password in your password manager, never in the chat or in a file in this folder, and leave the Data API on: the app reads and writes through it.
2. Link this folder to it and preview the migrations. `link` asks for the database password (type it only in your terminal). `projects list` must mark the new project as the linked one before you go on:

   ```bash
   npx supabase login
   npx supabase link --project-ref <project-ref>
   npx supabase projects list
   npx supabase db push --dry-run
   ```

   The dry run changes nothing. It must list exactly the five files in `supabase/migrations/`. If it does, apply them and compare:

   ```bash
   npx supabase db push
   npx supabase migration list
   ```

   `migration list` must show all five versions under both Local and Remote.
3. Claude, through its Supabase connector and after confirming the project with you, checks the tables and the migration history, runs both [`supabase/security-tests`](supabase/security-tests/) files on the project (they roll back and change nothing) and runs Supabase's security advisors. Your local records are never uploaded.

**Keep to that one migration route.** `db push` records each file's version in the project's migration history (`supabase_migrations.schema_migrations`), and that history decides what runs next. The SQL editor records nothing, and the connector's `apply_migration` isn't guaranteed to record the files' versions, so either could make a later `db push` try to run the same migrations again. If the history and the files ever disagree, stop and compare them with `npx supabase migration list`; `migration repair` only edits the history, never the database.

**Never run these on the project:** `db reset --linked` (erases the hosted database), `db push --include-seed`, and `config push` (overwrites the hosted settings with `config.toml`, which describes the local stack). `db push`, `db pull` and `db dump` act on the linked project unless you pass `--local`.

**2. Authentication** (you, in the Supabase dashboard; Claude can't enter credentials):

| Setting | Where | Value |
|---|---|---|
| Site URL and redirect URLs | Authentication → URL Configuration | The site's address, `https://clearspend-app.pages.dev` (step 4), plus `http://localhost:5173` if you also use the local app with this project |
| Email sign-in | Authentication → Sign In / Providers → Email | On, **Confirm email** on, minimum password length 8, anonymous sign-ins off |
| Custom SMTP | Authentication → Emails → SMTP Settings | Needed before friends can confirm accounts or reset passwords (below) |
| ClearSpend's own emails | Authentication → Emails → Templates | **Confirm sign up** and **Reset password** (below). Supabase only allows changes once custom SMTP is on |
| Google | Authentication → Sign In / Providers → Google | The client ID and secret of a Google OAuth client (below) |

- **Why custom SMTP:** Supabase's built-in email only reaches members of your Supabase organization, about 2 emails an hour, and signs itself "Supabase Auth". Friends would never receive their confirmation or password-reset links. Replace it in one of two ways:
  - **A separate Gmail account** (free, no domain needed, fine for a few friends): turn on 2-Step Verification in it and create an [app password](https://myaccount.google.com/apppasswords). In Supabase, use its address as the sender email and the username, `ClearSpend` as the sender name, host `smtp.gmail.com`, port `465`, and the app password. Supabase warns that Gmail is meant for personal mail; Google allows about 500 emails a day. Don't use your own account: friends see the address, and the app password gives access to it.
  - **A domain you own**, with a transactional email provider (for example Resend, Postmark or Amazon SES; Resend's free plan sends 3,000 a month): delivers more reliably. Verify the domain with the DNS records the provider gives you (SPF and DKIM), enter its SMTP host, port, user and password in Supabase, and turn off link tracking at the provider, which breaks the links.

  Supabase then allows 30 emails an hour (Authentication → Rate Limits).
- **ClearSpend's own emails:** [`confirmation.html`](supabase/templates/confirmation.html) goes into **Confirm sign up** and [`recovery.html`](supabase/templates/recovery.html) into **Reset password**, with the subjects from [`supabase/config.toml`](supabase/config.toml). Their links open the site itself with a one-time code, instead of going through the project's supabase.co address. Publish a site that understands them first (step 4, any release from 2026-12-29 on). Supabase's default emails keep working too.
- **Google:** in Google Cloud (Google Auth Platform → Clients) create a **Web application** client with the authorized redirect URI `https://<project-ref>.supabase.co/auth/v1/callback`. While the consent screen is in *Testing*, only the Google accounts you list as test users (up to 100) can sign in, which suits a private beta.

**3. Plaid Sandbox on the hosted project:**

1. You: `npx supabase login` (opens your browser), then `npx supabase secrets set --project-ref <project-ref> --env-file supabase/functions/.env` (the Sandbox keys stay out of the chat and out of the site), and `npx supabase secrets set --project-ref <project-ref> ALLOWED_ORIGINS=https://<the site's address>`.
2. You: `npx supabase functions deploy plaid --project-ref <project-ref> --use-api` (builds without Docker; JWT verification stays on, from `supabase/config.toml`). Run it again after any change in `supabase/functions/`. Claude then checks that the function answers only the site's address and refuses requests without a valid session; `npm run test:hosted` (step 5) checks it signed in.

**4. The site on Cloudflare Pages** (you sign in; Claude builds):

1. Put the hosted values in `.env.hosted.local` (git-ignored): `VITE_SUPABASE_URL=https://<project-ref>.supabase.co` and the **publishable** key. `npm run build:hosted` refuses to build without them, with a local or private-network address, or with a secret key, and writes `dist/_headers`: security headers, including a content security policy that blocks every script, connection and frame the app doesn't need. A new outside service has to be added to it in [`hostedBuild.ts`](src/config/hostedBuild.ts).
2. You: `npx wrangler login`, then, the first time only, `npx wrangler pages project create clearspend-app --production-branch main`. For every release: `npm run build:hosted`, then `npx wrangler pages deploy dist --project-name clearspend-app --branch main` (direct upload; no Git host needed). Browsers that already know the site keep the old version until the person accepts "A new version of ClearSpend is ready" or closes every ClearSpend tab. Keep `--branch main`: without it `wrangler` uses the current Git branch, and any branch other than `main` only gets a preview copy at a different address. The site is `https://clearspend-app.pages.dev` (`clearspend.pages.dev` belongs to someone else). Use that address for the Site URL, `ALLOWED_ORIGINS` and `HOSTED_APP_URL`, not the longer one `wrangler` prints, which belongs to a single deployment.
3. A hosted build without its settings shows "ClearSpend isn't set up correctly" instead of running local-only, so nobody can use it believing their records sync when they don't.

**5. Test before inviting anyone** (you run these: they sign in, which Claude doesn't do on hosted services):

1. Create two dedicated test accounts: Authentication → Users → Add user, "Auto Confirm User" on. Use made-up names and data only. The tests delete everything in these two accounts, and refuse to run if either holds anything that doesn't look like test data.
2. Fill `.env.hosted-tests.local` (git-ignored) with `HOSTED_SUPABASE_URL`, `HOSTED_SUPABASE_PUBLISHABLE_KEY`, `HOSTED_PROJECT_REF_CONFIRM` (the project ref again), `HOSTED_APP_URL`, and the two accounts' `HOSTED_USER_A_EMAIL` / `HOSTED_USER_A_PASSWORD` / `HOSTED_USER_B_EMAIL` / `HOSTED_USER_B_PASSWORD`.
3. `npm run test:hosted`: access rules (visitors, and each account against the other's transactions, budgets and accounts), sync between two devices (offline changes, lost replies, repeated sends, a refused edit coming back), sign-in, sign-out, account switching and sessions revoked elsewhere, and the Plaid Sandbox function (connection, import without duplicates, edits kept, isolation, disconnection, rate limits, CORS headers, no tokens in responses).
4. `npm run test:hosted:e2e`: the deployed site in Chrome with separate browser profiles: two profiles of one account syncing edits and deletions, switching accounts, offline changes, the site's security rules with Plaid's window open, and installability (manifest, icons, service worker, security headers). Start it only after step 3 has finished: both empty the same two accounts, so running them together makes tests fail for no reason. In PowerShell, `npm run test:hosted; npm run test:hosted:e2e` runs one after the other.
5. By hand, because they need a real inbox or a phone: sign up with a new address and confirm it from the email, reset a password from the email, sign in with Google, and install the app on an iPhone (Safari → Share → Add to Home Screen) and an Android phone (Chrome → Install app).

Steps 3 and 4 passed on the hosted project on 2026-12-29 (20 server tests, 4 browser tests). Step 5 is still to do, so treat email, Google sign-in and phones as unverified. Run steps 3 and 4 again after publishing a change to the site, the bank function or the database.

**Remaining limits for a beta:** the Free plan pauses a project after about a week of low activity (the app keeps working on each device; sync and bank refreshes resume once you restore the project in the dashboard) and makes **no automatic backups**, so take them yourself ([below](#backups-of-a-hosted-project)) and ask friends to keep an occasional one of their own. There's no account deletion inside the app yet: delete a user in the dashboard after disconnecting their banks.

### Backups of a hosted project

Supabase's automatic daily backups start with the Pro plan ($25 a month). On the Free plan nothing is backed up unless you do it, and Supabase's advice is to export with `supabase db dump` and keep the files elsewhere. There are two kinds of backup, and neither replaces the other:

| | App backup | Database dump |
|---|---|---|
| **How** | Each person: Settings → Data → Download backup | You, the project's owner: the commands below |
| **Holds** | That person's records as their browser holds them: transactions, categories, accounts, budgets, recurring items, goals and their entries, settings, lessons, challenges, import batches, check-ins | Everyone's records (`public.records`). Everyone's accounts (`auth`: emails, **password hashes, sessions and refresh tokens**). Bank connection rows and rate-limit counts (`private`). The tables, policies, functions, triggers and grants of `public` and `private` |
| **Leaves out** | Passwords and sessions; other people's records; bank connections; changes another device hasn't synced yet | **Bank access tokens** (Vault isn't dumped). The migration history. Edge Functions and their secrets. Auth settings (providers, SMTP, URLs, rate limits). API keys and JWT signing keys. The site |
| **Format** | JSON, not encrypted | SQL, not encrypted |

**Taking a dump** (from your own terminal, on the linked project; Docker must be running, and it may ask for the database password). Create a dated folder inside `backups/` first, because `-f` won't create one; `backups/` is git-ignored:

```bash
npx supabase db dump --linked -f backups/2026-11-01/schema.sql
npx supabase db dump --linked -f backups/2026-11-01/data.sql --data-only --use-copy -x storage.buckets_vectors -x storage.vector_indexes
```

**Treat a dump like a password file.** It holds every person's financial records in plain text, their password hashes and their session tokens, your friends' included. Keep it on encrypted storage, never commit or upload it, and delete old ones.

**Restoring a dump** onto a new, empty project (the steps follow Supabase's guide; so far only the records have been restored from a dump, into a throwaway local database, so try the whole thing on a temporary project before relying on it):

1. Create the project and apply the migrations as in step 1. They rebuild the tables, policies and functions and keep the migration history right, so don't also load `schema.sql`: it's a record of what the database looked like, for comparing.
2. Load the data, with the **Session pooler** connection string from the dashboard's **Connect** panel. The dump turns triggers off while it loads, so change and edit times stay as they were. `psql` comes with Postgres:

   ```bash
   psql --single-transaction --variable ON_ERROR_STOP=1 --command "SET session_replication_role = replica" --file backups/2026-11-01/data.sql --dbname "<session pooler connection string>"
   ```

3. Clear the connection rows, because their tokens didn't come back: `delete from private.plaid_items;` in the SQL editor. **Everyone has to reconnect their banks.** Plaid treats that as a new connection, so transactions may arrive again under new ids.
4. Set up the rest again (steps 2 to 4 above: Auth settings, function secrets, the function, and the site built against the new project). Everyone signs in again: passwords carry over, sessions don't, because a new project has its own signing keys.

## Project layout

```
src/domain/     Pure financial logic: money, dates, summaries, budgets, recurring bills,
                goals, insights, weekly check-in, challenges, CSV import/export, backup. No UI.
src/data/       Persistence (Dexie/IndexedDB) and the data-access functions screens call.
src/sync/       Optional sync: change tracking, push/pull engine, Supabase adapter, status.
src/auth/       Optional accounts: sign-in screens, session, linking a device to an account.
supabase/       Local stack configuration (config.toml), database migrations, their security tests
                (security-tests/), and the `plaid` Edge Function (functions/).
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
- **Bank connections are optional and new.** They need accounts and Plaid keys on the server; so far they've been exercised end to end against Plaid's Sandbox (made-up banks) on the local stack, not with real banks or a hosted project (see [Bank connections](#bank-connections-plaid)). Without them, transactions come from manual entry or CSV files you download yourself.
- **Sync is optional and new.** Without a Supabase project, data stays in one browser on one device. With one, the newer edit wins per record (no field-level merging, except that the bank's fields of bank transactions are kept apart from yours), and sync isn't instant: changes reach other devices within about a minute.
- **Not a production service.** ClearSpend hasn't had a security audit, isn't hosted at a public address yet, and has no account deletion inside the app (delete a user in the Supabase dashboard; their records and bank connections go with them, though a Plaid Item should be disconnected first so Plaid revokes it).
- **Testing is incomplete in real browsers.** The main suite runs in jsdom; the Playwright suite (`npm run test:e2e:local`) runs the app in desktop Chrome against the local Supabase stack. Scripted checks in desktop Chrome have covered first run, navigation, adding and removing sample data, persistence after a reload, backup and restore, CSV export and re-import, and Home/Budgets totals against the stored records, at 1440px and a 390px phone viewport, in light and dark themes. **Not yet tested:** Safari, Firefox, real phones and tablets, screen readers, and automated accessibility scanning (such as axe). Accessibility so far rests on semantic roles and labels exercised by the tests, visible keyboard focus, colour contrast calculated for the theme colours, and reduced-motion support.
- Card-payment and transfer detection in CSV imports uses description patterns (e.g. “PAYMENT – THANK YOU”), so unusual bank wording may need manual unticking.
- Refunds can't be split across several categories.

## Features that would need external services

- **Bank connections:** optional, through Plaid and a Supabase Edge Function (see [Bank connections](#bank-connections-plaid)).
- **AI-powered insights:** not used. Insights come from documented rules (`src/domain/insights`). An AI provider could implement the same `InsightProvider` interface, provided it is clearly labelled as AI.
- **Cloud sync:** optional, through Supabase (see [Accounts and sync](#accounts-and-sync)).

## Disclaimer

ClearSpend provides general financial information and education. It is not personalized legal, tax, investment or professional financial advice.
