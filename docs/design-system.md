# OpenBooks design system

**Status:** adopted 2026-11-06 ("Option A: compact, fixed"). This is the standard for every
screen in `packages/web`. Implementation is tracked as **Initiative UX** in `ROADMAP.md`.
Until UX lands, the code does not yet match everything here; where it differs, this document
wins for new and changed UI.

**Why it exists:** the 2026-11 usability audit (`docs/ui-audit/`) found text that was too
small and too faint, nearly invisible form fields, a width bug that silently disabled most
`max-w-*` classes, no shared feedback pattern, and roadmap jargon in user-facing copy. Most of
these came from the absence of one written standard, not from any single screen. The visual
choice was made from a side-by-side comparison
([visual-options.html](ui-audit/visual-options.html)).

Rules carry IDs (`DS-C3`) so that reviews, tickets and lint messages can cite them.

**Where it lives in code:** `packages/web/src/styles/tokens.css` (tokens, the only source of
values), `packages/web/src/components/` (the primitives that apply them), and the formatters
in `packages/web/src/money/` and `packages/web/src/lib/`. A screen composes primitives. It
does not restyle them.

---

## 1. Principles

1. **Readable first, dense second.** Bookkeepers scan long tables, so the scale stays compact
   (14px body). But nothing a user must read falls below 13px or below contrast AA.
2. **One obvious next step.** Each view has one primary action, and every document page offers
   the action its state calls for (record a payment on an unpaid invoice, pay an approved bill).
3. **Say what happened.** Every action that changes data confirms success, shows that it is
   pending, and explains a failure where the user is looking.
4. **The UI speaks the user's language, not the spec's.** No decision IDs, no internal
   identifiers, no ledger theory in field hints.
5. **Tokens only.** Every value comes from `tokens.css`. A class with no token behind it produces
   no CSS ([D-24]), so a dead class is a bug that a check must catch (DS-L6).

---

## 2. Colour (DS-C)

Roles, not hues. Components name a role (`text-subtle`, `border-control`, `danger`). Themes bind
roles to palette steps. Contrast floors are **requirements in both themes**. The light theme is
the reference for verification, because it is the weaker of the two.

| Role                           | Light (Option A)                          | Dark (Option A)                         | Floor                                     | Used for                                                   |
| ------------------------------ | ----------------------------------------- | --------------------------------------- | ----------------------------------------- | ---------------------------------------------------------- |
| `text`                         | neutral-900                               | neutral-100                             | 7:1                                       | Body, values, table cells                                  |
| `text-muted`                   | **`oklch(0.40 0.018 265)`** (was 0.494)   | **`oklch(0.80 0.015 264)`** (was 0.714) | 7:1 on every surface                      | Secondary text, card labels, subtitles, help paragraphs    |
| `text-subtle`                  | **`oklch(0.52 0.018 264)`** (was 0.594)   | **`oklch(0.67 0.016 264)`** (was 0.594) | **4.5:1 on surface, sunken and selected** | Column headers, hints, placeholders, metadata              |
| `border`                       | neutral-200                               | neutral-850                             | none (decorative)                         | Card edges, row dividers                                   |
| **`border-control`** (new)     | **`oklch(0.62 0.015 264)`**               | **`oklch(0.52 0.016 266)`**             | **3:1**                                   | Inputs, selects, comboboxes, checkboxes, secondary buttons |
| `accent` / `accent-hover` fill | accent-600 / 700                          | **accent-600 / 700** (was 500 / 400)    | `accent-on` 4.5:1 at rest and hover       | Primary buttons, selected nav                              |
| `danger` / `danger-hover` fill | red-600 / 700                             | **red-600 / 700** (was 500 / 600)       | `danger-on` 4.5:1                         | Destructive confirm button only (DS-A3)                    |
| `warning-text`                 | **`oklch(0.50 0.11 66)`** (was amber-700) | amber-200                               | 4.5:1 on `warning-soft`                   | Warning banners and pills                                  |
| **`accent-text`** (new)        | accent-700                                | accent-300                              | 4.5:1 on surface, soft and selected       | Links, selected tab and nav text, "Unpaid" pill text       |
| `danger-text` / `success-text` | red-700 / green-700                       | red-200 / green-200                     | 4.5:1 on its soft fill and surface        | Use the `*-text` role, never the fill role, for text       |

- **DS-C1** Text roles meet their floor on every surface they sit on: `surface`, `canvas`,
  `surface-sunken`, `surface-selected` and the soft fills. A contrast test computes every
  declared pair from `tokens.css` and fails the build below the floor (see §10).
- **DS-C2** Form controls use `border-control`, never `border`. Decorative dividers keep `border`.
- **Measured floors (2026-11-06, refined after the comparison page):** text 17.8 / 17.6:1; `text-muted` 9.2 / 10.4:1; `text-subtle` 5.5 / 6.5:1 on the surface and ≥4.67:1 on selected rows in both themes; `border-control` ≥3.3:1 light and ≥3.2:1 dark on every surface, sunken and overlay included (light / dark). The three text steps stay clearly apart; Option A’s first-draft values let `muted` and `subtle` merge (6.2 vs 5.5) and missed the control floor on sunken (2.8). **On a soft status fill** (`warning-soft`, `danger-soft`, `success-soft`), text uses `text` or that status’s `*-text` role, never `text-subtle`.
- **Tailwind names:** roles map to `--color-*` theme variables, so the class is the role name after the utility prefix. The control border is declared `--color-control` and used as `border-control`. The link role is declared `--color-accent-text` and used as `text-accent-text`, following `text-danger-text`.
- **DS-C3** Colour encodes **meaning, not sign**. Red means overdue, error or destructive. A
  negative number is shown with a minus sign in the normal text colour. A report does not paint
  amounts red or green by sign.
- **DS-C4** Status is never colour alone: every pill or chip carries a word.
- **DS-C5** Disabled controls use `opacity-60` at most, and never on text that is already `subtle`.
- **DS-C6** Every role is defined in both themes. A component never sets a colour inside a
  theme selector.

## 3. Typography (DS-T)

System sans (`--ob-font-sans`) for everything except money. Scale (unchanged values, now with
rules about what each step is for):

| Token       | Size | Line | Use — and only this                                                                                                  |
| ----------- | ---- | ---- | -------------------------------------------------------------------------------------------------------------------- |
| `text-xs`   | 12px | 16px | Column headers, pills and badges, breadcrumbs, timestamps in metadata rows. **Never** hints, errors, values or body. |
| `text-sm`   | 13px | 20px | Field labels, **field hints**, **field errors**, card labels, subtitles, secondary cell text, small buttons          |
| `text-base` | 14px | 22px | Body, table cells, inputs, buttons, help paragraphs                                                                  |
| `text-md`   | 16px | 24px | Dialog titles, emphasised values in a form                                                                           |
| `text-lg`   | 18px | 26px | Section headings within a page                                                                                       |
| `text-xl`   | 22px | 30px | Document title on a detail page ("Invoice #7 · Summit Outfitters")                                                   |
| `text-2xl`  | 28px | 34px | Page title; headline figures in summary cards and on balance blocks                                                  |

- **DS-T1** Hints and errors are `text-sm` (13px). This is the change from today's 12px.
- **DS-T2** Card and section labels use sentence case (`text-sm text-muted font-medium`). No
  `uppercase tracking-*` labels.
- **DS-T3** **Monospace is for money only:** amounts in tables, totals and inputs, via
  `--ob-font-mono` with `tabular-nums`. This keeps the existing rationale: a mis-keyed magnitude
  changes the width. Dates, document numbers, account codes and period names use the sans with
  `tabular-nums`. Exception: secrets and tokens shown for copying (API keys).
- **DS-T4** Weights: 400 body, 500 labels and buttons, 600 titles and headline figures. Nothing
  bolder.
- **DS-T5** Headings use `text-wrap: balance`. Running text is capped at `max-w-prose` (DS-L3).

## 4. Layout and sizing (DS-L)

Widths are a **closed set of semantic tokens**. Tailwind's size-named widths (`max-w-sm` …
`max-w-7xl`, `max-w-prose`) do not exist in this app ([D-24]) and must not be used.

| Token           | Value                         | Use                                                                       |
| --------------- | ----------------------------- | ------------------------------------------------------------------------- |
| `max-w-form`    | 28rem (448px)                 | Single-column forms, the sign-in and register card, narrow settings forms |
| `max-w-dialog`  | **40rem (640px)** (was 32rem) | Every dialog; two-column field grids inside it                            |
| `max-w-prose`   | **65ch** (new)                | Help paragraphs, page subtitles, empty-state text, explanations           |
| `max-w-content` | 80rem (1280px)                | The `main` column on every page                                           |

- **DS-L1** `main` is capped at `max-w-content`, centred on wide screens.
- **DS-L2** Dialogs are `max-w-dialog`. A dialog that scrolls at a 900px-tall viewport is too
  long: move secondary fields behind a disclosure, or make it a page.
- **DS-L3** Any paragraph longer than one line is `max-w-prose`.
- **DS-L4** Control heights: `md` 36px (inputs, selects, buttons), `sm` 28px (dense table-row
  actions only). Every interactive element has a **≥24×24px hit area** (WCAG 2.2). Below `md`
  (compact), primary controls are ≥44px tall, as Initiative R already does for nav rows.
- **DS-L5** Checkboxes and radios are drawn at 16px but take their hit area from the label
  (whole label clickable, ≥24px tall).
- **DS-L6** A class must produce CSS. A check fails the build on any `max-w-*`, `w-*` or `text-*`
  class with no declared token behind it (§10).

**Page anatomy (DS-P).**

- **DS-P1** Page header: title (`text-2xl`), an optional one-line subtitle (`text-muted`,
  `max-w-prose`), and the **one** primary action on the right. On compact screens the action
  goes under the title.
- **DS-P2** Lists: optional summary cards, then search and filters, then the table. **Every row
  opens its record when clicked anywhere** (not only the number cell). **No row-counter column.**
  Filters collapse behind a "Filters" button on compact screens, on every list.
- **DS-P6** A list that can outgrow a page is sorted by its column headings (`SortHeader`) and paged
  with `Pager`, with the count and total of everything that matches, not of the page. The server does
  the sorting unless it already sends the whole list. Rows that can be acted on together get
  checkboxes and a bar that sticks to the top while scrolling; the bar holds the view's primary.
- **DS-P7** Use a side panel (`DialogContent placement="side"`) to act on things picked from a list
  that should stay in view. Anything else is an ordinary dialog.
- **DS-P3** Detail pages lead with what the user needs to act: title + one status pill + the
  balance or amount, then the state-appropriate primary action, then the document body. Status
  appears **once**.
- **DS-P4** Settings and other long pages get in-page section navigation. No single section is
  longer than a screen by default; long tables (such as fiscal periods) collapse to the current
  year.
- **DS-P5** Empty states say what the thing is and offer the action that creates the first one.
  "No X match these filters" appears **only** when a filter is active.

**Charts (DS-G).** A chart earns its place when the shape says something the number cannot: a
trend, a gap, a distribution. Otherwise show the number.

- **DS-G1** Every chart card has a title, the **one figure** that matters, a line saying what it
  is, the chart, and a link to the full report. The report is the chart's table view, so nothing is
  readable only by colour or hover.
- **DS-G2** Colours are the `chart-*` roles, never `accent` or a status role. `chart-1` is the
  first series (income, cash, not yet due), `chart-2` the second (expenses), and `chart-late` is
  overdue money only. Each is ≥3:1 on the surface in both themes, and 1 and 2 are far enough
  apart for every common colour-blindness. A third series needs a measured colour, not a guess.
- **DS-G3** Text in and around a chart uses text roles, never a series colour. Two or more series
  get a legend; one series does not.
- **DS-G4** One y-axis, always including zero. Ticks are round and compact (`$4K`); every other
  amount is exact. A partial period says so in its label ("Nov 1–6").
- **DS-G5** A chart is drawn at its real pixel width, not scaled, so its 12px labels stay 12px on a
  phone. Hovering or tapping shows exact amounts.
- **DS-G6** State what a projection leaves out, on the card. With nothing to plot, say so in a
  sentence; never draw an empty axis.
- **DS-G7** Chart components live in `components/charts/`, are plain SVG, and add no dependency.

## 5. Actions (DS-A)

- **DS-A1** **One primary button per view.** Other actions are `secondary`, or live in a "More"
  menu.
- **DS-A2** The primary action follows the document's state: draft → Approve; unpaid invoice →
  Record payment; approved bill → Pay; overdue → Send reminder (secondary).
- **DS-A3** The `danger` variant appears **only inside a confirmation dialog**. Toolbars put
  Void, Delete, Revoke and Deactivate in the "More" menu or as a `secondary` button. A red button
  is never beside a primary one.
- **DS-A4** Labels are verbs that state the outcome ("Approve and post", "Record payment"),
  never "Submit".

## 6. Feedback (DS-F)

- **DS-F1** **Every mutation confirms success**, with a toast from the shared toast system,
  or by navigating to the result. A reversible action's toast offers **Undo** (unmatch,
  un-apply, deactivate).
- **DS-F2** **Every mutation shows that it is pending**: the triggering button takes the
  `Button loading` state, which disables it. A keyboard shortcut that triggers a mutation is
  ignored while one is in flight. Idempotency keys stay stable per intent while pending.
- **DS-F3** **Irreversible actions confirm first** with the shared `ConfirmDialog`: post or
  approve, void, finalise a reconciliation, revoke, delete, close a period, issue a payment.
  The dialog states the consequence in one sentence and names the object and the amount
  ("Void invoice #7 for $4,200.00? This can't be undone; a reversing entry is posted.").
- **DS-F4** **Errors appear where the user is looking.** An error raised from inside a dialog
  renders inside that dialog. Field errors sit under their field, and the first invalid field
  takes focus. A summary banner says "Check the highlighted fields" **only** when a field is
  highlighted.
- **DS-F5** Server error codes never reach the user raw. The central error-to-message map
  translates every refusal into what happened and how to fix it, with a link to the fix where
  one exists (for example, no fiscal period → "Create 2026's periods" in Settings).
- **DS-F6** Forms mark required fields (a `*` with an accessible "required" label) and validate
  on blur as well as on submit.

## 7. Data formatting (DS-D)

- **DS-D1** **Dates:** one formatter, `formatDate`, in `packages/web/src/lib/`. The default
  style is **"Oct 5, 2026"**; date ranges read "Oct 1 – Oct 31, 2026"; timestamps read "Oct 5,
  2026, 3:42 PM" in the user's local time. Raw ISO never renders, except in exports and inside
  `<input type="date">`. "Today" is computed in the user's time zone, not UTC.
- **DS-D2** **Money:** `formatMoney` for display, `formatMinorUnits` only inside editable inputs
  (existing rule). Monospace, `tabular-nums`, right-aligned in columns (DS-T3).
- **DS-D3** **Relative state** where it helps a decision: "Overdue 32 days", "Due in 5 days".
- **DS-D4** **Addresses** render as a postal block: street, then "City, ST 99201", then country
  only when it differs from the organisation's. Never one field per line.
- **DS-D5** **Identifiers never render**: UUIDs, snake_case enum values, permission keys
  (`journals.write`) and role slugs. Each has a human label from a vocabulary map; an
  unknown value shows "Unknown" and is logged.

## 8. Words (DS-X)

- **DS-X1** No roadmap, decision or acceptance IDs in the UI (`D-38`, `(B7)`, `E1`). A test
  scans JSX text and string props for `\b[DBE]-?\d+\b` (§10).
- **DS-X2** Plain US English. "Check", not "cheque"; "As of", not "As at"; "finalize". Sentence
  case everywhere.
- **DS-X3** A field hint is **one line** (≤ ~90 characters) and says what to enter, not why
  the ledger needs it. Longer explanation goes behind a "?" popover or in the docs.
- **DS-X4** Name things by what users recognise: Invoices and Bills (never a heading that only
  says "Sales" or "Purchases"), Payments (not "Money"), Customers and Vendors (alongside
  Contacts), Journal entries.
- **DS-X5** One status vocabulary for AR and AP: **Draft · Unpaid · Partly paid · Paid ·
  Overdue · Void**. "Approved" is a verb on the button, not a list status.
- **DS-X6** Articles and plurals come from the shared vocabulary helpers, never from
  `'A ' + noun` ("an invoice", "an estimate").
- **DS-X7** Errors say what went wrong and what to do, with no apology and no code.

## 9. Accessibility floor (DS-K)

- **DS-K1** Contrast per DS-C1, checked in both themes.
- **DS-K2** A visible focus ring on every interactive element (the existing `focus` role passes:
  ≥3.6:1 light, ≥4.8:1 dark). Never `outline: none` without a replacement.
- **DS-K3** Icon-only buttons have an `aria-label`. Summary cards that filter are buttons with a name.
- **DS-K4** Dialogs: a visible close button, Esc closes, focus is trapped and returned (the
  Radix base already provides this).
- **DS-K5** Hit areas per DS-L4 and DS-L5.

## 10. Enforcement

Rules that a machine can check are checked; the rest are review rules. These guards are part
of Initiative UX:

| Guard                                                                                   | Catches         |
| --------------------------------------------------------------------------------------- | --------------- |
| Token contrast test: every declared role pair in both themes ≥ its floor                | DS-C1           |
| Dead-class check: Tailwind classes in `src/**/*.tsx` with no declared token             | DS-L6 (and V-1) |
| `openbooks/no-internal-ids-in-copy`: decision and acceptance IDs in JSX text and props  | DS-X1           |
| `openbooks/no-raw-date`: rendering an ISO date string without `formatDate`              | DS-D1           |
| Existing `openbooks/no-raw-color`, `no-float-money`                                     | DS-C, DS-D2     |
| The browser scanner from the audit (contrast, sizes, targets per page), re-run per wave | DS-K, DS-T      |

[D-24]: ../ROADMAP.md
