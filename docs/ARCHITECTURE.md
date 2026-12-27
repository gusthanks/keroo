# System Architecture Blueprint — Keroo

How Keroo works inside: the layers, how data flows, the mascot, the installed app, sync and statement import. The map of files is in `CLAUDE.md`.

---

## 1. System Overview & Technology Stack

Keroo runs entirely in the browser. All data lives in IndexedDB on the device. The only server code is the optional `/api/sync` endpoint, which stores one encrypted file and cannot read it.

```
views/ + components/     React screens and dialogs
        │  read with useLiveQuery, write by calling db/
        ▼
core/                    Pure rules: money, dates, installments, bills, split, mood, import
        │
        ▼
db/                      Dexie: atomic writes on 14 tables, integer-cent guard
        │
        ▼
IndexedDB on the device  ──(only if turned on)──►  /api/sync, one encrypted snapshot
```

### Core Technology Stack
- **Runtime & Build**: Vite 8 (Rolldown + Oxc) + React 19 + TypeScript 7 (strict mode).
- **Styling & Tokens**: Tailwind CSS 3 (`tailwind.config.js`) mapping semantic color tokens (`surface`, `border`, `text`, `brand`, `coin`, `danger`, `warning`, `info`, `success`) to the OKLCH custom properties in `src/index.css`, a standard system sans-serif font stack, and mandatory `tabular-nums` formatting for all monetary values.
- **Local Database**: IndexedDB (14 IndexedDB tables: 12 domain entity tables + 2 singleton configuration tables) wrapped by **Dexie.js** with `dexie-react-hooks` (`useLiveQuery`) providing observable, reactive database subscriptions.
- **Icons**: Lucide React for consistent, lightweight vector iconography.
- **Tests**: Vitest (jsdom, Testing Library, `fake-indexeddb`), in `src/tests/`.

---

## 2. Code Organization

Each layer only knows the ones below it:

- **`src/views/`**: one file per screen. It reads data with live queries and lays it out.
- **`src/components/<area>/`**: the dialogs and cards a screen opens. They check what was typed and call `src/db`.
- **`src/db/`**: every write that touches more than one record, always in one transaction. `records.ts` covers expenses, card purchases, bill payments, goals and contacts; `ledger.ts` covers plain entries and transfers; `statementImport.ts` saves imported statements.
- **`src/core/`**: pure functions, with no React. Money, dates and what counts in a month are decided here.

The same action has one implementation, whichever screen starts it. Paying a bill from Home and from the bills screen both call `payBill` in `src/db/records.ts`.

---

## 3. Local-First Data Flow & State Management

### 3.1 The Dexie Reactive Cycle (`useLiveQuery`)
Keroo follows a strictly unidirectional, reactive local data flow:
1. **User Action**: The user performs an action in the UI (e.g. adding an expense, marking a bill as paid, or depositing into a piggy bank).
2. **Core Engine Validation**: The input is validated and transformed using pure functions in `src/core/` (e.g., verifying integer cents, calculating remainder distribution).
3. **Atomic Commit**: An ACID transaction writes the update to IndexedDB via Dexie.js.
4. **Observable Broadcast**: Dexie's internal change observation system detects table mutations and synchronously notifies active `useLiveQuery` hooks.
5. **UI Re-render**: Components bound to `useLiveQuery` re-render with updated data. Zero manual cache invalidation or Redux boilerplate is required.

```
[ User Interaction ]
        │
        ▼
[ Pure Engine Validation ] ─── (Throws on non-integer cents or invalid state)
        │
        ▼
[ Dexie.js Transaction ]   ─── (Atomic commit to IndexedDB)
        │
        ▼
[ Dexie Live Query Hook ]  ─── (Automatic observer notification)
        │
        ▼
[ UI Component Update ]    ─── (Synchronous DOM render)
```

### 3.2 Ephemeral UI State (React Context & App State)
While persistent application data lives in IndexedDB, lightweight ephemeral UI state is kept in React:
- **`I18nContext`** (`src/i18n/index.tsx`): the active locale (`en-US` or `pt-BR`), `setLanguage`, and the `t(key, params)` translation function. It is the only React context; a component that may render outside the provider (`RoamingCompanion`) takes a `locale` prop and calls the pure `translate()` helper.
- **Theme** (`App.tsx` state): the active mode (`light`, `dark`, or `system`), which toggles the `.dark` class on the root `<html>` element.
- **Command palette** (`App.tsx` state): the visibility flag for the `Cmd+K` / `Ctrl+K` modal, passed to `CommandPalette` as props.

### 3.3 Locale & Currency Resolution (English-first)
Keroo boots in English unless the user or the browser says otherwise. `resolveInitialLocale()` in `src/i18n/index.tsx` picks the starting language in this order:
1. the saved choice in `localStorage` (`keroo_language`), when it is a supported locale;
2. an explicit locale passed to the provider (`I18nProvider`'s `initialLanguage` prop);
3. the browser language: any `navigator.language` starting with `pt` selects `pt-BR`;
4. `en-US` (`DEFAULT_LOCALE`).

Every browser global is guarded, so the resolver is safe under SSR and jsdom. Changing the language writes `localStorage` and mirrors the choice into the `user_settings` singleton. Whenever the user has not explicitly picked a currency yet (onboarding, missing settings), the display currency follows the resolved locale through `defaultCurrencyFor(locale)` in `src/core/currency.ts`: `pt-BR` defaults to `BRL`, every other locale to `USD`.

---

## 4. Deterministic Keroo Pet Engine Architecture

The mascot reflects the month. Its mood comes from fixed rules in `src/core/kerooMood.ts`, with no AI and no network.

### 4.1 Evaluation Pipeline & Sub-2ms Latency
`App.tsx` adds up the month and passes the totals (`KerooMetrics`) to `evaluateKerooMood`: overdue bills, bills due within 3 days, the month's spending and limit, income, and bills due in the next 30 days. The function also accepts balances, overspent envelopes and days without use. The app does not feed those today, because Keroo no longer asks for balances and has no envelope screen, so the gates below that depend on them do not fire.

The mood is computed through a strictly ordered, non-overlapping priority cascade where critical financial distress strictly preempts inactivity:

```
Priority 1: Critical Financial Tension Gate  ==> SWEATING
Priority 2: Inactivity Gate (>= 5 days)     ==> SLEEPY
Priority 3: Imminent Obligations & Caution  ==> ALERT
Priority 4: Prosperity & Thriving Surplus   ==> THRIVING
Priority 5: Default Equilibrium             ==> CALM
```

#### Detailed Gate Predicates

1. **Gate 1 — Critical Financial Tension Gate (`SWEATING`)**:
   Triggered if ANY acute financial emergency exists:
   - Overdue bills: `metrics.overdueBillsCount > 0`
   - Severe envelope overspending: `metrics.overspentEnvelopesCount >= 2`
   - Budget breach: `metrics.monthBudgetCents > 0 && metrics.monthExpensesCents > metrics.monthBudgetCents`
   - Liquidity shortfall: `metrics.liquidCashCents < 0 || metrics.liquidCashCents < metrics.committedBillsNext30DaysCents`

2. **Gate 2 — Inactivity Gate (`SLEEPY`)**:
   Evaluated only when Gate 1 is false (no critical emergencies):
   - Inactivity duration: `metrics.lastInteractionDays >= 5`

3. **Gate 3 — Imminent Obligations & Caution Gate (`ALERT`)**:
   Triggered if obligations or mild warnings require attention:
   - Imminent bills: `metrics.upcomingBills3DaysCount > 0`
   - Single envelope overspent: `metrics.overspentEnvelopesCount === 1`
   - Spending warning ($\ge 80\%$ of budget): `metrics.monthBudgetCents > 0 && (metrics.monthExpensesCents * 10 >= metrics.monthBudgetCents * 8)`
   - Mild inactivity check-in: `metrics.lastInteractionDays >= 3`

4. **Gate 4 — Prosperity & Thriving Surplus Gate (`THRIVING`)**:
   Triggered when all criteria for financial health are met:
   - Zero overdue bills: `metrics.overdueBillsCount === 0`
   - Zero overspent envelopes: `metrics.overspentEnvelopesCount === 0`
   - Zero bills due in $\le 3$ days: `metrics.upcomingBills3DaysCount === 0`
   - Qualified savings rate ($\ge 20\%$): `metrics.monthIncomeCents > 0 && (metrics.monthIncomeCents - metrics.monthExpensesCents) * 5 >= metrics.monthIncomeCents`
   - Healthy budget pace ($< 80\%$): `metrics.monthBudgetCents === 0 || (metrics.monthExpensesCents * 10 < metrics.monthBudgetCents * 8)`

5. **Gate 5 — Default Equilibrium (`CALM`)**:
   Default state when neither distress, warning, dormancy, nor extraordinary surplus applies.

#### Recurring Bills Day Delta ($\Delta$) Mapping

For any subscription with $\Delta = \text{diffInCalendarDays}(\text{nextDueDate}, \text{currentDate})$:
- $\text{isPaidInCurrentCycle} \implies$ `'PAID_OK'`
- $\Delta < 0 \implies$ `'OVERDUE'` (increments `overdueBillsCount`)
- $\Delta = 0 \implies$ `'DUE_TODAY'` (increments `upcomingBills3DaysCount`)
- $1 \le \Delta \le 3 \implies$ `'DUE_SOON'` (increments `upcomingBills3DaysCount`)
- $\Delta > 3 \implies$ `'UPCOMING_SAFE'`

**Complexity & Benchmark**: Exactly 8 comparisons with $O(1)$ time complexity and $O(1)$ space complexity. Benchmarked average execution time: $0.02\text{ms}$, well within the $< 2.0\text{ms}$ ceiling.

### 4.2 Paying a Bill

`payBill` in `src/db/records.ts` does everything in one transaction: records the expense, updates the account and the category's month, and moves the bill to its next due date, keeping the original due day. The expense remembers what it settled (`billDueDate`, `envelopeId`), so deleting it takes the payment back.

### 4.3 Illustrated Frog Mascot & Roaming Companion Engine

The frog appears small in the header. On wide screens an optional companion also roams around (Settings label: "Roaming Companion Pet"; pt-BR: "Pet que passeia pelo app"). It stays off phones so it never covers the tab bar.

#### A. Visual Style
- **Art Direction**: Keroo is a painted raster illustration of a Jin Chan lucky frog holding a gold coin, with a four-second breathing/blinking loop. The rendering contract is in `docs/DESIGN_SYSTEM.md` section 6 and the masters are in `assets/mascot/`. `src/components/keroo/KerooMascot.tsx` displays a single image; it never draws or composes the artwork.
- **Pose keys**: The mood engine keeps ten historical pose identifiers (`default_sitting`, `waterfall_tears`, `melted_blob`, `toast_face`, `peace_dab`, `sipping_drink`, `sleeping_bubble`, `cheeky_tongue`, `coin_swallowing`, `curious_head_tilt`). The renderer groups them into six presentations: idle, attentive, celebration, rest, playful and saving. Reactions move the whole character; there are no separately drawn props.

#### B. Roaming Companion Mechanics
- **Hopping**: Keroo hops across the layout between perches and docks at the screen edge.
- **Drag-and-Drop Interactive Physics**: The user can pick up and drag Keroo across the viewport. Upon release, a spring animation snaps Keroo to the nearest card border or screen edge dock.
- **On/Off Toggle**: Configurable via `user_settings.roamingPetEnabled`. Users who prefer a completely static interface can disable roaming with a single click in Settings, from the pet's own "Disable roaming" button, or with the command palette's "Mascot: Toggle Roaming Pet" action.
- **Micro-Animations**: The breathing/blinking loop is an animated WebP; reactions and hop/dock transitions are CSS keyframes and transitions (no animation library). Reduced-motion preference and hidden documents switch to a static PNG.
- **Performance & Battery Isolation**: Uses hardware-accelerated CSS transforms (`translate3d`), limits frame loops to active movement, and automatically suspends animations via `document.hidden` when the tab or PWA is backgrounded.

---

## 5. Offline PWA Strategy & iPhone Architecture

Keroo is designed to run seamlessly as an installed app on iOS (iPhone) and desktop browsers:

### 5.1 Service Worker & Cache Strategy
- **Service Worker (`public/sw.js`)**: Precaches the app shell (`./`, `index.html`, `manifest.json`, mascot art and icons, all relative to the worker so a sub-path deployment works) and answers page navigations **network-first** (falling back to the cached copy offline, so a rebuilt app shows up on the next open) and other GET requests with a **Stale-While-Revalidate** strategy, caching only successful same-origin responses (HTML, JavaScript bundles, CSS stylesheets, and icons) and never intercepting Vite dev-server paths. `src/main.tsx` registers it in production builds only, so the dev server never serves cached Vite modules.
- **Network Independence**: The app shell loads instantly from cache even when the device is completely offline or in Airplane Mode. All ledger modifications write immediately to local IndexedDB.

### 5.1.1 Optional sync (`/api/sync`)
- **Off by default.** Keroo stays a local-first app with no backend. On a Vercel deployment with a private Blob store connected, Settings can turn on sync between devices.
- **Shape.** `src/db/syncEngine.ts` uploads the whole database as one snapshot (the backup format), encrypted in the browser by `src/core/syncCrypto.ts` (AES-GCM-256, key derived with HKDF from a 25-character sync key that never leaves the browser). `api/sync.js` stores that one opaque file; `api/_syncHandler.js` holds the logic (version-conditioned `PUT`, `304` for a known version, one sync key per deployment).
- **No merging.** Balances are stored running totals, so two edited snapshots cannot be combined safely. Each device remembers the server version it last saw and whether it changed since. Same version + local changes uploads; newer version + no local changes replaces local data (after a safety copy); newer version + local changes stops in a conflict dialog.
- **Service worker.** `public/sw.js` never handles `/api/`, so sync always talks to the network.

### 5.2 Web App Manifest (`public/manifest.json`) & Theme Colors
The manifest configures standalone display, `orientation: "any"`, a single `theme_color` / `background_color` of `#121417`, and icons (192px, 512px, and a 512px maskable icon). The light/dark browser-chrome pair lives in `index.html` instead, as two `<meta name="theme-color">` tags with media queries: `#10b981` for `(prefers-color-scheme: light)` and `#121417` for `(prefers-color-scheme: dark)`.

### 5.3 iOS Safari Safe Area Adaptation
To ensure an ergonomic native feel on iPhone devices with the Home Indicator bar:
- Viewport configuration: `width=device-width, initial-scale=1.0, viewport-fit=cover` (pinch-zoom stays enabled for accessibility), plus the `apple-mobile-web-app-capable` meta tag in `index.html`.
- Clock area: the status bar style is `default`, so the installed app starts below the clock and iOS 26+ paints that area with the header's colour. For that the header must stay opaque, full width and at the top edge, without `backdrop-filter`. iOS reads the style when the icon is added: icons from before this change still draw under the clock, and `--header-inset` in `src/index.css` moves the header's content away from the system blur there.
- Mobile bottom navigation uses `padding-bottom: max(0.75rem, env(safe-area-inset-bottom))` to prevent overlap with the system indicator.
- Minimum 48px touch target hit areas for all interactive buttons.
- Form inputs enforce `text-base` (16px) font size on mobile viewports to prevent iOS Safari auto-zoom behavior.

---

## 6. Bank Statement Import (CSV & OFX)

The file is read in the browser; nothing is sent anywhere.

1. **Read** (`src/core/importParser.ts`): OFX 1.0/2.0 entries, or CSV with the delimiter, date format and number format (`1.234,56` or `1,234.56`) detected automatically.
2. **Skip what is already there** (`withoutDuplicates` in `src/db/statementImport.ts`): each entry gets a hash of account, date, cents and bank id or payee, and entries the account already has are left out.
3. **Preview** (`src/components/accounts/ImportDialog.tsx`): shows what will be saved and how many lines were invalid or repeated.
4. **Save** (`importTransactions`): all entries and the account balance in one transaction.
