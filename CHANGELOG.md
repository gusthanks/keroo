# Changelog

All notable changes to Keroo are documented in this file.

The format is based on [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Code and repository cleanup
- Removed the engines, components and texts the redesign left without use (envelope budgeting, insights, speech bubble and others).
- Each screen's dialogs moved to `src/components/<area>`, and every write that touches several records to `src/db`.
- Docs rewritten for the app as it is today; the finished roadmap was removed.
- Fixed: paying a bill now writes the same records from Home and from the bills screen.
- Fixed: the settle-up note follows the language in use instead of always being in Portuguese.
- Fixed: on the iPhone, the clock area no longer turns into a grey smear over the header. Icons added to the Home Screen from now on start below the clock, on the header's colour.
- Fixed: a window opened over a screen (such as "New transaction") no longer leaves an uncovered strip at the top.
- Fixed: "New transaction" in Accounts saves even before any account exists.

### Redesign for daily use on the phone
- Home rebuilt around the month: what is left, what is coming due, spending by category, committed installments.
- Keypad sheet to add an expense; a payment method is created on first use. Monthly spending limit.
- Phone tab bar: Home, Expenses, add, Due, More.
- Editing and removal for installment purchases, paid bills, splits, accounts, cards, goals, contacts and bills.
- Fixed iPhone safe areas, the mascot covering the tab bar, and a save that did nothing without an account.

### Added

- **Edit and delete transactions.** In Accounts & Ledger, the description of a plain income or expense row opens an edit form. Saving moves the difference on the account balance (and between accounts, when the account changes). Delete asks for a second tap and gives the amount back to the account. Rows that belong to an installment plan, a bill payment, a split or a piggy bank are not editable, because the other half of the record would be left out of step.
- **Transfers between your own accounts.** A new entry can be a transfer: one "out" row on the source and one "in" row on the destination, linked to each other, counted as neither income nor expense. Transferring from a bank account to a card is how a card statement gets paid. Deleting either row removes both and restores both balances. `Transaction` gains the optional `transferDirection` field (`'in' | 'out'`); it is not indexed, so the database version does not change.
- **Statement import from a file.** The import dialog has a "Choose file" button for `.csv` and `.ofx` files, next to the paste box. Files in Windows-1252 (common in Brazilian bank exports) keep their accents (`decodeStatementBytes`).
- **Remove a bill.** Every bill on the radar has a two-tap remove button. Payments already recorded stay in the ledger.
- **Backup reminder.** Keroo records when this browser last exported a backup (`localStorage`, key `keroo_last_backup_at`). Settings shows the date, and the Dashboard shows a reminder when there are transactions and no export in the last 7 days.
- `src/db/ledger.ts` holds the atomic ledger corrections (`updateTransaction`, `deleteTransaction`, `createTransfer`).
- **Optional sync between devices (Vercel deployments only).** Settings has a "Sync between devices" card. The first device makes a 25-character sync key and uploads an encrypted snapshot of the database to the deployment's `/api/sync` endpoint (`api/sync.js`, a Vercel Function on a private Vercel Blob store connected to the project). Another device types the key and receives the data. The key never leaves the browser: the server stores one opaque AES-GCM file and only sees a token derived from the key.
  - Changes go up about 3 seconds after the last edit and when Keroo leaves the screen. A device looks for a newer copy when Keroo opens, comes back to the front, goes back online, and every 10 minutes while it stays open.
  - Sync replaces whole snapshots; it does not merge rows. When both devices changed since they last agreed, nothing is overwritten: a dialog shows both sides and asks which one stays. Whatever a sync replaces is kept in a one-slot safety copy that Settings can put back.
  - One deployment serves one sync key (the first key that uploads owns it). Reset, loading demo data and the "forgot password" erase turn sync off on that device first, so emptied data never replaces the server copy.
  - Without the endpoint (GitHub Pages, `npm run app`, any static host) or without a store, the card says so and Keroo stays local-only. Nothing is sent anywhere unless sync is turned on.
  - A header chip shows the sync state while sync is on.
  - An upload whose answer never arrives (the phone freezes the page, the connection drops) is recognised on the next cycle through snapshot ids, so a device never reports a conflict with its own upload.
  - Requests with any other key are refused from memory, without a storage call, so a stranger cannot use up the storage allowance through the public address once a key owns the deployment.

### Fixed

- **Offline right after the first visit.** The service worker only precached the page shell, so the JS and CSS were cached on a later online visit and Keroo opened blank if the device was offline before that. The build now writes its hashed JS and CSS file names into `dist/sw.js` (`kerooServiceWorkerPrecache` in `vite.config.ts`) and they are precached on install. The cache name carries a build suffix, so each build replaces the previous cache.
- Paying a bill from the bills screen wrote a ledger note in Portuguese regardless of the language. It now uses the same dictionary text as the Dashboard.
- The Dashboard's latest transactions showed both rows of a transfer as money out. The row on the receiving account now shows as money in.

### Security

- `npm audit fix` moves Vite to 8.4.6 (GHSA-p4f5-76q4-ffq7, a network-exposed dev server could run code), `parse5` to 8.1.1 (GHSA-wp8c-jm64-5g84) and `postcss-selector-parser` to 7.2.1 (GHSA-67xj-gfww-g738). `npm audit` reports no known vulnerabilities.

## [0.2.0] - 2026-11-10

### Added

- **Hosting under a sub-path.** The production build now uses relative paths for its scripts, styles, icons, manifest, service worker and mascot art, so the same `dist/` works at a domain root and under a sub-path such as a GitHub Pages project site (`https://gusthanks.github.io/keroo/`). Set `KEROO_BASE` (for example `KEROO_BASE=/keroo/ npm run build`) when a host needs an absolute base path. The PWA manifest keeps its `id`, so an installed copy stays the same app.
- **Two more insights on the dashboard.** The dashboard now also warns when a category's spending this month is more than 35% above its average over the three previous months, and when friends owe you 50.00 or more in shared expenses. `buildCategorySurgeInputs()` turns ledger rows into the surge detector's input.
- **App lock.** Settings → App lock turns on a password that Keroo asks for when it opens and after 10 minutes without use. A lock button in the header locks it right away. Only a salted PBKDF2-SHA-256 hash (600,000 iterations) is stored, in this browser's `localStorage`, so backups never carry it. The lock hides the app; it does not encrypt the database. If the password is forgotten, the lock screen can erase all Keroo data so you can start again and restore a backup.
- **Desktop shortcut for Windows.** `npm run desktop:shortcut` puts a Keroo icon on the desktop. The icon runs `scripts/launch.mjs`, which builds the app the first time, starts a localhost-only server for `dist/` (`scripts/serve-dist.mjs`, port 4173, stops after 10 idle minutes), and opens Keroo in its own Microsoft Edge window. `npm run app` does the same from a terminal, and `npm run app:update` pulls, installs and rebuilds.

### Changed

- **Illustrated mascot.** Keroo is now a painted raster illustration with a four-second breathing/blinking loop (animated WebP), replacing the flat SVG drawing. The ten pose keys still work and map to six presentations (idle, attentive, celebration, rest, playful, saving). Reduced motion, hidden tabs and failed loads show a static PNG. Favicons, PWA and Apple icons and a Windows `.ico` with native 16-256 px frames come from a high-resolution portrait of the same character. The masters and the optional export script (`npm run mascot:assets`, needs Python and Pillow) are in `assets/mascot/` and `scripts/build-mascot.py`.
- **Spending insights are translated through the dictionaries.** Insight text moved out of `kerooInsights.ts` into `insights.*` keys in `en-US.json` and `pt-BR.json`, with clearer wording in both languages. Detectors return keys, plain values and amounts in integer cents; `formatInsightParams()` formats the money for the reader's language and currency. When there is takeout but no grocery spending, the message now says so instead of showing a 100% ratio.
- The service worker answers page loads network-first and falls back to its cached copy offline. A rebuilt app now shows up the next time Keroo opens, instead of one open later.
- CI uses `actions/checkout@v7` and `actions/setup-node@v7`. The workflow inputs did not change.
- The test DOM is `jsdom` 30 (was 26). jsdom 30 needs Node `^22.22.2 || ^24.15.0 || >=26.0.0`, so `package.json` `engines` now uses the same range. Because `.npmrc` sets `engine-strict=true`, `npm install` stops on older Node 22 and 24 releases.
- Typechecking uses TypeScript 7 (was 5.9), the native compiler. `tsconfig.json` drops `baseUrl`, which TypeScript 7 removed, and the `@/*` path alias is now relative (`./src/*`). The strict settings did not change and the code needed no fixes.
- The build and test toolchain moves together to Vite 8 (Rolldown and Oxc replace Rollup and esbuild; Lightning CSS minifies the CSS), `@vitejs/plugin-react` 6, Vitest 5 and `@vitest/coverage-v8` 5. Production builds are about 2.5x faster.
- `vite.config.ts` sets `build.target` to the documented browser floor (Chrome and Edge 111, Firefox 113, Safari 15.4). Without it, Vite 8's default target would have dropped Safari 15.4 to 16.3, including iPhones on those iOS versions.
- `vite.config.ts` uses `import.meta.dirname` instead of `__dirname`, and its type reference is `vitest/config`.
- The test setup loads `@testing-library/jest-dom/vitest` and declares the DOM matchers on `vitest.Matchers`, which is where Vitest 5 reads custom matcher types. The two tests that read files from disk reference the Node types themselves, because Vitest no longer pulls in `@types/node`.
- Keroo runs on React 19 (was 18). `react`, `react-dom`, `@types/react` and `@types/react-dom` move to 19.3 together, because `react-dom` 19 needs the same `react` version. The code needed no changes: it already mounts with `createRoot`, takes `act` from `@testing-library/react`, and uses no `defaultProps`, `propTypes`, string refs, legacy context or `useRef()` without an argument. `@testing-library/react`, `dexie-react-hooks` and `lucide-react` already accept React 19, so they stay on their current versions.
- The production JavaScript bundle grows by about 79 kB (23 kB gzip), from the larger `react-dom` 19 runtime.

### Security

- Vitest 5 clears the two critical `tinypool` advisories (GHSA-5gmw-xhrv-c9v3, GHSA-85c8-ppgw-ccpr), because Vitest no longer depends on `tinypool`, and the `vitest` / `@vitest/mocker` path traversal advisory (GHSA-82fw-gwwq-j7x9).
- An npm `overrides` entry moves Tailwind CSS 3's `postcss-selector-parser` from 6.1.4 to 7.1.6, which fixes GHSA-rj75-hqrm-r3gf. The generated CSS is byte-identical. Remove the override when the project moves to Tailwind CSS 4.
- Still open: GHSA-vfj7-8cjw-p6xm in `braces`, which Tailwind CSS 3 reaches through `chokidar`, `fast-glob` and `micromatch`. No patched `braces` release exists. It only runs at build time on the project's own glob patterns. Only Tailwind CSS 4 removes it, and Tailwind CSS 4 needs Safari 16.4 and Firefox 128, above the browsers Keroo supports today.

### Removed

- The unused `tailwind-merge` dependency. No source file imported it, and the production bundle is byte-identical without it.

## [0.1.0] - 2026-10-18

First public release. The interface is English-first: Keroo starts in `en-US`, switches to `pt-BR` automatically when the browser language is Portuguese, and keeps the two dictionaries at 100% key parity.

### Added

- **Local-first by design.** All data lives in the browser's IndexedDB (Dexie, 14 tables). There is no server, no account and no network calls from the app.
- **Onboarding in about a minute.** A four-step wizard covers language, base currency (USD, EUR or BRL), the mascot's nickname, and a choice between a clean slate and 1-click demo data.
- **Dashboard** with the live Keroo widget, KPI cards, the month's income and expenses, an upcoming-bills radar and spending insights.
- **Accounts and transaction ledger** for checking, savings, credit card, cash and investment accounts, with a form for new transactions.
- **Envelope budgeting engine** with a To-Be-Budgeted pool and two rollover modes (`rollover_negative` and `reset_zero`). The dashboard shows the month's target and how many envelopes are overspent. There is no screen for assigning envelope amounts yet.
- **Credit card installments, 1x to 24x**, with the remainder cent allocated to the first installment so the parts always add up to the exact total. Includes statement-month mapping from closing and due days, optional Tabela Price compound interest, and a projection timeline over 6 to 24 months.
- **Subscriptions and recurring bills radar.** Seven cadences from weekly to annual, due-day anchoring that survives short months and leap years, a five-state status (`PAID_OK`, `UPCOMING_SAFE`, `DUE_SOON`, `DUE_TODAY`, `OVERDUE`) and an annual cost summary.
- **Bill check-in prompts** from the mascot with one-click Paid, Snooze and Edit amount. Marking a bill paid records the payment, debits the account and updates the month's envelope in a single atomic write.
- **Piggy banks (Cofrinhos)** savings goals with progress bars, monthly pacing, and deposits and withdrawals (a withdrawal cannot exceed the saved balance).
- **Split and IOU ledger.** Contacts, 50/50 expense splits with the odd cent absorbed by the payer, zero-sum bilateral netting and settlement logging.
- **Statement import** from CSV (delimiter and date format detected automatically) and OFX 1.0/2.0, with per-account duplicate detection and translated warnings for rows that could not be parsed.
- **Auto-categorization and payee-normalization rules engine**, applied as you type a payee in the transaction forms. There is no rule editor in the UI yet, so rules only take effect if they already exist, for example from a restored backup.
- **Keroo, a Jin Chan lucky frog mascot.** A pure, deterministic mood engine (`THRIVING`, `CALM`, `ALERT`, `SWEATING`, `SLEEPY`) that evaluates in under 2 ms with no AI and no network, ten illustrated poses, golden-coin interactions, and rule-based insights such as takeout versus groceries, category surges, installment relief and annual subscription cost. An optional roaming companion can wander the app.
- **Backup and restore** in Settings: export every table to a single JSON file, and restore it with an all-or-nothing replace that leaves your data untouched if anything is wrong with the file. Keroo also asks the browser for persistent storage after onboarding and shows how much storage it uses.
- **Command palette** with `Ctrl+K` / `Cmd+K` for quick navigation and actions.
- **Settings** for language, base currency, light/dark/system theme, the roaming companion, and demo data or clean-slate reset.
- **Installable PWA** with a web app manifest, an offline service worker and iOS safe-area support. Responsive layout with a sidebar on desktop and a bottom navigation bar on phones.
- **Languages and currencies.** `en-US` and `pt-BR` at full parity; the default currency follows the language (BRL for `pt-BR`, USD otherwise) and can be changed to USD, EUR or BRL at any time.
- **Quality gates.** An automated suite of 22 Vitest files, typechecking, and a GitHub Actions workflow that runs typecheck, tests and build on Node 22 and 24, plus weekly Dependabot updates.
- **Project files.** MIT license, contributing guide, code of conduct, security policy, issue forms and a pull request template.

### Known limitations

- Only `en-US` and `pt-BR` are available. Adding a language needs more than a dictionary; see [CONTRIBUTING.md](CONTRIBUTING.md#adding-a-language).
- The build assumes it is served from a domain root. Hosting under a sub-path, such as a GitHub Pages project site, is not supported yet.
- There is no live demo or screenshots yet.
- There is no cloud sync, by design. Use Backup and restore to move data between browsers and devices.

[Unreleased]: https://github.com/gusthanks/keroo/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/gusthanks/keroo/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/gusthanks/keroo/releases/tag/v0.1.0
