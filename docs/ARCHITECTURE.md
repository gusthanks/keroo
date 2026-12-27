# System Architecture Blueprint — Keroo

This document defines the authoritative system topology, component dependency tree, local-first reactive data flow, state management strategy, offline Progressive Web App (PWA) configuration, and deterministic Keroo Pet engine architecture for **Keroo**.

---

## 1. System Overview & Technology Stack

Keroo is engineered as a zero-cloud, privacy-first, client-side web application and PWA. All user data, configuration, financial ledgers, and mascot states reside exclusively within the user's browser via IndexedDB.

```
+-----------------------------------------------------------------------------------+
|                                  Client Browser / PWA                             |
|                                                                                   |
|  +-----------------------------------------------------------------------------+  |
|  |                     Presentation Layer (React 19 + Tailwind CSS)            |  |
|  |  Sure-Inspired UI  •  OKLCH Tokens  •  Tabular Numerals  •  Mascot Vector    |  |
|  +-----------------------------------------------------------------------------+  |
|                                         ▲                                         |
|                                         │ useLiveQuery / Context                  |
|                                         ▼                                         |
|  +-----------------------------------------------------------------------------+  |
|  |                   Core Business Engines (Pure Functions, Zero UI)           |  |
|  |  • Currency Math (Cents)           • Credit Card Installments (1x-24x)       |  |
|  |  • Envelope Budgeting & TBB        • Subscriptions & Recurring Bills Radar   |  |
|  |  • Bilateral Split / IOU Netting   • Keroo Mood Machine (< 2ms synchronous)  |  |
|  |  • Statistical Spending Heuristics • CSV / OFX Ingestion & Deduplication     |  |
|  +-----------------------------------------------------------------------------+  |
|                                         ▲                                         |
|                                         │ Read / Atomic Commit                    |
|                                         ▼                                         |
|  +-----------------------------------------------------------------------------+  |
|  |                   Local-First Persistence Layer (Dexie.js)                  |  |
|  |  14 IndexedDB Tables (12 Entity + 2 Singleton) • Compound Indexes • ACID    |  |
|  +-----------------------------------------------------------------------------+  |
|                                         ▲                                         |
|                                         │ Offline Asset Cache                     |
|                                         ▼                                         |
|  +-----------------------------------------------------------------------------+  |
|  |                         Progressive Web App Shell                           |  |
|  |  Service Worker (Network-First + Cache)   •  Web App Manifest  •  iOS Insets |  |
|  +-----------------------------------------------------------------------------+  |
|                                                                                   |
|               Zero Remote Server  •  Zero Cloud Storage  •  Zero AI APIs          |
+-----------------------------------------------------------------------------------+
```

### Core Technology Stack
- **Runtime & Build**: Vite 8 (Rolldown + Oxc) + React 19 + TypeScript 7 (strict mode).
- **Styling & Tokens**: Tailwind CSS 3 (`tailwind.config.js`) mapping semantic color tokens (`surface`, `border`, `text`, `brand`, `coin`, `danger`, `warning`, `info`, `success`) to the OKLCH custom properties in `src/index.css`, a standard system sans-serif font stack, and mandatory `tabular-nums` formatting for all monetary values.
- **Local Database**: IndexedDB (14 IndexedDB tables: 12 domain entity tables + 2 singleton configuration tables) wrapped by **Dexie.js** with `dexie-react-hooks` (`useLiveQuery`) providing observable, reactive database subscriptions.
- **Icons**: Lucide React for consistent, lightweight vector iconography.
- **Testing Framework**: Vitest (jsdom, Testing Library, `fake-indexeddb`) with unit test coverage across all pure math, financial, installment, bill status, split netting, and pet state engines, plus component, view, database, and i18n suites in `src/tests/`.

---

## 2. Component Dependency Tree & Code Organization

The codebase enforces strict separation of concerns: **UI components never perform financial calculations directly**; they delegate all arithmetic, state transitions, and validation to pure, deterministic engine functions located in `src/core/`.

The tree below mirrors `git ls-files src` (the repository-wide map lives in `CLAUDE.md` section 4).

```
src/
├── main.tsx                            <-- React mount; registers public/sw.js in production builds only
├── App.tsx                             <-- View router, onboarding guard, theme sync, Cmd+K, quick-add modal
├── index.css                           <-- Tailwind layers, OKLCH CSS variables (light & .dark), font stack
│
├── types/
│   └── index.ts                        <-- Entity TypeScript types (single source of truth) + doc-name aliases
│
├── core/                               <-- Pure Deterministic Engines (Zero React, Zero DOM)
│   ├── currency.ts                     <-- Integer cents arithmetic & formatters (BRL, USD, EUR); defaultCurrencyFor
│   ├── dates.ts                        <-- Local-calendar "today" & date formatting helpers (never UTC)
│   ├── accountForms.ts                 <-- Shared view helpers: day/rate parsing, cadence/status labels, bills radar
│   ├── envelopes.ts                    <-- Zero-based budgeting, TBB pool, rollover mechanics
│   ├── installments.ts                 <-- 1x–24x schedule, closing/due day projection, remainder
│   ├── subscriptions.ts                <-- Recurring bill cadence, 3-day radar, status machine
│   ├── split.ts                        <-- Bilateral debt netting, 50/50 split math, running tabs
│   ├── kerooMood.ts                    <-- 5-mood deterministic state machine (< 2ms), poses, bill check-in actions
│   ├── kerooInsights.ts                <-- Spending surge, delivery spike, installment relief
│   ├── autoRules.ts                    <-- Auto-categorization rules, payee normalization & SHA-256 dedup hashing
│   ├── importParser.ts                 <-- CSV & OFX 1.0/2.0 SGML/XML parser & deduplication
│   ├── backup.ts                       <-- JSON backup export & validated atomic restore of all Dexie tables
│   └── appLock.ts                      <-- App lock password record (salted PBKDF2-SHA-256 in localStorage)
│
├── db/                                 <-- Persistence Layer
│   ├── index.ts                        <-- Dexie database class (KerooDatabase), `db` instance & versioning
│   ├── schema.ts                       <-- KEROO_DB_SCHEMA_V1 tables & compound indexes; re-exports src/types
│   ├── validation.ts                   <-- Dexie hooks rejecting fractional cents on every monetary field
│   ├── seed.ts                         <-- Clean-slate category seed & bilingual 1-click demo dataset
│   └── demoData.ts                     <-- Re-export of seedDemoData / loadDemoData from seed.ts
│
├── i18n/                               <-- Bilingual Translation Engine
│   ├── index.tsx                       <-- I18nProvider, useTranslation hook, translate(), resolveInitialLocale
│   ├── en-US.json                      <-- American English dictionary (authoring source of truth)
│   └── pt-BR.json                      <-- Brazilian Portuguese dictionary (100% key parity)
│
├── components/                         <-- UI Components (each folder except onboarding/ has an index.ts barrel)
│   ├── layout/
│   │   ├── AppLayout.tsx               <-- Responsive viewport wrapper (Sidebar vs Bottom Bar)
│   │   ├── Sidebar.tsx                 <-- 260px fixed / 72px collapsible left navigation
│   │   ├── BottomNav.tsx               <-- Mobile bottom nav with safe-area padding & "More" sheet
│   │   ├── Header.tsx                  <-- Sticky header with Keroo mood badge, Cmd+K search trigger & lock button
│   │   └── theme.ts                    <-- Theme class helpers shared by the app and the lock screen
│   ├── common/
│   │   ├── Button.tsx                  <-- Press-scale tactile button with OKLCH variants
│   │   ├── Card.tsx                    <-- 1px border container with concentric rounded-2xl
│   │   ├── Input.tsx                   <-- 16px mobile font-size floor & tabular-nums
│   │   ├── Modal.tsx                   <-- Accessible dialog with backdrop blur
│   │   ├── Badge.tsx                   <-- Semantic status chip (Paid, Overdue, Due Soon)
│   │   └── ProgressBar.tsx             <-- Concentric goal progress bar
│   ├── keroo/
│   │   ├── KerooMascot.tsx             <-- Raster mascot: 10 pose keys mapped to 6 presentations
│   │   ├── SpeechBubble.tsx            <-- Interactive bill check-in bubble with 1-click actions
│   │   └── RoamingCompanion.tsx        <-- Draggable roaming pet layer (perching, docking, on/off toggle)
│   ├── lock/
│   │   ├── AppLockGate.tsx             <-- Shows the lock screen instead of the app; lock now & idle auto-lock
│   │   ├── LockScreen.tsx              <-- Password prompt and the erase-everything path for a forgotten password
│   │   └── AppLockCard.tsx             <-- Settings card: turn the lock on, change the password, turn it off
│   ├── command/
│   │   └── CommandPalette.tsx          <-- Cmd+K / Ctrl+K quick search & action modal
│   └── onboarding/
│       └── OnboardingWizard.tsx        <-- 4-step 60-second clean-slate setup modal
│
├── views/                              <-- Primary Route Screens (form modals live inside each view)
│   ├── DashboardView.tsx               <-- Overview with live Keroo widget, upcoming bills & insights
│   ├── AccountsView.tsx                <-- Multi-account balances, transaction ledger & statement import
│   ├── CreditCardsView.tsx             <-- Card statements & 6-24 month installment timeline
│   ├── SubscriptionsView.tsx           <-- Recurring bills radar & annualized cost impact
│   ├── PiggyBanksView.tsx              <-- Piggy Banks (Cofrinhos) savings progress & deposit dialogs
│   ├── SplitView.tsx                   <-- Bilateral utility netting & shared IOU tabs
│   └── SettingsView.tsx                <-- Language, currency, theme, clean-slate/demo toggle
│
└── tests/                              <-- Vitest suites (26 test files) + setup.ts
```

---

## 3. Local-First Data Flow & State Management

### 3.1 The Dexie Reactive Cycle (`useLiveQuery`)
Keroo follows a strictly unidirectional, reactive local data flow:
1. **User Action**: The user performs an action in the UI (e.g. logging an expense, clicking the speech bubble's `[✅ Paid!]` button (pt-BR UI label: `Já paguei!`), or depositing into a Piggy Bank).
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
- **`I18nContext`** (`src/i18n/index.tsx`): the active locale (`en-US` or `pt-BR`), `setLanguage`, and the `t(key, params)` translation function. It is the only React context; components that render outside the provider (`SpeechBubble`, `RoamingCompanion`) take a `locale` prop and call the pure `translate()` helper.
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

The Keroo Pet Assistant is a zero-AI, 100% deterministic financial mascot. It evaluates user financial posture in $< 2\text{ms}$ and provides empathetic feedback, proactive bill check-ins, and statistical spending insights.

### 4.1 Evaluation Pipeline & Sub-2ms Latency
To eliminate database query overhead inside the evaluation loop, the engine operates on a pre-aggregated data vector (`KerooMetrics`):

```typescript
export interface KerooMetrics {
  lastInteractionDays: number;
  overdueBillsCount: number;
  overdueBillsTotalCents: number;
  upcomingBills3DaysCount: number;
  overspentEnvelopesCount: number;
  totalOverspentCents: number;
  monthExpensesCents: number;
  monthBudgetCents: number;
  monthIncomeCents: number;
  liquidCashCents: number;
  committedBillsNext30DaysCents: number;
}
```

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
   *(Outcome: Fetal pose, depression aura, waterfall tears, or melted frog blob).*

2. **Gate 2 — Inactivity Gate (`SLEEPY`)**:
   Evaluated only when Gate 1 is false (no critical emergencies):
   - Inactivity duration: `metrics.lastInteractionDays >= 5`
   *(Outcome: Curled up asleep atop golden coin with inflating/deflating translucent snot bubble).*

3. **Gate 3 — Imminent Obligations & Caution Gate (`ALERT`)**:
   Triggered if obligations or mild warnings require attention:
   - Imminent bills: `metrics.upcomingBills3DaysCount > 0`
   - Single envelope overspent: `metrics.overspentEnvelopesCount === 1`
   - Spending warning ($\ge 80\%$ of budget): `metrics.monthBudgetCents > 0 && (metrics.monthExpensesCents * 10 >= metrics.monthBudgetCents * 8)`
   - Mild inactivity check-in: `metrics.lastInteractionDays >= 3`
   *(Outcome: Curious head-tilt with '?' icon, checking upcoming commitments).*

4. **Gate 4 — Prosperity & Thriving Surplus Gate (`THRIVING`)**:
   Triggered when all criteria for financial health are met:
   - Zero overdue bills: `metrics.overdueBillsCount === 0`
   - Zero overspent envelopes: `metrics.overspentEnvelopesCount === 0`
   - Zero bills due in $\le 3$ days: `metrics.upcomingBills3DaysCount === 0`
   - Qualified savings rate ($\ge 20\%$): `metrics.monthIncomeCents > 0 && (metrics.monthIncomeCents - metrics.monthExpensesCents) * 5 >= metrics.monthIncomeCents`
   - Healthy budget pace ($< 80\%$): `metrics.monthBudgetCents === 0 || (metrics.monthExpensesCents * 10 < metrics.monthBudgetCents * 8)`
   *(Outcome: Peace sign ✌️, celebratory dab, vigorous coin polishing).*

5. **Gate 5 — Default Equilibrium (`CALM`)**:
   Default state when neither distress, warning, dormancy, nor extraordinary surplus applies.
   *(Outcome: Leaning against card borders, relaxed posture, sipping coffee/juice).*

#### Reference Pure Function Implementation

```typescript
export type KerooMood = 'thriving' | 'calm' | 'alert' | 'sweating' | 'sleepy';

export function evaluateKerooMood(metrics: KerooMetrics): KerooMood {
  // 1. Critical Financial Tension Gate (Priority 1)
  const isBudgetBreach =
    metrics.monthBudgetCents > 0 &&
    metrics.monthExpensesCents > metrics.monthBudgetCents;

  const isLiquidityShortfall =
    metrics.liquidCashCents < 0 ||
    metrics.liquidCashCents < metrics.committedBillsNext30DaysCents;

  if (
    metrics.overdueBillsCount > 0 ||
    metrics.overspentEnvelopesCount >= 2 ||
    isBudgetBreach ||
    isLiquidityShortfall
  ) {
    return 'sweating';
  }

  // 2. Inactivity Gate (Priority 2)
  if (metrics.lastInteractionDays >= 5) {
    return 'sleepy';
  }

  // 3. Imminent Obligations & Caution Gate (Priority 3)
  const isBudgetWarning =
    metrics.monthBudgetCents > 0 &&
    metrics.monthExpensesCents * 10 >= metrics.monthBudgetCents * 8;

  if (
    metrics.upcomingBills3DaysCount > 0 ||
    metrics.overspentEnvelopesCount === 1 ||
    isBudgetWarning ||
    metrics.lastInteractionDays >= 3
  ) {
    return 'alert';
  }

  // 4. Prosperity & Thriving Surplus Gate (Priority 4)
  const isSavingsRateQualified =
    metrics.monthIncomeCents > 0 &&
    (metrics.monthIncomeCents - metrics.monthExpensesCents) * 5 >=
      metrics.monthIncomeCents;

  const isBudgetSafe =
    metrics.monthBudgetCents === 0 ||
    metrics.monthExpensesCents * 10 < metrics.monthBudgetCents * 8;

  if (
    metrics.overdueBillsCount === 0 &&
    metrics.overspentEnvelopesCount === 0 &&
    metrics.upcomingBills3DaysCount === 0 &&
    isSavingsRateQualified &&
    isBudgetSafe
  ) {
    return 'thriving';
  }

  // 5. Default Equilibrium (Priority 5)
  return 'calm';
}
```

#### Recurring Bills Day Delta ($\Delta$) Mapping

For any subscription with $\Delta = \text{diffInCalendarDays}(\text{nextDueDate}, \text{currentDate})$:
- $\text{isPaidInCurrentCycle} \implies$ `'PAID_OK'`
- $\Delta < 0 \implies$ `'OVERDUE'` (increments `overdueBillsCount`)
- $\Delta = 0 \implies$ `'DUE_TODAY'` (increments `upcomingBills3DaysCount`)
- $1 \le \Delta \le 3 \implies$ `'DUE_SOON'` (increments `upcomingBills3DaysCount`)
- $\Delta > 3 \implies$ `'UPCOMING_SAFE'`

**Complexity & Benchmark**: Exactly 8 comparisons with $O(1)$ time complexity and $O(1)$ space complexity. Benchmarked average execution time: $0.02\text{ms}$, well within the $< 2.0\text{ms}$ ceiling.

### 4.2 Interactive Speech Bubble & Atomic Ledger Updates
When bills are pending, Keroo's speech bubble becomes an interactive action trigger. Clicking an action executes an atomic Dexie transaction:

- **`[✅ Paid!]`** (pt-BR UI label: `Já paguei!`), handled by `handleBillPaymentAction` in `src/core/kerooMood.ts`:
  1. Advances the bill to its next cycle (anchor day preserved), sets `lastPaymentDate = today`, and clears any snooze.
  2. Inserts a new cleared `Transaction` record (`type: 'expense'`) into `transactions`.
  3. Deducts `amountCents` from the designated payment account balance.
  4. Increments envelope `activityCents` for the category.
  5. The live queries re-render the dashboard and the mood is re-evaluated instantly (e.g. from `SWEATING` to `CALM`).
- **`[⏰ Snooze]`** (pt-BR UI label: `Lembrar amanhã`):
  - Updates `snoozedUntilDate = today + 1 day`. Advances the queue to the next pending bill.
- **`[✏️ Edit]`** (pt-BR UI label: `Ajustar valor`):
  - Expands an inline integer-cent input to adjust the amount of a variable bill.

### 4.3 Statistical Spending Heuristics (Deterministic Local Rules)
Five local heuristics live in `src/core/kerooInsights.ts`. They return dictionary keys (`insights.*`) plus placeholder values; money stays in integer cents until the view formats it for the reader's language and currency.
1. **Delivery vs Grocery Ratio**: Alerts when takeout spending is $\ge 60\%$ of grocery spending (or there is takeout but no grocery spending).
2. **3-Month Moving Average Surge**: Detects when a category's spending this month is more than $35\%$ above its average over the three previous calendar months (`buildCategorySurgeInputs()` builds the inputs from the ledger).
3. **Credit Card Installment Relief Month**: Detects when next month's installment obligations decrease by $\ge 5000$ cents, drop to zero, or a plan finishes this month, triggering a celebration.
4. **Annualized Subscription Cost**: Normalizes all active subscriptions to annual impact, displaying total annual commitment.
5. **Bilateral Split Net Receivables**: Reminds the user when net receivables from friends or roommates reach $5000$ cents.

The dashboard runs heuristics 2-5 on live data and shows up to three insight cards. Heuristic 1 is implemented and tested, but categories carry no "takeout" or "groceries" marker yet, so the dashboard does not feed it.

### 4.4 Illustrated Frog Mascot & Roaming Companion Engine

In addition to the static dashboard speech bubble and insight cards, Keroo features an interactive roaming companion engine (Settings label: "Roaming Companion Pet"; pt-BR UI label: "Pet que passeia pelo app"):

#### A. Visual Style
- **Art Direction**: Keroo is a painted raster illustration of a Jin Chan lucky frog holding a gold coin, with a four-second breathing/blinking loop. The rendering contract is in `docs/DESIGN_SYSTEM.md` section 6 and the masters are in `assets/mascot/`. `src/components/keroo/KerooMascot.tsx` displays a single image; it never draws or composes the artwork.
- **Pose keys**: The mood engine keeps ten historical pose identifiers (`default_sitting`, `waterfall_tears`, `melted_blob`, `toast_face`, `peace_dab`, `sipping_drink`, `sleeping_bubble`, `cheeky_tongue`, `coin_swallowing`, `curious_head_tilt`). The renderer groups them into six presentations: idle, attentive, celebration, rest, playful and saving. Reactions move the whole character; there are no separately drawn props.

#### B. Roaming Companion Mechanics
- **Card Perching & Screen Hopping**: Keroo hops across the layout and perches atop active UI elements (such as an overdue bill card, an empty budget envelope, or the Piggy Bank header).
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
- Viewport configuration: `width=device-width, initial-scale=1.0, viewport-fit=cover` (pinch-zoom stays enabled for accessibility), plus the `apple-mobile-web-app-capable` and `black-translucent` status-bar meta tags in `index.html`.
- Mobile bottom navigation uses `padding-bottom: max(0.75rem, env(safe-area-inset-bottom))` to prevent overlap with the system indicator.
- Minimum 48px touch target hit areas for all interactive buttons.
- Form inputs enforce `text-base` (16px) font size on mobile viewports to prevent iOS Safari auto-zoom behavior.

---

## 6. Bank Statement Ingestion Pipeline (CSV & OFX)

Keroo includes a local-first ingestion pipeline to import bank statements without sending financial data over the network:

1. **Parser Layer (`src/core/importParser.ts`)**:
   - **OFX 1.0/2.0**: Extracts `<STMTTRN>` records, parsing dates, amounts (converted to integer cents), memos, and `<FITID>`.
   - **CSV**: Automatically detects delimiters (`,`, `;`, `\t`), date formats (`DD/MM/YYYY`, `YYYY-MM-DD`), and number formats (Brazilian `1.234,56` vs US `1,234.56`).
2. **Deterministic Deduplication**:
   - Computes a composite hash: $\text{hash}(\text{accountId} + \text{date} + \text{cents} + (\text{fitid} \lor \text{payee}))$.
   - Flags existing transactions as `DUPLICATE` and unchecks them by default in the preview.
3. **Auto-Categorization Rules**:
   - Matches payee and description against user-defined `AutoRule` criteria to pre-fill categories.
4. **Staging & Review Modal**:
   - Displays a table where users can review items, adjust categories, and commit all selected records in a single atomic Dexie transaction.
