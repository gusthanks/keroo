# Keroo: guide for whoever changes the code

Keroo is a local-first personal finance PWA for daily use on a phone. It answers "how much is left this month". It does not replace a bank, so nothing should ask the user to keep account balances up to date.

`README.md` says what the app does. This file says how the code is organised and which rules never break. `docs/ARCHITECTURE.md` explains the flows, `docs/DATABASE_SCHEMA.md` the tables, `docs/DESIGN_SYSTEM.md` the look.

## Rules that never break

1. **Money is integer cents.** `R$ 10,50` is `1050`, in the database, the rules and the props. No floating point. Divisions round explicitly or allocate the remainder. `src/db/validation.ts` rejects anything else.
2. **The first installment takes the leftover cents.** For `A` cents in `N` installments (1 to 24): `I1 = floor(A / N) + (A mod N)`, the others `floor(A / N)`. The sum is always exactly `A`.
3. **How a month is counted** (`src/core/spending.ts`): an installment counts only in its own month; a single credit purchase counts on the purchase date; "left this month" already subtracts what is still due; income stays out of the main flow.
4. **Both languages, always.** Every text the user reads is a key in `src/i18n/en-US.json` and `src/i18n/pt-BR.json`, with the same placeholders. Tests fail on a missing, unused or hardcoded text.
5. **"Today" is the local calendar day.** Use `src/core/dates.ts`, never `toISOString()` for a date.
6. **Records that belong together change together.** A payment, its bill and its balance are written in one Dexie transaction, in `src/db`, never in a component.
7. **The user's data survives every release.** A change to tables or indexes needs a new `this.version(n)` (see "Database migrations" in `CONTRIBUTING.md`). Keep the `keroo-backup` v1 format readable; sync uses the same format, and two devices may run different versions.
8. **The mascot is deterministic.** `evaluateKerooMood` is pure and synchronous: no AI, no network.
9. **No personal data in the repository.** It is public. Tests and docs use invented data only.

## Commands

| Command | What it does |
|---|---|
| `npm ci` | Install exactly what the lockfile says |
| `npm run dev` | Dev server at `http://localhost:5173` |
| `npm run typecheck` | Strict TypeScript check |
| `npm test` | Whole test suite, once |
| `npm run build` | Type-check and production build in `dist/` |
| `npm run preview` | Serve `dist/` (service worker and install only work here, not in dev) |

Run typecheck, tests and build before calling a change done. Every push to `main` publishes the app.

## Where things live

```
src/
├── main.tsx, App.tsx   # Start-up; current screen, theme, lock, mascot mood, add-expense sheet
├── core/               # Pure rules: no React
│   ├── currency, dates, spending, installments, subscriptions, split
│   ├── autoRules, importParser      # Categorization rules; CSV and OFX reading
│   ├── backup, syncCrypto, appLock  # Backup file, sync encryption, app password
│   ├── kerooMood                    # Mascot mood
│   └── accountForms                 # Small helpers the forms share
├── db/                 # Everything that reads or writes several records at once
│   ├── index, schema, validation    # Database, tables, integer-cent guard
│   ├── records                      # Expenses, card purchases, bill payments, goals, contacts
│   ├── ledger                       # Plain entries and transfers in an account
│   ├── statementImport              # Saves an imported statement, skipping duplicates
│   ├── syncEngine                   # Optional sync between devices
│   └── seed, demoData               # Starting categories; demo data
├── i18n/               # Dictionaries, translate(), default account names
├── types/              # Shape of every record
├── views/              # One file per screen: reads the data and lays it out
├── components/
│   ├── common/         # Button, Card, Input, SelectField, EditButton, Modal, MonthSwitcher...
│   ├── layout/         # Header, tab bar, sidebar, theme
│   ├── expense/        # Keypad sheet to add or correct an expense
│   ├── accounts/, bills/, cards/, savings/, split/, settings/   # Dialogs and cards of each screen
│   └── keroo/, lock/, sync/, command/, onboarding/
└── tests/              # Vitest suites; helpers.ts has shared builders
api/                    # /api/sync, the optional sync endpoint (Vercel Function)
public/                 # Manifest, service worker, icons, mascot art
scripts/                # Desktop launcher and mascot export
```

Screens and their files: Início `DashboardView`, Gastos `ExpensesView`, A vencer `SubscriptionsView`, Contas `AccountsView`, Cartões `CreditCardsView`, Cofrinhos `PiggyBanksView`, Divisão `SplitView`, Configurações `SettingsView`.

### Where to put a change

- A calculation or a rule: `src/core`, with a test.
- Saving, correcting or deleting something: `src/db`, in one transaction.
- A form or dialog: `src/components/<area>`.
- What a screen shows: its file in `src/views`.
- A text: both dictionaries.

## Mascot

Keroo is a painted raster illustration with a breathing/blinking loop; it replaced an
earlier simplified SVG version. Preserve the painted texture, proportions, cream belly,
friendly eyes and gold coin of the illustration. Do not redraw it as vector geometry
or compose independent accessories on top of it.

The canonical sources are `assets/mascot/approved-idle.webp` (the exact loop),
`source-blink-frames.png` and `icon-master.png`. See `assets/mascot/README.md` for
export and installation instructions, and `docs/DESIGN_SYSTEM.md` section 6 for
the rendering contract. `KerooMascot.tsx` displays those assets through one image.
It is not the artwork master.

Ten historical pose identifiers remain compatible with the pure mood evaluator;
they map to idle, attentive, celebration, rest, playful and saving presentations.
The coin is painted into the illustration. Deprecated `coinProp` values do not
add overlays. Rest uses its closed-eye PNG. Whole-character reactions supplement
the loop; reduced motion and hidden documents select true static PNGs.
Tiny slots use density-aware portrait PNGs. Both dictionaries describe the current
presentation, rather than nonexistent toast, cups or tongue props.

Run `npm run mascot:assets` to regenerate exports using the optional Pillow toolchain.
Normal npm builds use checked-in assets without Python or image APIs. Native ICO
frames span 16-256px; web icon and art URLs are cache-versioned. Keep exports and
`mascot-assets.json` together. Automated checks do not replace looking at the result.
The financial engine and atomic bill actions remain independent of rendering.
