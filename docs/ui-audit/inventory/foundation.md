<!-- Work list for Initiative UX (ROADMAP.md). Generated 2026-11-06 by a Sonnet inventory agent against docs/design-system.md; file:line cites are as of develop@bd21a9c and will drift: grep the symbol. -->

# Foundation inventory (seams, shell, auth, enforcement, collisions)

Read-only inventory of `packages/web/src/{App.tsx, shell, components, styles, theme, auth, query, money, lib, api}`, `screens/auth.tsx`, and `packages/eslint-plugin`, checked against `docs/design-system.md` and the shell/visual appendices. Paths are relative to `packages/web/src` unless they start with `packages/`. All counts come from grep or small node scripts, run 2026-11-06 on `develop` @ `bd21a9c`. Scratch scripts are in `.../scratchpad/plan/tmp/` (`dead.mjs` = dead-class scan, `imp.mjs` = importer counts, `c.mjs` = contrast check).

Counts marked **(est.)** are lower-bound greps. The lint rules in section 4 would give exact numbers.

---

## 0. Surprises that change the plan

1. **`yarn lint:tokens` is a no-op.** `.github/scripts/check-token-lint.sh` is tracked and **0 bytes**, and `yarn check` runs it as a gate step. Nothing enforces "tokens only" except `no-raw-color`, which does not see dead classes. The dead-class guard (DS-L6) would be the first real token check.
2. **The adopted DS token values do not all meet their own floors.** Computed from `tokens.css` palette values (OKLCH to sRGB, WCAG 2.x, gamut-clipped). Details are in section TOK:
   - Light `border-control` `oklch(0.66 0.015 264)` is 3.11:1 on `surface` but **2.83:1 on `surface-sunken`**, below the 3:1 floor.
   - Dark `text-subtle` `oklch(0.70 0.016 264)` is **4.11:1 on `warning-soft`**, below 4.5:1 (DS-C1 includes soft fills).
   - `text-subtle` and `text-muted` nearly merge. Light: 5.51 vs 6.16 on surface. Dark: 7.24 vs 7.62. DS-T gives them different jobs, so the hierarchy is nearly gone. Decide whether `text-muted` should darken.
3. **Naming:** the DS role `border-control` becomes the class `border-border-control` if declared as `--color-border-control`. Likewise `text-accent-text`, and today's `text-text-subtle`. To get a literal `border-control` class the token must be `--color-control`. Decide this before the first screen stream starts.
4. **No dropdown-menu or toast package is installed.** `packages/web/package.json` has only `react-dialog`, `react-label`, `react-popover` and `react-select`. `SEAM-menu` needs `@radix-ui/react-dropdown-menu`, which means a network install, a `yarn.lock` change and `enableScripts:false` review. The alternative is a Popover-based hand-rolled menu. Toasts are hand-rolled either way.
5. **Date helpers are already copy-pasted** (details in SEAM-date), and eight call sites use the UTC "today" that DS-D1 forbids.
6. **`max-w-prose` has no token and `max-w-content` is not applied to `main`.** The comment at `shell/app-shell.tsx:143` says "full width" on purpose, so DS-L1 reverses a decision.

---

## 1. Per seam

### TOK: token changes (`styles/tokens.css`)

**State.** `tokens.css` has three layers: palette `--ob-palette-*` (L35-77), roles `--ob-color-*` (L87-146 light, L163-207 dark, selector `:root[data-theme='dark']`), and `@theme` (`--*: initial`, L282-401) which exposes roles as `--color-*`. Widths: `--ob-width-form|dialog|content` (L256-258) mapped to `--container-form|dialog|content` (L399-401).

**Before and after.** Palette entries marked NEW do not exist today. The file's own rule is "roles bind palette steps", so every new literal goes in the palette first.

| Role                                | Light before                  | Light after                                                                     | Dark before | Dark after              | Palette work                                                                                               | `@theme` wiring                                                                         |
| ----------------------------------- | ----------------------------- | ------------------------------------------------------------------------------- | ----------- | ----------------------- | ---------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `--ob-color-text-subtle`            | neutral-500 `0.594 0.017 264` | `oklch(0.52 0.018 264)`                                                         | neutral-500 | `oklch(0.70 0.016 264)` | NEW `neutral-550` (light). Dark could reuse neutral-400 `0.714 0.015 264`, but DS wants 0.70.              | existing `--color-text-subtle`                                                          |
| `--ob-color-border-control` **NEW** | none                          | `oklch(0.66 0.015 264)`                                                         | none        | `oklch(0.50 0.016 266)` | NEW `neutral-450` (light), NEW `neutral-650` (dark; neutral-600 is `0.494 0.018 264`, close but not equal) | NEW `--color-border-control` (class `border-border-control`, see surprise 3)            |
| `--ob-color-accent`                 | accent-600                    | unchanged                                                                       | accent-500  | accent-600              | none                                                                                                       | none                                                                                    |
| `--ob-color-accent-hover`           | accent-700                    | unchanged                                                                       | accent-400  | accent-700              | none                                                                                                       | none                                                                                    |
| `--ob-color-danger`                 | red-600                       | unchanged                                                                       | red-500     | red-600                 | none                                                                                                       | none                                                                                    |
| `--ob-color-danger-hover`           | red-700                       | unchanged                                                                       | red-600     | red-700                 | none                                                                                                       | none                                                                                    |
| `--ob-color-warning-text`           | amber-700 `0.552 0.114 66`    | `oklch(0.50 0.11 66)`                                                           | amber-200   | unchanged               | NEW `amber-800`                                                                                            | existing                                                                                |
| `--ob-color-accent-text` **NEW**    | none                          | accent-700                                                                      | none        | accent-300              | none (both steps exist)                                                                                    | NEW `--color-accent-text` (class `text-accent-text`)                                    |
| `--ob-color-amount-negative`        | red-700                       | recommend neutral-900 (DS-C3, no colour by sign)                                | red-200     | recommend neutral-100   | none                                                                                                       | existing. Fixes 11 sites with zero screen edits.                                        |
| `--ob-width-dialog`                 | 32rem                         | **40rem**                                                                       |             |                         |                                                                                                            | `--container-dialog` follows                                                            |
| `--ob-width-prose` **NEW**          | none                          | 65ch                                                                            |             |                         |                                                                                                            | NEW `--container-prose: var(--ob-width-prose)` (this is what makes `max-w-prose` exist) |
| `main` cap                          | none                          | `max-w-content mx-auto w-full` on the `main` child (`shell/app-shell.tsx:~203`) |             |                         |                                                                                                            | `max-w-content` exists already                                                          |

**Contrast check (my computation).** Floors are 4.5:1 text, 3:1 non-text. Rows marked FAIL are surprise 2.

| Pair                                                                          | Ratio                            |
| ----------------------------------------------------------------------------- | -------------------------------- |
| light text-subtle(new) on surface / canvas / sunken / selected / warning-soft | 5.51 / 5.28 / 5.01 / 4.67 / 4.88 |
| dark text-subtle(new) on surface / canvas / selected                          | 7.24 / 7.59 / 5.23               |
| dark text-subtle(new) on warning-soft                                         | **4.11 FAIL**                    |
| light border-control on surface / sunken                                      | 3.11 / **2.83 FAIL**             |
| dark border-control on surface / canvas                                       | 3.22 / 3.38                      |
| light warning-text(new) on warning-soft                                       | 5.47                             |
| light accent-text on surface / selected                                       | 7.65 / 6.48                      |
| dark accent-text on surface / selected                                        | 9.85 / 7.12                      |
| dark accent-on-white at accent-600 / hover accent-700                         | 5.67 / 7.65                      |
| dark danger-on-white at red-600 / hover red-700                               | 5.46 / 7.32                      |
| light focus ring (accent-500) on surface                                      | 4.24 (DS says at least 3.6, OK)  |

Suggested fixes: light border-control L 0.66 to about 0.63 (re-check text-subtle against the same sunken surface), and dark text-subtle on warning-soft by lightening it or using `warning-text` inside warnings.

**Automatic consequences once tokens and primitives change (class `auto`, no screen edit):**

- `text-text-subtle`: 423 uses recolour.
- Dark `bg-accent`: 14 uses recolour (`bg-accent-hover` 2, `bg-danger` 16, `bg-danger-hover` 1).
- Dialog width: 62 dialog files / 88 `DialogContent` widen to 40rem.
- `CONTROL_CLASSES` consumers get `border-control` only if the class moves **into** `CONTROL_CLASSES` (see SEAM-field).
- `text-warning-text`: 33 uses recolour.

**Manual follow-ups TOK cannot do:**

- `text-accent` (14 uses) must become `text-accent-text`, because accent as text fails on soft fills (V-9).
- `Pill` `accent` tone uses `text-text`, so move it to `text-accent-text`.
- `disabled:opacity-50` at `components/button.tsx:53` becomes `opacity-60` (DS-C5); there are 3 uses repo-wide.
- Every consumer that writes `border-border` next to `CONTROL_CLASSES` (12 sites) must drop it, listed under SEAM-field.

**Pinned by tests.** None assert token values; there is no contrast test today (section 4). `components/dialog.test.tsx` does not pin width.
**Effort.** S for the file (about 40 lines), plus M for the manual follow-ups.

---

### SEAM-width

**State.** `@theme` declares only `--container-form|dialog|content`. Tailwind 4.3.3 resolves `max-w-<name>` from `--container-<name>`, so `max-w-form` and `max-w-dialog` work and `max-w-sm`, `max-w-3xl`, `max-w-prose` etc. emit **no CSS**. Confirmed: `packages/web/dist/assets/*.css` has `.max-w-form`, `.max-w-content`, `.max-w-40`, `.max-w-64` and `.max-w-full`, and no `prose`, `sm`, `md`, `3xl`. My scan finds exactly **34 dead uses** (8 distinct classes).

**Proposed API.** No new component. TOK adds `--container-prose`. Closed set `form | dialog | prose | content`. Delete the dead classes.

**The 34 dead uses and proposed replacement:**

| #     | file:line                                           | dead class                          | replacement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ----- | --------------------------------------------------- | ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | auth/org-selection.tsx:27                           | max-w-prose                         | `max-w-form` (it is an org picker card, same role as sign-in)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 2     | screens/auth.tsx:68                                 | max-w-sm                            | `max-w-form` (DS-L table: sign-in and register card)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 3     | screens/settings.tsx:41                             | max-w-prose                         | keep `max-w-prose` (exists after TOK)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 4     | screens/settings/section.tsx:44                     | max-w-prose                         | keep                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 5     | screens/settings/section.tsx:91                     | max-w-prose                         | keep                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 6     | screens/settings/periods.tsx:376                    | max-w-prose                         | keep                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 7     | screens/settings/branding.tsx:412                   | max-w-prose                         | keep                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 8     | screens/accounts/classification-nudge.tsx:69        | max-w-prose                         | keep                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 9     | screens/public-invoice.tsx:331                      | max-w-prose                         | keep                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 10    | screens/public-invoice.tsx:136                      | max-w-3xl                           | the public document is a customer-facing invoice table. `max-w-dialog` (40rem) is narrow, `max-w-content` (80rem) is wide. **Decision needed.** Suggest `max-w-content` plus a page padding.                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 11    | screens/public-invoice.tsx:297                      | max-w-xs                            | drop (it is a `dl` in a flex column) or `max-w-form`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 12    | screens/oauth-consent.tsx:112                       | max-w-md                            | `max-w-form`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 13    | screens/sales/totals.tsx:65                         | max-w-sm                            | `max-w-form` (totals panel, 448px)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 14    | screens/sales/document-editor.tsx:610               | max-w-md                            | `max-w-form` (Field wrapper)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 15    | screens/settings/branding.tsx:382                   | max-w-2xl                           | `max-w-form` (single-line footer field), or `max-w-prose`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 16    | screens/banking-match/matching-screen.tsx:94        | max-w-md                            | `max-w-form`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 17    | screens/bank-import/bank-import.tsx:212             | max-w-4xl                           | `max-w-content` (the `main` cap makes it redundant, so delete)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 18    | screens/quickbooks-import/quickbooks-import.tsx:119 | max-w-4xl                           | same, delete                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 19    | screens/journals/journals-list.tsx:116              | max-w-xs (td memo)                  | `max-w-form` truncate cap, or a column width                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 20    | screens/work-items/list.tsx:81                      | max-w-md (td)                       | `max-w-form`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 21    | screens/work-items/list.tsx:91                      | max-w-xs                            | `max-w-form`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 22-34 | **13 dialog `className="max-w-…"`**                 | max-w-xl/2xl/3xl on `DialogContent` | **delete the class**. The dialog default (`md:max-w-dialog`) becomes 40rem. These were silently 32rem before. Files: settings/catalog-item-dialog.tsx:183 (xl), inventory/item-form.tsx:137 (xl), agent-proposals/review-dialog.tsx:89 (2xl), inventory/adjustment-form.tsx:283 and :461 (2xl), fixed-assets/asset-form.tsx:178 (2xl), expenses/expense-form.tsx:208 (3xl), recurring-journals/template-form.tsx:200 (3xl), estimates/estimate-form.tsx:231 (3xl), recurring-invoices/template-form.tsx:216 (3xl), automations/form-dialog.tsx:141 (3xl), bill-captures/review-dialog.tsx:193 (3xl), dunning/policy-form-dialog.tsx:90 (3xl) |

Live and fine: 28 `max-w-form` page wrappers (all `screens/*.tsx` page roots, 13 of them in `screens/*/`), `max-w-full` ×8 (sales/purchases/estimates/purchase-orders list wrappers, valid Tailwind), `max-w-40`, `max-w-64` (numeric, valid), `max-w-[85vw]` (drawer), and `components/dialog.tsx:52` `md:max-w-dialog`. `shell/app-shell.tsx:143` mentions `max-w-content` only in a comment.

**Side effect.** 28 page roots use `max-w-form` (448px) on **list pages**. This is probably a mis-applied token on pages that were meant to be full width. They currently hold, so DS-L1 `max-w-content` on `main` plus removing these is a visible layout change on ~20 list screens. Check each screen's intent. This is the biggest hidden risk in SEAM-width.

**Tests pinning behaviour.** None (jsdom has no CSS).
**Effort.** S, mechanical.

---

### SEAM-date (`lib/dates.ts`, new)

**State.** There is no shared formatter. `money/format.ts` is money only. Local copies:

- `formatTimestamp` ×6: `screens/settings/support.ts:153`, `statement-packages.tsx:59`, `customer-statements.tsx:59`, `reports/audit.tsx:289`, `ten99/run-detail.tsx:42`, `journals/journals-list.tsx:48`. All call `toLocaleString()`. A further inline `new Date(delivery.sentAt).toLocaleString()` at `sales/document-view.tsx:320`.
- `formatCalendarDate` ×3: `settings/support.ts:142`, `statement-packages.tsx:48`, `customer-statements.tsx:48`. Only these 2 screens plus `settings/periods.tsx` use it.
- `todayIsoDate` ×8: `purchases/editor-state.ts:75`, `purchase-orders/order-state.ts:91`, `sales/document-state.ts:208`, `estimates/estimate-state.ts:70`, `expenses/expense-state.ts:69`, `journal-entry/draft-state.ts:178`, `bill-captures/review-state.ts:68`, `dunning/queries.ts:186`.
- `todayCalendarDate` ×5: `customer-statements.tsx:40`, `money-in/amounts.tsx:118`, `pay-bills/amounts.ts:32`, `quickbooks-import.tsx:220`, `reports/filters.ts:60`. Plus `inventory/adjustment-form.tsx:43` `today()`.
- **UTC "today" (DS-D1 violation, wrong for evenings in US time zones)**, `new Date().toISOString().slice(0,10)`, **8 sites**: `sales.tsx:152`, `estimates.tsx:104`, `purchases.tsx:139`, `sales/document-editor.tsx:115`, `sales/document-view.tsx:122`, `estimates/estimate-editor.tsx:90`, `estimates/detail-view.tsx:69`, `banking-match/new-transaction-dialog.tsx:52`. Several only seed `asOf` for overdue maths (an off-by-one on the due date).

**Proposed API (house style: header comment citing the DS rule, `readonly` params).**

```ts
// lib/dates.ts
export type CalendarDate = string; // 'YYYY-MM-DD' as on the wire
export function formatDate(iso: CalendarDate | null | undefined, fallback?: string): string; // 'Oct 5, 2026'; never new Date('YYYY-MM-DD')
export function formatDateRange(a: CalendarDate, b: CalendarDate): string; // 'Oct 1 – Oct 31, 2026'
export function formatTimestamp(iso: string): string; // 'Oct 5, 2026, 3:42 PM' local
export function todayLocal(now?: Date): CalendarDate; // local, not UTC
export function daysBetween(a: CalendarDate, b: CalendarDate): number; // for DS-D3 'Overdue 32 days'
```

Parse by splitting the string. `new Date('2026-04-01')` is UTC midnight and renders as Mar 31, as `settings/support.ts:138` already warns. `Intl.DateTimeFormat` with fixed `en-US`.

**Files.** New `lib/dates.ts` plus `lib/dates.test.ts`. Delete the 6+3+8+5+1 local copies by re-exporting from `lib/dates` (keeps imports stable for the first pass).

**Raw-date render sites (est.).** About 95 direct JSX renders by grep, plus roughly 20 through cell helpers (`reports/cells.tsx`, `money-in/aging.tsx`), so 110 to 130 in total. Per directory (direct JSX only): sales 11, purchases 11, money-in 10, reports 9, reconciliation 8, banking-match 8, purchase-orders 7, estimates 6, journals 4, pay-bills 3, oauth-clients 3, api-keys 3, public-invoice 2, inventory 2, fixed-assets 2, and 1 each in work-items, journal-entry, dunning, bill-captures, bank-import. `font-mono` on a date is a separate overlap (about 75 of ~134 non-money `font-mono` lines, below).

**Tests pinning raw ISO text.** 18 assertions in 14 files use `getByText`/`toHaveTextContent` on `20NN-MM-DD`: `reports/balance-sheet.test.tsx` (3), `recurring-journals.test.tsx` (2), `recurring-invoices.test.tsx` (2), `reconciliation.test.tsx` (2), and one each in profit-and-loss, cash-flow, cash-flow-projection, budget-vs-actual, money-in, journal-entry, fixed-assets, banking-match, agent-proposals. They need the new "Oct 5, 2026" form.
**Effort.** M (the formatter is S; the sweep and 18 test edits are the M).

---

### SEAM-toast

**State.** No toast. `Notice` lives in `screens/settings/section.tsx:55-95`, is settings-only, and is a persistent inline banner. 20 files use `role="status"`. `components/index.ts` exports no feedback component. Mutation call sites: **152 `useMutation(` in 53 files**.

| dir                | `useMutation`                                                                                | dir                | `useMutation` |
| ------------------ | -------------------------------------------------------------------------------------------- | ------------------ | ------------- |
| settings           | 26                                                                                           | recurring-invoices | 4             |
| sales              | 8                                                                                            | money-in           | 4             |
| purchase-orders    | 6                                                                                            | fixed-assets       | 4             |
| pay-bills          | 6                                                                                            | expenses           | 4             |
| estimates          | 6                                                                                            | dunning            | 4             |
| purchases          | 5                                                                                            | contacts           | 4             |
| processing         | 5                                                                                            | bank-feeds         | 4             |
| journal-entry      | 5                                                                                            | ten99              | 3             |
| automations        | 5                                                                                            | roles              | 3             |
| accounts           | 5                                                                                            | reconciliation     | 3             |
| recurring-journals | 4                                                                                            | inventory          | 3             |
| bill-captures      | 3                                                                                            | banking-match      | 3             |
| bank-import        | 3                                                                                            | auth (dir)         | 3             |
| quickbooks-import  | 2                                                                                            | oauth-clients      | 2             |
| bank-accounts      | 2                                                                                            | screens/auth.tsx   | 2             |
| api-keys           | 2                                                                                            | agent-proposals    | 2             |
| 1 each             | work-items, statement-packages, public-invoice, customer-statements, connected-apps, budgets |                    |               |

(`api/` shows 1 from a doc-comment hit; real total is about 151.) `onSuccess` appears 196 times in total.

**Proposed API.**

```ts
// components/toast.tsx
export interface ToastOptions {
  readonly undo?: { label?: string; run: () => void | Promise<void> };
  readonly durationMs?: number;
}
export interface ToastApi {
  success(message: string, options?: ToastOptions): void;
  error(message: string): void;
}
export function useToast(): ToastApi;
export function Toaster(): ReactElement; // mounted once in AppShell; role="status" live region, errors role="alert"
export function ToastProvider({ children }): ReactElement;
```

Context plus a portal. No dependency. Auto-dismiss ≥5s (≥8s with Undo, pause on hover/focus). Respect reduced motion (the base layer already collapses durations). Mount `<ToastProvider>` in `main.tsx`, outside the router, and `<Toaster/>` inside `AppShell` so the signed-out shell has it too.

**Files.** New `components/toast.tsx` and `.test.tsx`. Export from `components/index.ts`. `shell/app-shell.tsx` mounts `<Toaster/>`. `main.tsx` adds the provider.
**Pinned tests.** None directly. Tests that wrap screens without the provider would throw if `useToast` demands the provider, so make `useToast()` fall back to a no-op outside a provider (this mirrors `useFieldControl`'s tolerance).
**Per-screen adoption.** Every `useMutation` call site gets a success message. The ~26 settings sites that use inline `Notice` as the success surface can keep it or move.
**Effort.** M for the seam, L for the sweep (151 sites, but streams parallelise).

---

### SEAM-confirm

**State.** No shared component. Each confirmation is a hand-built `Dialog` with a danger `Button`. 62 dialog files exist and about 20 are confirms: `purchase-orders/discard-dialog.tsx`, `estimates/discard-dialog.tsx`, `recurring-invoices|recurring-journals/deactivate-dialog.tsx`, `pay-bills/cancel-dialog.tsx`, `banking-match/undo-dialog.tsx`, `contacts/delete-contact-dialog.tsx`, `fixed-assets/dispose-dialog.tsx`, `purchase-orders|estimates/approve-dialog.tsx`, plus inline `confirming` state in the editors. `variant="danger"` appears **54 times**. About **28 are outside any `DialogContent`**, i.e. toolbar or row red buttons (DS-A3 violations), listed below.

**Proposed API.**

```ts
// components/confirm-dialog.tsx
export interface ConfirmDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly title: string; // 'Void invoice #7?'
  readonly consequence: ReactNode; // one sentence, names object and amount (DS-F3)
  readonly confirmLabel: string; // verb (DS-A4)
  readonly tone?: 'danger' | 'primary';
  readonly onConfirm: () => Promise<unknown> | void; // throws -> error renders inside (DS-F4)
  readonly pending?: boolean;
  readonly error?: unknown; // optional controlled form of the same thing
}
```

Built on `Dialog`/`DialogContent` and `ErrorBanner` inside the body. It keeps the dialog open on rejection, which fixes P-2 for every site that adopts it. The only place `variant="danger"` should remain is the confirm button.

**Irreversible mutation call sites: confirms today?** Verified from source unless marked "(audit)".

| Site                                                                                                                                                                                                                                        | Confirms today                                      |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Sales void `sales/document-view.tsx:284,347`                                                                                                                                                                                                | Yes (hand dialog) but danger button in toolbar      |
| Sales/Estimate/PO/Purchases/Journal draft discard (`sales/document-editor.tsx:319`, `estimates/estimate-editor.tsx:234`, `purchase-orders/order-editor.tsx:241`, `purchases/document-editor.tsx:536`, `journal-entry/draft-editor.tsx:387`) | Yes, but 5 danger toolbar buttons                   |
| Bill "Save and submit" approve+post (`purchases/document-editor.tsx` ~L940)                                                                                                                                                                 | **No** (P-1)                                        |
| Revoke API key `api-keys/list.tsx:75`                                                                                                                                                                                                       | **No**, G-8 (danger row button)                     |
| Revoke connected app `connected-apps/list.tsx:73`                                                                                                                                                                                           | **No**, G-8                                         |
| Deactivate OAuth client `oauth-clients/list.tsx:75`                                                                                                                                                                                         | **No**                                              |
| Cancel work item `work-items/list.tsx:~118`                                                                                                                                                                                                 | **No**                                              |
| Deactivate / run automation `automations/list.tsx:~97-115`                                                                                                                                                                                  | **No** (G-8; "Run now" fires immediately)           |
| Un-apply payment `sales/document-view.tsx:212`, `money-in/payment-detail.tsx:274`                                                                                                                                                           | **No** (S-3)                                        |
| Finalise reconciliation `reconciliation/session-detail.tsx:188`                                                                                                                                                                             | **No** (B-8)                                        |
| Post journal (`journal-entry/*`)                                                                                                                                                                                                            | **No** (B-10)                                       |
| Deactivate bank account (`bank-accounts/…`), adjust stock (`inventory/adjustment-form.tsx`)                                                                                                                                                 | **No** (B-22, P-18) (audit)                         |
| Roles delete `roles/list.tsx:84,117`, members remove, period close                                                                                                                                                                          | Yes (hand-built)                                    |
| Change member role to Owner / save high-privilege role                                                                                                                                                                                      | **No** (G-15, audit)                                |
| Banking-match accept                                                                                                                                                                                                                        | **No**, intentionally fast, uses Undo toast (DS-F1) |

Toolbar or row red buttons to demote (**28 outside a Dialog**): `api-keys/list.tsx:75`, `connected-apps/list.tsx:73`, `oauth-clients/list.tsx:75`, `expenses/list.tsx:132`, `fixed-assets/list.tsx:122`, `recurring-invoices/list.tsx:121`, `recurring-journals/list.tsx:123`, `roles/list.tsx:84`, `settings/{branding:449, catalog:213, dimensions:306,732, members:277, payment-terms:269}`, `pay-bills/pending-payments-table.tsx:159,278`, `money-in/payment-detail.tsx:160`, `journal-entry/posted-entry.tsx:296`, `fixed-assets/schedule-view.tsx:83`, `purchases/document-editor.tsx:523,536`, `sales/document-view.tsx:284`, and the discard buttons above.

**Tests pinning behaviour.** Screen tests for each hand-built dialog assert `getByRole('button', { name: … })` for their own confirm labels (e.g. roles.test.tsx:180 asserts a button named `Close`). Keep the confirm labels stable.
**Effort.** M for the seam, M to L for adoption (about 20 hand dialogs to fold in, about 10 new confirms).

---

### SEAM-button (`components/button.tsx`)

**State.** `Button` has `variant` (primary/secondary/ghost/danger) and `size` (sm `h-7 … text-xs`, md `h-9 … text-base`), no `loading`. 465 `<Button` tags; `size="sm"` ×132 (28px high, 12px text; DS-L4 says sm only for dense row actions and ≥24px hit area is met, but compact needs 44px). Hand-rolled pending labels: **103** (`isPending ? '…ing'`).

**Proposed API.**

```ts
export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  readonly variant?: ButtonVariant;
  readonly size?: ButtonSize;
  readonly loading?: boolean; // disables, sets aria-busy, shows spinner, keeps width
  readonly loadingLabel?: string; // optional; default keeps children
}
```

Also: `secondary` border becomes `border-border-control` (DS-C2); `sm` text becomes `text-sm`, with `min-h-[44px] md:min-h-0` for compact (G-17, the `app-shell` pattern); `disabled:opacity-60`. Spinner is a tokenised SVG (`text-current`). The label stays mounted so the width does not jump.
**Files.** `components/button.tsx` only. A hand-rolled spinner needs `animate-spin`, which exists in preflight but not in the cleared theme, so check it emits CSS or define a keyframe in `index.css`.
**Pinned tests.** None for Button. Many screen tests assert pending text such as `Saving…`, so convert the 103 sites only where the test is updated. **Importers:** 158 files / 43 dirs.
**Effort.** S for the primitive, M for the 103-site sweep.

---

### SEAM-field (`components/field.tsx`)

**State.** `Field` takes `error`/`hint`/`className`; `FieldLabel` takes only children (`field.tsx:77`); hint is `text-xs text-text-subtle` (L63), error `text-xs text-danger-text` (L110). `CONTROL_CLASSES` (L117) has no border colour. **Every consumer appends `border-border`** (TextInput `field.tsx:139`, `select.tsx:70`, `combobox.tsx:273`, `line-item-combobox.tsx:231`, `money-input.tsx:108`, and 7 screen sites: `reconciliation/open-session-dialog.tsx:217`, `settings/periods.tsx:556`, `contacts/contact-form.tsx:602`, `money-in/controls.tsx:59`, `dunning/stage-editor.tsx:242,276`, `oauth-clients/register-dialog.tsx:165`, `automations/action-editor.tsx:219`, `banking-match/new-transaction-dialog.tsx:212`). Native `<input>`/`<select>`/`<textarea>` outside `Field`: 16 across 10 files (`oauth-consent.tsx` ×8, the editors' date inputs, etc.). `required` attributes in JSX: 7 (the label shows nothing).

**Proposed API.**

```ts
export interface FieldProps {
  error?: string;
  hint?: string;
  required?: boolean;
  optional?: boolean;
  className?: string;
  children;
}
// FieldLabel renders '*' with <span class="sr-only"> (required)</span>, or ' (optional)'.
// Field passes `required` via context; TextInput/Select/Combobox/MoneyInput set aria-required.
// hint -> text-sm; error -> text-sm; both stay text-text-subtle / text-danger-text.
export const CONTROL_CLASSES = '… border border-border-control …'; // border colour moves INTO the constant
// optional later: blur validation hook <Field onBlurValidate>, and focus-first-invalid helper (DS-F4/F6)
```

Moving the colour into `CONTROL_CLASSES` makes the 12 `border-border` appends redundant (delete them). With Tailwind's class order, `border-border` after `border-border-control` can win, so the appends **must** be removed, not left in.
**Pinned tests.** `components/field.test.tsx` (hint/describedby wiring, 97-line suite) is unaffected by an additive prop; `select.test.tsx`, `combobox.test.tsx`, `money-input.test.tsx` are structural only.
**Call sites.** `Field` 275 usages in 90 files / 37 dirs. Hints: 182 `hint=` props, **19 over 90 chars** (DS-X3) plus 30 `hint={…}` expressions to review.
**Effort.** S for the primitive, M for required markers on about 100 forms and L for the hint copy pass.

---

### SEAM-errors (`api/presentation.ts`)

**State.** `presentApiError` maps 8 codes to `{title, message, recovery}`; `validation_failed` always titles "Check the highlighted fields" (L72) even when no field is wired (W-8/G-19); `unauthenticated` says "Signed out" even on a bad password (G-12); `idempotency_key_conflict` says "This form was submitted twice with different contents" (L106). `ErrorBanner` renders it (245 usages in 124 files). `preconditionOf(error)` extracts `details.precondition` and is hand-called in `settings/support.ts:23` and the 8 `*/refusal.tsx` files.

The server throws `PreconditionFailedError('<code>', msg)` in **123 places with about 60 distinct codes**. The top ones: `account_inactive` ×10, `document_not_approved` ×5, `invite_already_accepted` ×3, `document_void` ×3. The one that blocks first run is `period_missing` (`periods.service.ts:360`), which has `details.precondition = 'period_missing'` and message "No fiscal period covers 2026-11-06…" (raw ISO again).

**Proposed API.**

```ts
// api/error-map.ts
export interface Refusal { readonly message: string | ((ctx: RefusalContext) => string); readonly fixLink?: { label: string; to: string } }
export const PRECONDITION_MESSAGES: Readonly<Record<string, Refusal>>;   // keyed by details.precondition
// presentApiError gains: fixLink?: {label,to}; fieldErrors used to decide the title; unmatched fieldErrors listed in the banner
export interface PresentedError { …existing; readonly fixLink: { label: string; to: string } | null }
```

`ErrorBanner` renders `fixLink` as a router `<Link>` (it can `useNavigate` itself; the `onSignIn` prop is rarely passed, G-19). Seed entries: `period_missing` goes to `/settings#fiscal-periods` ("Create {year}'s periods"; the year comes from the message date or `details`), `period_closed` goes to Settings, `discount_received_account_not_set` and `inventory_shrinkage_account_not_set` go to Settings sections, `no_processor_connected` goes to `/processing`, `contact_is_not_a_vendor` and similar go to `/contacts`. Unknown codes fall back to the server message and are logged (DS-D5 pattern).
**Pinned tests.** 5 test files assert "Check the highlighted fields" / "Signed out" / "Not available to you" copy; `App.test.tsx:190` asserts "Try again".
**Effort.** M (map seeding for the top 15 codes is S; full 60 is M).

---

### SEAM-vocab

**State.** About 38 status/label maps are scattered. The AR/AP status ones: `sales/vocabulary.tsx:62` `STATUS_LABELS`, `purchases/ap-document.ts:362`, `estimates/vocabulary.ts:19`, `purchase-orders/vocabulary.ts:18`, `expenses/vocabulary.ts:11`, plus duplicated tone maps (`purchases/document-editor.tsx:102`, `purchases/mobile-document-view.tsx:36`, `customer-statements.tsx:64`, `pending-payments-table.tsx:15`, `processing/payouts-review.tsx`, `ten99/*`, `work-items/list.tsx:10`). The AR list says "Unpaid" where AP says "Approved" (W-13). Articles: 10 sites build "A {noun}" (`sales.tsx:349`, `estimates.tsx:234`, etc.). Locale slips (cheque, "As at", finalise): 19 string matches.

**Proposed API.**

```ts
// lib/vocab.ts
export type DocumentListStatus = 'draft' | 'unpaid' | 'partly_paid' | 'paid' | 'overdue' | 'void';
export const DOCUMENT_STATUS: Readonly<
  Record<DocumentListStatus, { label: string; tone: PillTone }>
>;
export function documentStatus(
  doc: { status; settlement; dueDate },
  asOf: CalendarDate,
): DocumentListStatus; // AR and AP share
export function withArticle(noun: string): string; // 'an invoice', 'an estimate', 'a bill'
export function roleLabel(code: string): string; // owner -> Owner; unknown -> 'Unknown' (+ log)
export function permissionLabel(code: string): string; // G-9
export function enumLabel(map: Record<string, string>, v: string): string; // DS-D5
```

The per-domain `vocabulary.ts` files keep domain-only labels (frequency, tax mode) and import shared status from here.
**Pinned tests.** Tests that assert `Approved`/`Unpaid` labels in `sales/*.test.tsx`, `purchases/*.test.tsx` (not counted individually; any status rename breaks them).
**Effort.** M.

---

### SEAM-menu

**State.** Nothing exists. Row and toolbar secondary actions are inline `Button`s. **No `@radix-ui/react-dropdown-menu` dependency** (surprise 4). `react-popover` is installed and used by `Combobox`.

**Proposed API.**

```ts
// components/action-menu.tsx
export interface ActionMenuItem {
  readonly label: string;
  readonly onSelect: () => void;
  readonly tone?: 'default' | 'danger';
  readonly disabled?: boolean;
  readonly href?: string;
}
export interface ActionMenuProps {
  readonly label?: string /* default 'More' */;
  readonly items: readonly ActionMenuItem[];
  readonly 'aria-label'?: string;
}
```

Two options:

- **A.** Add `@radix-ui/react-dropdown-menu`. Correct keyboard and typeahead for free; needs a network install and lockfile change.
- **B.** Build on `Popover` with `role="menu"`/`menuitem` and arrow-key roving focus (about 80 lines plus tests).

Danger items open a `ConfirmDialog` (they do not themselves destructive-click). Items need ≥44px rows on compact.
**Tests.** New `action-menu.test.tsx`. **Call sites to adopt:** the 28 outside-dialog danger buttons and the "Print/Send/Void" toolbars on 4 document views (`sales/document-view`, `purchases`, `estimates/detail-view`, `purchase-orders/detail-view`).
**Effort.** M.

---

### SEAM-header

**State.** 46 `<h1>` across screens: 32 at `text-xl font-semibold text-text`, 9 at `text-2xl`, 3 at `text-xl` (no colour), 1 `text-lg`, 1 `text-2xl … capitalize`. DS wants `text-2xl` for page title, `text-xl` for the document title on a detail page. 8 `<h2>` at `text-lg`. Titles are hand-assembled with an action row beside them.

**Proposed API.**

```ts
// components/page-header.tsx
export interface PageHeaderProps {
  readonly title: ReactNode;
  readonly subtitle?: ReactNode;
  readonly actions?: ReactNode;
  readonly level?: 'page' | 'document';
  readonly breadcrumb?: ReactNode;
}
```

`h1` `text-2xl` (page) or `text-xl` (document) with `text-wrap: balance`, `max-w-prose` subtitle, `text-muted`; actions slot right on md+ and under the title on compact. Needs `text-wrap: balance` in the base layer (`index.css`) because Tailwind's `text-balance` is not in the cleared theme (it is a static utility, so it probably works, so verify).
**Effort.** S for the component, M to adopt on 46 pages (stream-sliced).

---

### SEAM-empty

**State.** No component. "No X match" strings: 7; many tables render an inline `<p>`. **Proposed API.**

```ts
// components/empty-state.tsx
export interface EmptyStateProps {
  readonly title: string;
  readonly body?: ReactNode;
  readonly action?: ReactNode;
  readonly filtered?: boolean; /* swaps to 'No X match these filters' + Clear filters */
}
```

`body` is `max-w-prose`. **Effort.** S plus adoption. Pinned tests: the 7 "No … match" assertions.

---

### SEAM-rowlink

**State.** `ResponsiveTable` (`components/responsive-table.tsx:25-46`) is only a `div.overflow-x-auto` wrapper (87 usages in 78 files); it has no row concept. 0 `<tr onClick>` exist. Only the number cell is a link. 3 lists carry an `index + 1` row counter `<td>` (DS-P2 removes it): `sales/document-list.tsx:117`, `purchase-orders/list.tsx:110`, `estimates/list.tsx:114` (all `font-mono`).

**Proposed API (recommend the stretched-link pattern; no `<tr role=link>`).**

```ts
// components/row-link.tsx
export function RowLink({ to, children, 'aria-label'? }): ReactElement;   // <Link className="after:absolute after:inset-0 …"> inside the first cell
export const ROW_CLASSES = 'relative hover:bg-surface-hover focus-within:bg-surface-hover';
```

The `tr` gets `ROW_CLASSES` (`position: relative` on `tr` works in current browsers; verify Safari). Any interactive cell (checkbox, menu) takes `relative z-10`. Keeps table semantics, keyboard focus, middle-click and one tab stop. Card layouts (compact) already navigate through their own link.
**Effort.** S for the component, M to adopt on about 25 list tables.

---

### SEAM-filters

**State.** 34 files render a search or filter row. Summary cards exist in 4 dirs (`sales|purchases|estimates|purchase-orders/summary-cards.tsx`) and are buttons without accessible names (W-9/DS-K3).

**Proposed API.**

```ts
// components/filter-panel.tsx
export interface FilterPanelProps {
  readonly children: ReactNode;
  readonly activeCount?: number;
  readonly defaultOpenOnDesktop?: boolean;
}
```

Uses `lib/use-viewport.ts` (`useIsCompact`). Renders children inline at md+, behind a "Filters (n)" `Button` + disclosure on compact. jsdom note: `use-viewport.test.ts` stubs `matchMedia`; tests that render lists assume desktop (not compact).
**Effort.** S plus adoption on about 20 lists.

---

### Seams not in the brief table (NEW-SEAM)

- **NEW-SEAM: `SEAM-link-out` / error fix links** are covered by SEAM-errors (`fixLink`).
- **NEW-SEAM: `AccountMenu`** (G-6/G-22: show who is signed in and role, theme, sign out) goes in `shell/`. `auth/identity.ts` already holds `CallerIdentity`; check it carries email and display name.
- **NEW-SEAM: `useCollapsedNav` state** (persisted in `localStorage`, wrapped in try/catch like `theme/theme.tsx`).
- **NEW-SEAM: `Card/Section` label primitive** (DS-T2 sentence-case card labels; 71 `uppercase` usages in 12 dirs: sales 18, purchase-orders 17, estimates 17, purchases 9, reports 2, processing 2, journals 2, plus `ten99/run-detail`, `roles`, `settings`, and `shell/app-shell.tsx` `uppercase` section heading). Mechanical removal is enough; no seam needed.

---

### Cross-cutting measurements

| Measurement                                                                                                                             | Count                                                                                                                                                                                                                                                                                                                                                                                                                                |
| --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `font-mono` lines, all                                                                                                                  | 326                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `font-mono` lines with no money term (heuristic)                                                                                        | **134** (est.)                                                                                                                                                                                                                                                                                                                                                                                                                       |
| of those, dates (`issueDate`, `dueDate`, `*.date`, `postedDate`, `periodDate`, `movementDate`, `entryDate`, `inServiceDate`)            | about 60                                                                                                                                                                                                                                                                                                                                                                                                                             |
| of those, codes/refs/ids that DS-T3 also moves to sans (`account.code`, `reference`, `documentNumber`, `period.name`, `dimension.code`) | about 55                                                                                                                                                                                                                                                                                                                                                                                                                             |
| of those, legitimately secret/token-like and exempt (API keys, OAuth client secrets, check numbers)                                     | about 8                                                                                                                                                                                                                                                                                                                                                                                                                              |
| non-money `font-mono` by dir                                                                                                            | purchases 18, sales 17, purchase-orders 12, estimates 11, settings 6, journals 6, reports 5, pay-bills 5, oauth-clients 5, journal-entry 4, fixed-assets 4, bank-import 4, accounts 4, ten99 3, reconciliation 3, quickbooks-import 3, inventory 3, expenses 3, then 1 or 2 elsewhere                                                                                                                                                |
| `text-xs` uses                                                                                                                          | 324 (V-5)                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `text-text-subtle` uses                                                                                                                 | 423                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `uppercase` labels                                                                                                                      | 71                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Decision/acceptance IDs in JSX strings (DS-X1)                                                                                          | 13 (`purchases/document-editor.tsx:500,936,969`, `sales/document-view.tsx:645`, `processing/payout-sync-config.tsx:83`, `fixed-assets/depreciation-accounts-panel.tsx:81`, `money-in/payments.tsx:159`, `api-keys/create-dialog.tsx:86`, `bank-import/mapping-editor.tsx:277`, `banking-match/multi-entry-dialog.tsx:593`, `reports/statement.tsx:142`, `reports/balance-sheet.tsx:243`, `bank-import/preview.tsx:143` is a comment) |
| Sites using `text-amount-negative` (DS-C3)                                                                                              | 11 in 8 files; auto-fixed by re-binding the role                                                                                                                                                                                                                                                                                                                                                                                     |

---

## 2. Shell and nav

### Current state

`shell/nav.ts` `NAV_GROUPS` (L46-205) yields 8 sections, **35 links** for an Owner (6 header-links plus 29 children), always expanded. `NavSection {label, to?, items}` is defined in `shell/app-shell.tsx:42-46`; `NavList` (L87) renders the section title as a link when `to` is set, else an inert uppercase span. `landingPath` (nav.ts:236) picks `/accounts` if visible. `App.tsx:206` redirects `/` to the landing path. The tree is permission-filtered per leaf (D-25), and every route stays mounted (`App.tsx` L204-246: 36 routes).

### Mapping to the audit's T5 shape

| Proposed group | Item (label)                                     | Today                                                                                                                  | Route                                              | Permission                           | Implication                                                                                                                                                              |
| -------------- | ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Home** (new) | Home                                             | none (`/` redirects)                                                                                                   | `/home` (new)                                      | none or `accounts.read` fallback     | `landingPath` returns `/home`. `App.test.tsx:135-177` pins landing `/accounts` and `/reports` (3 tests).                                                                 |
| **Sales**      | Invoices                                         | `Sales` header-link to `/sales`                                                                                        | `/sales` (keep path)                               | `invoices.read`                      | The section title stops being a link; add an explicit child "Invoices". 1 e2e `link 'Sales'` (cash-basis.spec.ts:62).                                                    |
|                | Estimates                                        | `/estimates`                                                                                                           | keep                                               | `estimates.read`                     |                                                                                                                                                                          |
|                | Recurring invoices                               | `/recurring-invoices`                                                                                                  | keep                                               | `invoices.read`                      | e2e `link 'Recurring invoices'` ×1                                                                                                                                       |
|                | Payment reminders                                | `Dunning`                                                                                                              | `/dunning`                                         | `invoices.read`                      | label rename; e2e `link 'Dunning'` ×1                                                                                                                                    |
|                | Customers                                        | `Contacts` header-link                                                                                                 | `/contacts` with role filter                       | `contacts.read`                      | needs a preset: `/customers` route aliasing `ContactsScreen`, or `?role=customer` (the filter is component state today: `contacts.test.tsx:327` selects it via combobox) |
|                | Customer statements                              | under Reports                                                                                                          | `/customer-statements`                             | `reports.read`                       | move group                                                                                                                                                               |
|                | Payments received                                | `Money` (under Banking)                                                                                                | `/money`                                           | `payments_received.read`             | rename plus move (G-5); optional `/payments` alias with redirect                                                                                                         |
| **Purchases**  | Bills                                            | `Purchases` header-link to `/purchases`                                                                                | `/purchases`                                       | `bills.read`                         | add explicit child "Bills". e2e `link 'Purchases', exact` ×1 (bill-capture.spec.ts:169)                                                                                  |
|                | Expenses                                         | `/expenses`                                                                                                            | keep                                               | `expenses.read`                      |                                                                                                                                                                          |
|                | Purchase orders                                  | `/purchase-orders`                                                                                                     | keep                                               | `purchase_orders.read`               |                                                                                                                                                                          |
|                | Bill capture                                     | `/bill-captures`                                                                                                       | keep                                               | `bills.read`                         | e2e ×1                                                                                                                                                                   |
|                | Pay bills                                        | `/pay-bills`                                                                                                           | keep                                               | `pending_payments.read`              |                                                                                                                                                                          |
|                | Payments made                                    | `Disbursements`                                                                                                        | `/disbursements`                                   | `pending_payments.read`              | label rename (G-5)                                                                                                                                                       |
|                | Vendors                                          | `Contacts`                                                                                                             | `/vendors` alias or `?role=vendor`                 | `contacts.read`                      | same preset as Customers                                                                                                                                                 |
| **Banking**    | Bank accounts and matching                       | `Banking` header-link `/banking` (sub-routes hold accounts, import, match, reconcile with no nav entries of their own) | `/banking/*`                                       | `banking.read`                       | explicit child entries for "Match transactions", "Reconcile" need deep links into the tab routes                                                                         |
|                | Bank feeds                                       | `/bank-feeds`                                                                                                          | keep                                               | `banking.read`                       |                                                                                                                                                                          |
|                | Card payments                                    | `Payment processing`                                                                                                   | `/processing`                                      | `processing.read`                    | label rename (G-5)                                                                                                                                                       |
| **Reports**    | Reports                                          | header-link `/reports`                                                                                                 | keep                                               | `reports.read`                       |                                                                                                                                                                          |
|                | Statement packages                               | `/statement-packages`                                                                                                  | keep                                               | `reports.read`                       |                                                                                                                                                                          |
|                | 1099 Center                                      | `/ten99`                                                                                                               | keep                                               | `ten99.read`                         |                                                                                                                                                                          |
| **Accounting** | Chart of accounts                                | `Accounts`                                                                                                             | `/accounts`                                        | `accounts.read`                      | rename                                                                                                                                                                   |
|                | Journal entries                                  | `Journal entry` plus `Journals`                                                                                        | `/journals` (list) plus "New entry" button         | `journals.read`                      | **merge**: `/journal-entry` stays as the editor route (e2e `link 'Journal entry'` ×4: budgets, accountant-and-close, month-of-books ×2)                                  |
|                | Recurring journals                               | `/recurring-journals`                                                                                                  | keep                                               | `recurring_journals.read`            |                                                                                                                                                                          |
|                | Fixed assets, Inventory                          | same                                                                                                                   | keep                                               |                                      |                                                                                                                                                                          |
|                | Budgets                                          | under Reports                                                                                                          | `/budgets`                                         | `budgets.read`                       | move group; e2e `link 'Budgets'` ×1                                                                                                                                      |
|                | Close                                            | none (period close lives in the Settings fiscal-periods card)                                                          | `/settings#fiscal-periods` or a new `/close` route | `orgs.read`                          | a nav entry that is a hash link into the long Settings page (no sub-nav yet)                                                                                             |
| **Settings**   | Company, Team and roles, Accounting setup, Items | one long page `/settings` plus `/roles`                                                                                | `/settings` with section nav (DS-P4 / G-14)        | `orgs.read`, `roles.read`            | Roles moves under Settings; e2e `link 'Settings'` ×11                                                                                                                    |
|                | Import from QuickBooks                           | child of Settings                                                                                                      | keep                                               | `accounts.write`                     | surface in first-run checklist (G-21)                                                                                                                                    |
|                | Integrations                                     | API keys, OAuth clients, Connected apps                                                                                | keep paths                                         | `api_keys.read`, `integrations.read` | collapse into one "Integrations" subgroup                                                                                                                                |
|                | Automation (advanced)                            | Agent proposals, Automations, Work queue                                                                               | keep paths                                         | `agents.review`, `workflows.read`    | e2e: Agent proposals ×2, Automations ×1, Work queue ×2. Hide unless integration exists (G-20)                                                                            |

**Routes and renames implied**

- New: `/home`, `/customers` and `/vendors` (or query params), optional `/payments` alias (301 to `/money`). Everything else is a **label change only**, which keeps URLs, bookmarks and `Navigate` targets stable.
- `landingPath()` changes target to `/home`.
- Sections become collapsible; `NavSection` needs an `id`/`defaultOpen` and the active-section auto-expand logic. Add `aria-expanded` on the section toggle. `NavList` is shared by the sidebar and the drawer, so one change covers both.
- Plan for a second level: the Sales/Purchases heading stops being a link, which changes the `section.to` branch in `NavList` (L94-99).
- `shell/app-shell.test.tsx` (3 tests, uses an inline `NAV` fixture; unaffected unless `NavSection` shape changes). `App.test.tsx` (3 landing tests) needs updating. The e2e specs call `getByRole('link', {name})` for: Settings ×11, Reports ×6, Contacts ×4, Journal entry ×4, Agent proposals ×2, Work queue ×2, and ×1 each for Sales, Purchases (exact), Money, Dunning, Recurring invoices, Budgets, Bill capture, Automations, Statement packages, Import from QuickBooks. Renaming any of those labels breaks the matching spec, and `mobile-smoke.spec.ts:32` drives drawer links by label.

### Home / dashboard: data available today

`openapi.json` operations that already answer the card questions (no server change):

| Card                      | Operation                                                                                                                                           | Fields                                                                     |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Money owed to you         | `GET /v1/invoices/summary` (`invoicesSummary`)                                                                                                      | `asOf, openCount, overdueCount, paidLast30Days, totalOverdue, totalUnpaid` |
| Bills to pay              | `GET /v1/bills/summary` (`billsSummary`)                                                                                                            | same six fields                                                            |
| Estimates / POs           | `GET /v1/estimates/summary`, `GET /v1/purchase-orders/summary`                                                                                      | open/converted/expired counts and values                                   |
| Cash position and runway  | `GET /v1/reports/cash-flow-projection` (`openingCash`, `buckets`)                                                                                   | `asOf, granularity, horizon` params                                        |
| Profit this month         | `GET /v1/reports/profit-and-loss`                                                                                                                   | needs `from`/`to`                                                          |
| Awaiting approval         | `GET /v1/pending-payments?status=`                                                                                                                  | list; count = `pendingPayments.length`                                     |
| Agent proposals to review | `GET /v1/agent-proposals`                                                                                                                           | `items`, paginated                                                         |
| First-run gates           | `GET /v1/fiscal-periods` (empty = no periods), `GET /v1/accounts` (empty = no chart), `GET /v1/bank-accounts?isActive=true` (none = connect a bank) |                                                                            |

**Gap.** There is **no count for unmatched bank lines**. `GET /v1/statement-lines?cleared=false` is cursor-paged (`items, nextCursor`, `limit`) with no total, so the card would show "N+" at best. A proper "N to match" needs a small server addition (`GET /v1/statement-lines/summary` or a `count` field), and a server addition ripples into the wire artifacts (`yarn spec`, `yarn workspace @openbooks/web codegen`) and the route tripwires (`permission-matrix`, `cross-org`, `routes.test.ts`). **Web-only fallback:** show "Match transactions" without a count, or `limit=51` and display "50+".

Home needs: new `screens/home.tsx`, route in `App.tsx`, nav entry, and `landingPath` change. Quick actions (Create invoice / Enter bill / Record payment) link to existing routes; "Record payment" is only useful once S-1 lands.
**Effort.** Nav regroup M; Home L (design), M (build with the data above).

---

## 3. Auth and first run

**What register does today.** `screens/auth.tsx:~150-260`: `RegisterForm` posts `/v1/auth/register` with `{displayName, email, password, org:{name, fiscalYearStartMonth}}` and an explicit comment (L186) that no `chartTemplateId` is sent. After a replay it logs in with a second key. The form has no password hint, no confirm, no required markers. The root `max-w-sm` (L68) is dead (full width, W-15). Submit has no loading state. `create-org.tsx` ("New organization") does fetch `GET /v1/chart-templates` (org-scoped, `create-org.tsx:70`) and sends `chartTemplateId` when the user picks one.

| Finding                                                                                                                                   | Needed change                                                                                                                                                                                                                                                                                                                                                                                                                                            | Web-only or server                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ----------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **W-15 / G-12** full-width form, password rule only after failure, no forgot-password, "Signed out" on bad login                          | `max-w-form` (SEAM-width); add a hint "At least 12 characters"; map `unauthenticated` on `/v1/auth/login` to "Email or password is incorrect" (SEAM-errors context flag); Button `loading`                                                                                                                                                                                                                                                               | **Web-only.** "Forgot password" needs a reset flow and email: **server** (no endpoint exists; `packages/server/src/modules/auth`). Defer or add a mailto/help line.                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| **G-3** starter chart at the moment it matters                                                                                            | The list endpoint is org-scoped, but the id set is static: the shared enum is `CHART_TEMPLATE_IDS` (`packages/shared-types/src/accounts`) and today has exactly one value, `general_small_business`, in `CHART_TEMPLATES` (`modules/accounts/chart-templates.ts:306`). The register API already accepts `org.chartTemplateId` (`transport/routes/auth.ts:132`, applied transactionally by `createOrgIn`/`applyStarterChart`, `orgs.service.ts:129,187`). | **Web-only for one template**: send `chartTemplateId: 'general_small_business'` by default with an "Empty chart instead" toggle. A multi-template picker pre-org would need a public template list (**server**: `chart-templates.ts` routes use `requireOrgScope`). Note the D-23 default is "no chart"; this reverses a documented decision, so record a D-xx.                                                                                                                                                                                                                                                                         |
| **W-5 / OB-240** starter chart then immediately raises a 65-account "not yet classified for cash-basis" warning                           | Classify the template's accounts at apply time                                                                                                                                                                                                                                                                                                                                                                                                           | **Server** (`chart-templates.ts` accounts need `cashBasisRole` set)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| **W-3 / G-2** no fiscal periods, first invoice cannot post                                                                                | Auto-create the current fiscal year at org creation                                                                                                                                                                                                                                                                                                                                                                                                      | **Server.** In `packages/server/src/modules/orgs/orgs.service.ts` `createOrgIn` (after the `applyStarterChart` call at L129), derive a context as `applyStarterChart` does and call `generateFiscalYear` (`modules/periods/periods.service.ts:139`; needs `periods.write`, which the derived Owner context has). `fiscalYearStartMonth` is already collected. D-17 says periods are a prerequisite; this is the sanctioned place. Test fallout: org-creation tests that assert zero periods, and the `schema/tripwire` list if any counts rows. Both `register` and `createOrg` route through `createOrgIn`, so both orgs gain periods. |
| ... plus web safety net                                                                                                                   | When a post fails with `precondition: 'period_missing'`, show **"Create {year}'s periods"** (SEAM-errors `fixLink`); a one-click `POST /v1/fiscal-periods/generate` button in the banner itself is a better fix (`operationId generateFiscalYear`, `transport/routes/periods.ts:77`)                                                                                                                                                                     | **Web-only**, works for existing orgs too                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| **W-4** contact role trap: saves as "Neither", Customer checkbox at the bottom, invoices say "no customers yet" with no link, "A invoice" | `contacts/contact-form.tsx:94-95` defaults `isCustomer:false, isVendor:false` with the checkboxes at the bottom. Change: role picker (Customer / Vendor / Both) near the top, default from the entry point (`initialIsCustomer`/`initialIsVendor` props already exist at L57-58), plus an inline "New customer" in the invoice editor and a link in the empty message (`sales.tsx:349`, `estimates.tsx:234`). `withArticle()` fixes "A invoice".         | **Web-only.** Tests pinned: `contacts.test.tsx:137-138,164-165` assert both boxes start unchecked, and 3 more checkbox tests.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| **G-1** no home                                                                                                                           | See section 2                                                                                                                                                                                                                                                                                                                                                                                                                                            | web-only (count card needs server or "50+")                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| **G-21** QuickBooks import                                                                                                                | first-run checklist card                                                                                                                                                                                                                                                                                                                                                                                                                                 | web-only                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| **G-22** identity not shown                                                                                                               | `auth/identity.ts` `CallerIdentity` plus an `AccountMenu`                                                                                                                                                                                                                                                                                                                                                                                                | web-only; verify identity includes email and name (`GET /v1/auth/me`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| **G-23** permission-denied has no recovery text                                                                                           | `presentation.ts` `no-access` copy: "Ask an organization Owner to change your role"                                                                                                                                                                                                                                                                                                                                                                      | web-only                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

First-run checklist design (Home): 1) company details (branding), 2) chart (starter or QuickBooks), 3) periods (one click if the server change is not made), 4) bank, 5) opening balances. State comes from `fiscal-periods`, `accounts`, `bank-accounts` list calls (all existing).
**Effort.** Web register changes S; server period auto-generation M (touches `orgs.service.ts`, one or two tests, and no wire change); Home checklist M.

---

## 4. Enforcement (DS section 10)

**How the existing plugin is structured** (to copy). `packages/eslint-plugin/src/index.js` exports `{ meta, rules }`. Each rule is a standalone ES module exporting a `RuleModule` object with long header comments citing the roadmap decision. `no-raw-color.js` is the exemplar: `meta.schema` with an `allow` path list, `messages` map, and `create(context)` returning `Literal` and `TemplateElement` visitors; it is not type-aware. Tests are `packages/eslint-plugin/test/<rule>.test.ts` using `RuleTester` under vitest (`new RuleTester({languageOptions:{ecmaVersion:2023,sourceType:'module',parserOptions:{ecmaFeatures:{jsx:true}}}})`). Rules are enabled in the root `eslint.config.js` (e.g. L145 for `no-raw-color`). `no-float-money` is the type-aware exemplar.

| Guard                                           | File to add                                                                                                                                                       | Detection                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Expected false positives                                                                           | Notes                                                                                                                                                                                   |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Token contrast test (DS-C1)**                 | `packages/web/src/styles/tokens.contrast.test.ts` (vitest `web` project; plain node, no DOM)                                                                      | Read `tokens.css`; build a map of `--ob-palette-*` OKLCH triples; resolve each `--ob-color-*` (`var()` chain) separately for the `:root` block and the `:root[data-theme='dark']` block; convert OKLCH to linear sRGB (gamut-clip) and compute WCAG ratio; assert a declared `PAIRS` table (text roles on `surface                                                                                                                                                                                                                                                                                                                      | canvas                                                                                             | surface-sunken                                                                                                                                                                          | surface-selected                                                                                                                                                                                                                                          | _-soft`; `border-control`≥3 on surface/sunken/canvas;`accent-on`on`accent`and`accent-hover`; `danger-on`likewise) against floors. Parse`@theme`too, so an unbound`--color-_`fails. ~80 lines; the session's`contrast.mjs`was not preserved, so rewrite it (my`c.mjs` is the core).                                                                                                                                           | Gamut-clipped colours land on the boundary; use a small epsilon (0.01). Skip `color-mix()` roles (scrim, shadows).                                                            | It will **fail on the DS values as written** (see TOK: dark text-subtle on warning-soft 4.11, light border-control on sunken 2.83), which is the intended value of the guard.                             |
| **Dead-class check (DS-L6)**                    | `scripts/check-dead-classes.mjs` run as part of `yarn lint:tokens` (replace the empty `.github/scripts/check-token-lint.sh`), plus a vitest wrapper for CI parity | Parse `@theme` custom properties from `tokens.css` into namespaces (`color`, `text`, `container`, `radius`, `shadow`, `font-weight`, `breakpoint`, `spacing` multiplier). Walk `packages/web/src/**/*.tsx` (non-test); extract string literals in `className=`, `cx(...)` args and template chunks (reuse the `Literal`/`TemplateElement` visitors idea, ideally as an **ESLint rule** `openbooks/no-dead-class` so editors flag it). Strip variants (`md:`, `hover:`, `aria-invalid:`, `[&…]:`). Validate by prefix: `max-w-*` against container tokens plus the allowed numeric/keyword set (`full`, `none`, `px`, `\d+`, `[…]`); `bg | text                                                                                               | border                                                                                                                                                                                  | ring                                                                                                                                                                                                                                                      | divide                                                                                                                                                                                                                                                                                                                                                                                                                       | fill                                                                                                                                                                          | stroke-_`against`color-_`(and`text-_`against the type scale);`rounded-_`, `shadow-_`, `font-_`. My prototype (`scratchpad/plan/tmp/dead.mjs`) finds the 34 dead max-w uses and nothing else of substance. | Strings that are not classes: route fragments such as `to-match` and `to-match-${bankAccountId}` (`banking-match/matching-screen.tsx:75,112,125`), `border-t-accent` (valid; side-specific colour), and arbitrary values. Restrict scanning to `className`/`cx` contexts and to tokens starting with a known utility prefix. | Run as ESLint rule so it can be disabled per line when truly needed. Lives under the same `packages/web/**/*.{ts,tsx}` block as `no-raw-color`. |
| **`openbooks/no-internal-ids-in-copy` (DS-X1)** | `packages/eslint-plugin/src/rules/no-internal-ids-in-copy.js` plus test                                                                                           | Visitors: `JSXText`, and `Literal`/`TemplateElement` **only when the parent is a `JSXAttribute` value (`hint`, `title`, `description`, `label`, `aria-label`, `placeholder`) or a `JSXExpressionContainer` child**. Regex `\b(D-\d+(-\d+)?                                                                                                                                                                                                                                                                                                                                                                                              | [BE]\d{1,2})\b`and`\((?:D-\d+                                                                      | [BE]\d+)\)`. Skip `JSXExpressionContainer` containing only a comment.                                                                                                                   | Prop strings like `'E1'` used as ids; `B2B`; test names (exclude `*.test.tsx`); words such as "B7" in a part number; JSX comment blocks (parser treats `{/* … */}` as no node, so safe). The `hint="…"` and `description=` props cover the 13 hits found. | Copy `no-raw-color`'s `allow` option for tests. Also covers the plain strings built outside JSX (e.g. `'Approved documents cannot be edited (D-38).'` at `purchases/document-editor.tsx:500` is a variable assigned a string, so also scan `Literal`s that are returned/assigned and end up in JSX: simpler to scan all string `Literal`s in `src/screens/**` and `src/components/**` outside comments, with an allow list). |
| **`openbooks/no-raw-date` (DS-D1)**             | `packages/eslint-plugin/src/rules/no-raw-date.js` (type-aware, like `no-float-money`)                                                                             | Type-aware: a `JSXExpressionContainer` child (or `ConditionalExpression`/`??` arm in a child position) whose expression type is `string` **and** whose property-access name matches the generated date fields (`/(Date                                                                                                                                                                                                                                                                                                                                                                                                                  | On                                                                                                 | At)$/`plus`date`, `asOf`) and the `CalendarDate`alias if one is introduced in`lib/dates.ts`. Exempt: `value=`/`defaultValue=`on`<input type="date">`, `min`/`max`, calls to `formatDate | formatTimestamp                                                                                                                                                                                                                                           | formatDateRange`. Best long-term: make wire dates a branded type in the API layer so the rule keys off the type rather than the name.                                                                                                                                                                                                                                                                                        | Names that match but are not dates (`createdAt` used as sort key, `daysAt…`); `key={…Date}` props (exclude `key`). Estimate 5% noise with name-matching, near 0 with a brand. | Needs `parserOptions.projectService` as the other type-aware rules use. Whole-repo `eslint .` already OOMs (CLAUDE.md), so lint per workspace.                                                            |
| **Browser scanner (DS-K, DS-T)**                | `packages/e2e/tests/ui-scan.spec.ts` plus `support/scan.ts`                                                                                                       | Playwright over a fixed route list in light and dark and at 1440 and 390 widths; `page.evaluate` computes per-element contrast (computed `color` vs the first opaque ancestor background), font-size < 13px for non-metadata text, interactive hit area < 24×24 (<44 on compact), `max-w-*` computed widths, and `outline:none` without replacement. Emits a JSON report rather than failing, until the baseline is clean.                                                                                                                                                                                                              | Text on images/gradients, `sr-only` elements, disabled controls (excluded from contrast per WCAG). | D-26: e2e is "one narrative per milestone, not a suite", so this deserves a deliberate exception or lives as a manual script (`packages/e2e/scripts`).                                  |
| Existing `no-raw-color` / `no-float-money`      | no change                                                                                                                                                         |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |                                                                                                    | `no-raw-color` already forbids hex and colour functions in `packages/web`                                                                                                               |

Order of landing: contrast test and dead-class check first (they gate TOK and SEAM-width), then `no-internal-ids-in-copy` (a 13-site sweep makes it green immediately), then `no-raw-date` with `lib/dates.ts`.

---

## 5. Collision map: files many screens import

Importer counts are from `imp.mjs`, which parses `import … from` statements (barrel `../components` plus direct paths). Nearly everything imports through the barrel `components/index.ts` (**208 files**).

| File / symbol                                                                  | Importers (files / dirs)                                                                                        | Usages             | Change this foundation makes                                                                                                                                                        | Sequencing                                                                                        |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `styles/tokens.css`                                                            | global (every `.tsx` class)                                                                                     | n/a                | TOK values, new roles (`border-control`, `accent-text`), `--container-prose`, dialog 40rem, `amount-negative` rebind                                                                | **First.** Visual-only; no screen edit needed except the follow-ups listed in TOK                 |
| `components/button.tsx` (`Button`)                                             | 158 files / 43 dirs                                                                                             | 465 tags           | `loading`, `border-control`, `text-sm` for sm, `opacity-60`, compact 44px                                                                                                           | Early. Additive prop, low risk                                                                    |
| `components/field.tsx` (`Field`, `FieldLabel`, `TextInput`, `CONTROL_CLASSES`) | `Field` 90 / 37, `FieldLabel` 83 / 37, `TextInput` 64 / 33, `CONTROL_CLASSES` 12 / 9, `useFieldControl` 16 / 12 | 275 `<Field`       | hint/error `text-sm`, `required`, `border-control` moved into `CONTROL_CLASSES`                                                                                                     | Early. The 12 `border-border` appends must be removed **in the same change** or they override     |
| `components/dialog.tsx` (`Dialog`, `DialogContent`)                            | 62 files / 29 dirs (`DialogClose` 49 / 25)                                                                      | 88 `DialogContent` | visible close button (name it "Close dialog", not "Close": `roles.test.tsx:180` and `periods.test.tsx:272,307` use `name:'Close'`), `90dvh`, width via token, error-slot convention | Early. 13 dialogs pass dead `max-w-*` className to delete                                         |
| `components/error-banner.tsx` (`ErrorBanner`)                                  | 124 files / 41 dirs                                                                                             | 245                | `fixLink`, unmatched field errors list, no-op `onSignIn` replaced by internal navigate                                                                                              | Mid; reads from `api/presentation.ts` (SEAM-errors)                                               |
| `components/pill.tsx` (`Pill`)                                                 | 43 files / 24 dirs                                                                                              | 64                 | `accent` tone to `text-accent-text`, status vocabulary                                                                                                                              | Mid; the status vocabulary is the real work                                                       |
| `components/responsive-table.tsx` (`ResponsiveTable`)                          | 78 files / 37 dirs                                                                                              | 87                 | none for the wrapper; `RowLink`/`ROW_CLASSES` are new files adopted per list                                                                                                        | Late; adoption is per-screen                                                                      |
| `components/select.tsx` (`Select`)                                             | 57 / 32                                                                                                         |                    | `border-control` via `CONTROL_CLASSES`                                                                                                                                              | with Field                                                                                        |
| `components/combobox.tsx`                                                      | 43 / 24                                                                                                         |                    | `border-control`                                                                                                                                                                    | with Field                                                                                        |
| `components/money-input.tsx`                                                   | 24 / 19                                                                                                         |                    | `border-control`                                                                                                                                                                    | with Field                                                                                        |
| `components/index.ts` (barrel)                                                 | 208 files                                                                                                       |                    | gains `ConfirmDialog`, `Toast*`, `ActionMenu`, `PageHeader`, `EmptyState`, `FilterPanel`, `RowLink` exports                                                                         | Single-writer file: **only the orchestrator edits it**, otherwise every parallel stream conflicts |
| `shell/nav.ts`                                                                 | `App.tsx` only (+ `landingPath`), pinned by `App.test.tsx` and e2e label clicks                                 |                    | regroup, rename, `/home` landing                                                                                                                                                    | Own stream, before screen streams (renames break e2e)                                             |
| `shell/app-shell.tsx`                                                          | `App.tsx`, `shell/nav.ts` (types), `shell/app-shell.test.tsx`, `mobile-smoke.spec.ts`                           |                    | `<Toaster/>`, collapsible nav, `main` max-w-content, AccountMenu, icon buttons for the ☰ ✕ ☀ ☾ glyphs                                                                              | With nav                                                                                          |
| `api/presentation.ts`                                                          | `components/error-banner.tsx` and 11 `*/refusal.tsx` / `preconditionOf` files                                   |                    | error map                                                                                                                                                                           | Mid                                                                                               |
| `money/format.ts`                                                              | `formatMoney` 60 files / 21 dirs                                                                                |                    | none                                                                                                                                                                                | n/a                                                                                               |
| new `lib/dates.ts`                                                             | replaces 23 local copies in about 20 files                                                                      |                    |                                                                                                                                                                                     | Before the date sweep                                                                             |
| `App.tsx`                                                                      | n/a                                                                                                             |                    | `/home` route                                                                                                                                                                       | orchestrator-only                                                                                 |
| `main.tsx`                                                                     | n/a                                                                                                             |                    | `ToastProvider`                                                                                                                                                                     | orchestrator-only                                                                                 |

**Suggested sequencing for the orchestrator.**

1. Foundation wave 0 (one agent, one tree): `tokens.css`, `lib/dates.ts`, the two guards (contrast test, dead-class rule), and the barrel `index.ts` skeleton exporting stubs. This unblocks the screen streams on stable names.
2. Wave 1 (parallel, disjoint file sets): `Button` + `Field` + `Dialog` primitives; `toast` + `ConfirmDialog` + `ActionMenu`; `PageHeader` + `EmptyState` + `FilterPanel` + `RowLink`; `api/error-map` + `lib/vocab`; shell/nav + Home. These are mostly new files, so they are add-only. Edits to existing primitives (`button.tsx`, `field.tsx`, `dialog.tsx`) are one agent's job.
3. Wave 2: screen streams adopt the seams, disjoint by `screens/<dir>`.

**Tripwires a subagent cannot run (per CLAUDE.md).** The server period change (`orgs.service.ts`) touches org-creation tests; a new statement-lines count route would touch `permission-matrix`, `cross-org`, `routes.test.ts`, `openapi.json` and the web `schema.d.ts`; none of the web-only work above touches those.

---

## 6. Seam table, one line each (call-site counts)

| Seam         | App-wide call sites                                                                                                                                                            | Effort         |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------- |
| TOK          | 423 `text-text-subtle`, 14 `bg-accent`, 33 `text-warning-text`, 88 dialogs, 11 `amount-negative` (auto); 14 `text-accent`, 12 `border-border` appends, 3 `opacity-50` (manual) | S + M          |
| SEAM-width   | 34 dead `max-w-*` (21 page/inline, 13 dialog classNames); 28 `max-w-form` page roots to review                                                                                 | S              |
| SEAM-date    | about 95 direct raw renders (est. 110-130 total), 23 local helper copies, 8 UTC "today" bugs, 18 test assertions                                                               | M              |
| SEAM-toast   | 152 `useMutation` in 53 files (settings 26, sales 8, purchase-orders 6, pay-bills 6, estimates 6)                                                                              | M + L sweep    |
| SEAM-confirm | 54 `variant="danger"` (28 outside dialogs), 20 hand-built confirms, about 10 unconfirmed irreversible actions                                                                  | M to L         |
| SEAM-button  | 465 `<Button`, 103 hand-rolled pending labels, 132 `size="sm"`                                                                                                                 | S + M          |
| SEAM-field   | 275 `<Field` (90 files), 182 `hint=` (19 over 90 chars), 7 `required` attrs, 12 `border-border` appends                                                                        | S + M + L copy |
| SEAM-errors  | 245 `ErrorBanner` (124 files), about 60 server precondition codes, 12 `preconditionOf`/refusal files                                                                           | M              |
| SEAM-vocab   | about 38 label maps, 10 article sites, 19 locale slips                                                                                                                         | M              |
| SEAM-menu    | 28 toolbar/row danger buttons plus 4 document toolbars; **needs a new dependency or a hand-built menu**                                                                        | M              |
| SEAM-header  | 46 `<h1>` (mixed `text-xl`/`text-2xl`)                                                                                                                                         | S + M          |
| SEAM-empty   | 7 "No X match" strings plus untracked inline empties                                                                                                                           | S + M          |
| SEAM-rowlink | 87 `ResponsiveTable` usages; 3 row-counter columns; about 25 list tables                                                                                                       | S + M          |
| SEAM-filters | 34 files with search/filter UI; 4 summary-card sets                                                                                                                            | S + M          |
