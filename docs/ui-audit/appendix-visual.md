# Visual system — tokens, typography, contrast

Token-level audit by a Sonnet subagent on 2026-11-06. V-1 was then verified against the live stylesheet; the browser measurements are in the main audit (T8). Contrast was computed by a hand-written OKLCH→sRGB→WCAG script; the full 262-pair matrix and the scripts are in the session scratchpad, not in the repo. See [the audit](2026-11-ui-audit.md).

Sources: `packages/web/src/styles/tokens.css`, `styles/index.css`, `theme/theme.tsx`, `components/*`, and a class-usage scan of 250 non-test `.tsx` files. Contrast was computed with a hand-written OKLCH to OKLab to linear sRGB to sRGB (gamut-clipped) to WCAG 2.x script: `/private/tmp/claude-501/-Users-ianberryman-Documents-Github-OpenBooks/0ae2731d-fe73-4944-b238-98f649617389/scratchpad/visual/contrast.mjs`. The full 262-pair matrix is in `matrix.txt` in the same folder. Usage counts are per source line, so they are approximate. "Inherited" means no `bg-*` on the same line, i.e. page `surface` or `canvas`. Class counts are textual, so a class built dynamically (for example `cx(... && 'x')`) is counted once per occurrence in source.

Scale facts: root font 16px. `text-xs` is 12px, `text-sm` 13px, `text-base` 14px (also the body size), `text-md` 16px, `text-lg` 18px, `text-xl` 22px, `text-2xl` 28px. The Tailwind theme is wiped with `--*: initial`, so only tokens declared in `@theme` exist.

## Summary of the worst problems

| ID   | Sev    | Problem                                                                                                                                                                                                          | Number                                                                                      |
| ---- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| V-1  | high   | `max-w-*` size utilities (sm/md/xl/2xl/3xl/4xl/prose) generate no CSS because `--*: initial` wiped Tailwind's `--container-*`. Auth form, wide dialogs, prose paragraphs and import screens are not width-capped | ~35 call sites dead; confirmed absent from `dist` CSS                                       |
| V-2  | high   | Input/select/combobox border (`border-border`) is almost invisible                                                                                                                                               | 1.24:1 light, 1.23:1 dark (needs 3:1)                                                       |
| V-3  | high   | `text-text-subtle` is the 2nd most common text colour (423 uses) and fails 4.5:1 on most surfaces                                                                                                                | light 4.05:1 on surface, 3.43 on selected rows; dark 3.45 on selected, 2.72 on warning-soft |
| V-4  | high   | Dark theme primary/danger button text: white on `accent-hover` (hover state)                                                                                                                                     | 2.85:1; resting 4.24:1                                                                      |
| V-5  | medium | 32% of all sized text is 12px; table headers, hints, field errors and pill labels are 12px                                                                                                                       | 324 of 1,006 sized uses                                                                     |
| V-6  | medium | Light-theme warning pill/banner text and accent text on tinted fills under 4.5:1                                                                                                                                 | warning-text on warning-soft 4.39; on selected 4.19                                         |
| V-7  | medium | Dates and table codes set in monospace (~45 date uses)                                                                                                                                                           | readability, not a contrast issue                                                           |
| V-8  | medium | Touch targets: `sm` Button is 28px high, checkboxes are 16px, no touch size override for buttons                                                                                                                 | 28px and 16px vs 44px                                                                       |
| V-9  | medium | Dark `accent`/`danger` as text on tinted soft surfaces under 4.5:1                                                                                                                                               | accent on selected 3.30                                                                     |
| V-10 | medium | `main` has no max width at all, so tables and forms stretch on wide monitors                                                                                                                                     | unbounded                                                                                   |
| V-11 | low    | Red used for non-error states, status colour-only cells                                                                                                                                                          | see section 4                                                                               |
| V-12 | low    | `text-md`/16px is almost unused, so the app is dense: base text is 14px                                                                                                                                          | 8 uses                                                                                      |
| V-13 | low    | Disabled controls use `opacity-50`, which lowers any pair below 3:1                                                                                                                                              |                                                                                             |

## 1. Colour contrast matrix

Token resolution (palette to role), computed values. "Pass" is against 4.5:1 for text. Usage = number of source lines where the pair co-occurs (approximate).

### 1a. Text on surfaces

| Pair (fg on bg)                                          | Light              | Dark                   | Result                     | Usages                                             |
| -------------------------------------------------------- | ------------------ | ---------------------- | -------------------------- | -------------------------------------------------- |
| text on surface                                          | 17.77              | 17.57                  | pass                       | 410 inherited, 13 explicit                         |
| text on canvas                                           | 17.02              | 18.43                  | pass                       | 3                                                  |
| text on surface-hover                                    | 16.15              | 14.30                  | pass                       | 4                                                  |
| text on surface-selected / accent-soft                   | 15.04              | 12.70                  | pass                       | 4 + 8                                              |
| text-muted on surface                                    | 6.16               | 7.62                   | pass                       | 333 inherited, 21 explicit                         |
| text-muted on canvas                                     | 5.90               | 8.00                   | pass                       |                                                    |
| text-muted on surface-sunken                             | 5.60               | 8.00                   | pass                       | 19                                                 |
| text-muted on surface-hover                              | 5.60               | 6.20                   | pass                       | 7                                                  |
| text-muted on surface-selected                           | 5.21               | 5.51                   | pass                       |                                                    |
| text-muted on warning-soft                               | 5.46               | **4.33**               | dark FAIL                  | 0 (not used together)                              |
| **text-subtle on surface**                               | **4.05**           | 4.78                   | light FAIL                 | **413 inherited**                                  |
| **text-subtle on canvas**                                | **3.87**           | 5.01                   | light FAIL                 | (most of the 413)                                  |
| **text-subtle on surface-sunken**                        | **3.68**           | 5.01                   | light FAIL                 | 2 explicit (plus all `TH_CLASSES` in sunken cards) |
| **text-subtle on surface-hover**                         | **3.68**           | **3.89**               | both FAIL                  | table-row hover, every subtle cell                 |
| **text-subtle on surface-selected / accent-soft**        | **3.43**           | **3.45**               | both FAIL                  | selected rows, active nav                          |
| text-subtle on surface-overlay                           | 4.05               | **4.39**               | both FAIL                  | dialogs, popovers (hints, combobox `detail`)       |
| text-subtle on danger-soft / warning-soft / success-soft | 3.41 / 3.59 / 3.52 | 3.39 / **2.72** / 3.13 | FAIL                       | pills of tone `muted` use sunken, not these        |
| text-subtle on surface-sunken as muted Pill              | 3.68               | 5.01                   | light FAIL                 | every `muted` Pill                                 |
| danger-text on surface                                   | 7.32               | 13.44                  | pass                       | 39                                                 |
| danger-text on danger-soft                               | 6.17               | 9.53                   | pass                       | 6 (ErrorBanner, Pill)                              |
| amount-negative on surface                               | 7.32               | 13.44                  | pass                       | 8                                                  |
| success-text on surface                                  | 6.53               | 14.37                  | pass                       | 23                                                 |
| success-text on success-soft                             | 5.68               | 9.42                   | pass                       | 6                                                  |
| warning-text on surface                                  | 4.95               | 14.64                  | pass (light is close)      | 24                                                 |
| **warning-text on warning-soft**                         | **4.39**           | 8.33                   | light FAIL                 | 9                                                  |
| **warning-text on surface-hover**                        | **4.50** (4.496)   | 11.92                  | borderline                 | table rows                                         |
| **warning-text on surface-selected**                     | **4.19**           | 10.59                  | light FAIL                 |                                                    |
| accent (as link/text) on surface                         | 5.67               | 4.56                   | pass                       | 12 inherited                                       |
| accent on canvas                                         | 5.43               | 4.78                   | pass                       |                                                    |
| **accent on surface-hover**                              | 5.15               | **3.71**               | dark FAIL                  |                                                    |
| **accent on surface-selected**                           | 4.80               | **3.30**               | dark FAIL                  |                                                    |
| **accent on warning-soft / danger-soft / success-soft**  | 5.02 / 4.77 / 4.93 | **2.59 / 3.23 / 2.99** | dark FAIL                  |                                                    |
| danger (as text) on surface                              | 5.46               | 4.50 (4.13 on overlay) | pass, borderline in dark   | 1 (`text-danger` once)                             |
| success (as text) on surface                             | 4.66               | 5.61                   | pass                       | 0 direct                                           |
| warning (fill, as text) on surface                       | **2.18**           | 8.89                   | light FAIL if used as text | 0 as text (fine)                                   |

### 1b. Text on solid fills (buttons)

| Pair                                         | Light | Dark     | Result             | Usages                          |
| -------------------------------------------- | ----- | -------- | ------------------ | ------------------------------- |
| accent-on (white) on accent (Button primary) | 5.67  | **4.24** | dark FAIL          | many (`variant="primary"` ~45+) |
| accent-on on accent-hover (hover state)      | 7.65  | **2.85** | dark FAIL (severe) | every primary hover/tap in dark |
| danger-on on danger (Button danger)          | 5.46  | **4.30** | dark FAIL          |                                 |
| danger-on on danger-hover                    | 7.32  | 5.46     | pass               |                                 |
| text on accent-soft (accent Pill)            | 15.04 | 12.70    | pass               |                                 |
| ghost Button: text-muted on surface-hover    | 5.60  | 6.20     | pass               |                                 |

### 1c. UI components and non-text contrast (3:1 needed)

| Element                                                                             | Light                 | Dark     | Result                                                               |
| ----------------------------------------------------------------------------------- | --------------------- | -------- | -------------------------------------------------------------------- |
| **border (cards, default input/select/combobox border `border-border`) vs surface** | **1.24**              | **1.23** | FAIL (both)                                                          |
| border-strong vs surface                                                            | 1.47                  | 2.12     | FAIL, and it is not used on controls                                 |
| border vs canvas                                                                    | 1.18                  | 1.29     | decorative separators: acceptable; for controls: FAIL                |
| focus ring vs surface                                                               | 4.24                  | 6.78     | pass                                                                 |
| focus ring vs canvas                                                                | 4.06                  | 7.11     | pass                                                                 |
| focus ring vs surface-hover                                                         | 3.85                  | 5.51     | pass                                                                 |
| focus ring vs surface-selected                                                      | 3.59                  | 4.90     | pass                                                                 |
| focus ring vs warning-soft                                                          | 3.76                  | 3.85     | pass                                                                 |
| accent (primary fill) vs surface                                                    | 5.67                  | 4.56     | pass                                                                 |
| Secondary Button boundary (`border-border` on `bg-surface`)                         | 1.24                  | 1.23     | FAIL; the button is a text label on white with a near-invisible edge |
| Checkbox `border-border` + `accent-accent`                                          | 1.24 (unchecked edge) | 1.23     | FAIL unchecked state                                                 |

Unreadable pairs with zero real usage were omitted from the actionable list (e.g. white on soft fills).

## 2. Type scale usage

Counts over 250 non-test .tsx files (classes, not pixels of rendered text).

| Class                 | px  | Uses | Share of sized text |
| --------------------- | --- | ---- | ------------------- |
| text-xs               | 12  | 324  | 32.2%               |
| text-sm               | 13  | 481  | 47.8%               |
| text-base             | 14  | 111  | 11.0%               |
| text-md               | 16  | 8    | 0.8%                |
| text-lg               | 18  | 18   | 1.8%                |
| text-xl               | 22  | 46   | 4.6%                |
| text-2xl              | 28  | 18   | 1.8%                |
| arbitrary `text-[..]` | n/a | 0    |                     |

- Sized text at or below 12px: 32% (324 of 1,006). At or below 13px: 80% (805 of 1,006). Unsized text inherits 14px from `body`. 14px is the default, 16px (`text-md`) is essentially unused.
- Note that `text-sm` (13px) is smaller than `text-base` (14px) only by 1px; the scale 12/13/14 is too tight to create hierarchy, so authors compensate with `font-medium`/`semibold` (441 and 178 uses vs 9 `font-normal`).
- `text-xs` where users must read the content (not "secondary"):
  - Field error messages: `FieldError` is `text-xs text-danger-text` (`components/field.tsx:~100`). Every validation error in every form is 12px.
  - Field hints (`components/field.tsx:~65`): `text-xs text-text-subtle` (12px and 4.05:1 light). This is guidance the user needs to fill the form.
  - Table headers: `TH_CLASSES = '... text-xs font-medium text-text-subtle'` (`screens/settings/section.tsx:99`), used by every settings table (12px, 4.05:1).
  - Every `Pill` (status: Paid / Overdue / Draft): `text-xs font-medium` (`components/pill.tsx`).
  - Small Button (`size="sm"`): `text-xs`, used for row actions such as "Try again" (`components/button.tsx`).
  - About 269 of the 324 `text-xs` lines also carry `text-text-subtle`, i.e. 12px AND low-contrast; 23 lines carry `text-danger-text` (errors); 6 in table cells (`<td>`); 28 are monospace; 67 are uppercase labels.
  - Genuinely secondary: caption labels above values ("Issued", "Total", "Customer" uppercase eyebrow labels: 32 + 6 + 6 + 4 + 4... of 71 `uppercase`), footers, timestamps in activity logs.
- Weights: medium 441, semibold 178, normal 9. Medium is the default weight for labels and pills, so there is little weight contrast between body and emphasis (400 vs 500).
- Uppercase: 71 uses of `uppercase`, 67 with `tracking-wide`, almost all the pattern `text-xs font-medium uppercase tracking-wide text-text-subtle` (12px, all-caps, light grey, 4.05:1). This is the single most repeated low-readability combination in the app. The nav section label (`shell/app-shell.tsx:100`) uses the same pattern at `text-sm`.

## 3. Monospace usage

- `font-mono` 326 uses; `tabular-nums` 165 (159 of those on the same line as `font-mono`; 6 are sans + tabular).
- Amounts: ~51 mono lines mention money, via `formatMoney`; they carry `tabular-nums` and `text-right` so amounts align. Good. Mono is redundant with `tabular-nums` here (the system mono already has equal-width digits).
- Dates: ~45 mono lines are dates (`issueDate`, `dueDate`, `expectedDate`, `allocation.date`, report line dates, activity timestamps, journal-entry `entryDate`). These are prose-like tokens and gain nothing from mono; they make list screens look like code. Examples: `screens/sales/document-list.tsx:228`, `screens/purchase-orders/list.tsx:123-124`, `screens/reconciliation/report.tsx:155,172`, `screens/journal-entry.tsx:58`, `screens/purchases/document-list.tsx:129` (mono at `text-base`).
- Codes and numbers: ~44 mono lines (account codes, document numbers, combobox option `detail` at `components/combobox.tsx:325`). Appropriate. Period names (`screens/settings/periods.tsx:337`, `font-mono` on `period.name`) are prose and should not be mono.
- Font stack: `ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas` renders at the same CSS size as sans but looks about 10% larger/wider in a table column; mixed with 13px sans in the same row the baselines and weights look uneven.

## 4. Colour semantics

| Token                             | Meaning in code                            | Notes                                                                  |
| --------------------------------- | ------------------------------------------ | ---------------------------------------------------------------------- |
| accent                            | primary action, links, selected nav, focus | `accent-soft` is also used for the "in progress" Pill                  |
| danger                            | destructive action, errors, overdue        | `danger-text` 45 uses                                                  |
| warning                           | attention/unbalanced/inactive, "part paid" | 33 uses                                                                |
| success                           | settled/paid/balanced/posted               | 29 uses                                                                |
| amount-negative / amount-positive | sign of money                              | positive is plain text (neutral), only negative is red: a sound choice |
| info                              | not defined                                | no info colour exists; accent-soft stands in                           |

Misuse and risks found:

- Overdue is red text only (`screens/sales/document-list.tsx:134,149,228,239`, `document-view.tsx:504`): a red due date with no icon; the mobile view adds the word "Overdue" (`mobile-document-view.tsx:124`) but the desktop table relies on colour plus a Pill elsewhere.
- Reconciliation balance (`reconciliation/balances.tsx:151-162`, `session-list.tsx:132`, `session-detail.tsx:131`): "balanced" green vs "not balanced" amber, same size and weight; the text states which, so this is acceptable, but the amber text is only 4.95:1 light.
- Warning (amber) is used for "Inactive" contact status (`screens/contacts.tsx:251`) as bare text: reads as a problem when it's a neutral state; `neutral`/`muted` Pill would be better.
- Danger for non-destructive: `text-danger-text` used for balance-indicator shortfall (`journal-entry/balance-indicator.tsx:87`) and work-item error lines; these are error states, so acceptable.
- Multiple competing primary buttons on one screen: `sales/document-editor.tsx` has 4 `variant="primary"` buttons (lines 335, 538, 729, 796) and `sales/document-view.tsx` 3 (256, 263, 407); `settings/dimensions.tsx` 4; `settings/periods.tsx` 3. Several are in different states/dialog branches, but where two appear in one visible action bar (Approve vs Allocate) the eye has no single primary.
- The only check for "status by colour only" in lists: Pills carry text labels, so status is not colour-only. Colour-only cases: overdue due dates (desktop list), the reconciliation difference amount, `text-amount-negative` (sign is also shown with a minus in `formatMoney`, so fine).
- Dark theme `accent` as text on tinted fills (see 1a) is a colour-semantics hazard because "selected row" uses `surface-selected` (accent-900) and link text sits on it.

## 5. Spacing, sizing and layout primitives

| Primitive                                   | Value                                                                                       | Source                                                                                                     |
| ------------------------------------------- | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Button `md`                                 | h-9 = 36px, `text-base` 14px, px-3                                                          | `components/button.tsx`                                                                                    |
| Button `sm`                                 | h-7 = **28px**, `text-xs` 12px, px-2                                                        | same; used for theme toggle, hamburger, close, row actions                                                 |
| TextInput / Select trigger / Combobox input | h-9 = 36px (`CONTROL_CLASSES`)                                                              | `components/field.tsx`                                                                                     |
| Input font on touch (`pointer: coarse`)     | 16px (to stop iOS zoom)                                                                     | `styles/index.css`                                                                                         |
| Nav row                                     | `min-h-[44px]` on <md, auto (about 34px) on md+                                             | `shell/app-shell.tsx:~68`                                                                                  |
| Checkbox/radio                              | `size-4` = **16px** with `accent-accent`                                                    | `contacts/contact-form.tsx:581`, `settings/payment-terms.tsx:561`, `roles/role-editor.tsx:258`, and others |
| Header                                      | h-14 = 56px                                                                                 | `app-shell.tsx:~144`                                                                                       |
| Sidebar                                     | w-60 = 240px (md+), drawer w-72 = 288px, max 85vw                                           | `app-shell.tsx`                                                                                            |
| Main content                                | `px-4 py-4` / `md:px-6 md:py-6`; **no max-width**                                           | `app-shell.tsx:~213`                                                                                       |
| Table row                                   | `p-2` + 13-14px text = 36-38px; `TD_CLASSES` py-2 + 20px line = 36px                        | `settings/section.tsx:100`                                                                                 |
| Dialog                                      | `md:max-w-dialog` = 32rem = **512px**, `max-h-[85vh]` (90vh on mobile, anchored top), `p-5` | `components/dialog.tsx`                                                                                    |
| Wide dialogs requesting `max-w-xl/2xl/3xl`  | **stay at 512px** because those classes are dead (V-1)                                      | e.g. `estimate-form.tsx:231`, `template-form.tsx:200`, `automations/form-dialog.tsx:141`                   |
| Popover/select/combobox panel               | `max-h` = available popper height, `overflow-y-auto`                                        | `components/popover.tsx:18`                                                                                |

- Under 24px (WCAG 2.2 SC 2.5.8 AA minimum): checkboxes are 16px. The spec allows a 16px target if spaced so a 24px circle around it does not overlap other targets, which holds for isolated checkboxes but not necessarily for dense checkbox tables (`pay-bills/payable-bills-table.tsx:205`, `money-in/controls.tsx:96`); the label is not always a clickable `<label>` extension. Everything else is at least 28px.
- Under 44px on touch layouts: `sm` Buttons (28px) incl. hamburger, theme toggle, close; `md` Buttons (36px); all inputs (36px); checkboxes (16px). Only nav rows get a 44px floor (the `R` initiative did not extend it to buttons or inputs).
- Max content width: `max-w-content` (80rem) is declared in tokens but used only in one comment (`app-shell.tsx:143` says "fills the screen rather than centring"). So on a 2560px monitor the sidebar is 240px and reports/tables stretch to about 2300px. Forms mostly use `max-w-form` (28 uses, which works because `--container-form` is declared) so they cap at 448px, which is why the single-column forms look fine.

## 6. Focus visibility

- One global rule: `:focus-visible { outline: 2px solid var(--ob-color-focus); outline-offset: 2px; border-radius: var(--ob-radius-sm) }` (`styles/index.css:~35`). Light: `accent-500` (oklch 0.588 0.187 259), dark: `accent-400` (0.685 0.152 259).
- Contrast against adjacent surface: 4.24:1 on light surface, 4.06 on canvas, 3.85 on hover, 3.59 on selected row; 6.78 / 7.11 / 5.51 / 4.90 on dark. All above 3:1: pass in both themes. The 2px width with a 2px offset is clearly visible.
- Caveats: (a) the rule sets `border-radius: var(--ob-radius-sm)` (4px) on every focused element, which squares off the focus shape of rounded-full Pills/buttons with `rounded-md` (6px) or `rounded-lg` (8px) containers and shifts the ring shape from the element's own corner; (b) the outline is applied to the element, but inputs inside `overflow-hidden` wrappers (Select trigger has `overflow-hidden`) will clip the outline's 2px offset on the outer side; (c) a focused input's own border stays `border-border` so there is no inner indication, which is fine as the outline is the indicator. No component overrides `outline-none` without a replacement (checked: no `outline-none` in `components/`).

## 7. Light vs dark parity

- Every role token is defined in both themes (the dark block re-binds the same set). No theme-only tokens.
- Dark is weaker for filled controls: white on accent-500 is 4.24:1 and on `accent-hover` (accent-400) 2.85:1 (V-4); white on danger-500 4.30:1.
- Dark is weaker for accent text on tinted surfaces: 2.59 to 3.30:1 (V-9).
- Dark `text-subtle` is the same palette step as light (neutral-500) but on a dark surface it improves on surface (4.78) and degrades on hover (3.89), selected (3.45), overlay (4.39), warning-soft (2.72).
- Light is weaker for `text-subtle` on every surface (4.05 or less) and for `warning-text` on soft fills.
- Light-mode borders are hard to see (1.2:1); dark borders are the same (1.23). `border-strong` is 2.12 in dark vs 1.47 in light.
- Pill `muted`/`neutral` use `surface-sunken`, which in dark is darker than the surface (neutral-1000 vs 950) so sunken regions read as holes; in light they read as raised wells. Elevation is inverted between themes by design but the shadow roles compensate.
- No high-contrast theme exists even though the architecture anticipates one (`tokens.css` comments).

---

## Findings

### V-1: Size-named max-width utilities are dead; the auth form, wide dialogs, prose and import screens are not width-capped

- Where: `packages/web/src/styles/tokens.css` (`@theme { --*: initial; ... }` declares only `--container-form/dialog/content`); consumers e.g. `screens/auth.tsx:68` (`max-w-sm`), `screens/oauth-consent.tsx:112` (`max-w-md`), `screens/public-invoice.tsx:136` (`max-w-3xl`), `screens/bank-import/bank-import.tsx:212` (`max-w-4xl`), `screens/estimates/estimate-form.tsx:231` and 6 other dialogs (`max-w-2xl/3xl/xl`), 8 `max-w-prose` paragraphs
- Category: layout
- Severity: high
- Effort: S
- Problem: Tailwind v4 builds `max-w-sm|md|lg|xl|2xl|3xl|4xl|xs` from `--container-*`; the theme reset removes them, and `max-w-prose` is also absent from the built CSS. `dist/assets/index-*.css` contains only `max-w-form|content|dialog|40|64|full`. About 35 usages emit no CSS: the sign-in card, OAuth consent and public invoice stretch to the full window, explanatory paragraphs run the full line length (hundreds of characters on a wide monitor), and every "wide" dialog is stuck at the 512px `max-w-dialog` cap (tables inside dialogs are cramped and scroll sideways). There is no build error, so this is silent.
- Suggested fix: add `--container-xs: 20rem; --container-sm: 24rem; --container-md: 28rem; --container-xl: 36rem; --container-2xl: 42rem; --container-3xl: 48rem; --container-4xl: 56rem;` and `--max-width-prose`/a `max-w-prose` token (65ch) to `@theme` in tokens.css (or replace call sites with semantic tokens); make `DialogContent` accept a width prop (`md:max-w-dialog` and a caller's `max-w-3xl` currently both apply, and CSS order, not intent, would pick the winner).

### V-2: Form-control borders are nearly invisible

- Where: `components/field.tsx` `CONTROL_CLASSES` + `border-border` (TextInput, Select trigger, Combobox, MoneyInput); token `--ob-color-border` = neutral-200 (light) / neutral-850 (dark); also Secondary Button and unchecked checkbox
- Category: contrast
- Severity: high
- Effort: S
- Problem: input outline vs white surface is 1.24:1 in light and 1.23:1 in dark (WCAG 1.4.11 asks for 3:1). On a monitor with brightness turned down or in sunlight an empty text field, select or secondary button looks like unbordered text on white.
- Suggested fix: add a role `--ob-color-border-control` bound to a mid neutral (light: `oklch(0.62 0.015 264)` = 3.64:1 vs white; dark: `oklch(0.52 0.017 266)`, check at 3:1 vs neutral-950) and use it in `CONTROL_CLASSES`, secondary Button and checkboxes; keep `border-border` for card/table dividers.

### V-3: `text-subtle` fails 4.5:1 on most surfaces and is used 423 times

- Where: token `--ob-color-text-subtle` (neutral-500, L=0.594 light and dark); consumers: field hints (`field.tsx`), `TH_CLASSES` (`settings/section.tsx:99`), placeholders (`placeholder:text-text-subtle`), uppercase eyebrow labels, `muted` Pill, disabled inputs, activity timestamps, nav section labels
- Category: contrast
- Severity: high
- Effort: S
- Problem: light 4.05:1 on surface, 3.87 on canvas, 3.68 on sunken/hover, 3.43 on selected rows; dark 3.89 on hover, 3.45 on selected, 2.72 on warning-soft. 413 of 423 usages sit on surface or canvas, where it is 12px text (V-5). Placeholder text, table column headings and every hint are affected.
- Suggested fix: light `--ob-color-text-subtle`: neutral at L=0.52 (new step; 5.51 on white, 5.01 on sunken, 4.67 on accent-soft). Dark: L=0.68 (6.71 on neutral-950, 5.46 on hover, 4.85 on accent-900). Keep `text-muted` (600/400) as the step above; check they stay distinguishable (light 0.494 vs 0.52 is too close, so move muted to L=0.45 or collapse the two tokens).

### V-4: Dark theme white-on-accent buttons fail, hover state is 2.85:1

- Where: `tokens.css` dark block: `--ob-color-accent: accent-500`, `--ob-color-accent-hover: accent-400`, `--ob-color-accent-on: neutral-0`; `--ob-color-danger: red-500`; `components/button.tsx` `VARIANT_CLASSES.primary/danger`
- Category: contrast
- Severity: high
- Effort: S
- Problem: primary button label: 4.24:1 at rest, 2.85:1 on hover or press (the hover colour is lighter, so white loses contrast); danger button label 4.30:1. Primary buttons are the most-used buttons (~45 call sites).
- Suggested fix: dark `accent-on` = `neutral-1000` (4.78:1 on accent-500, ~7:1 on accent-400) or make dark accent fill accent-600 (white 5.67) and hover accent-700, using a separate `accent-text` role for links (accent-400/300) so links stay above 4.5:1 on surface. For danger: dark fill red-600 (white 5.46), hover red-700 (7.32).

### V-5: 32% of text is 12px, including errors, hints, table headers and status pills

- Where: `components/field.tsx` (FieldError, hint), `components/pill.tsx`, `components/button.tsx` (`sm`), `settings/section.tsx:99` (`TH_CLASSES`), 324 `text-xs` uses; `tokens.css` `--ob-text-xs: 0.75rem`
- Category: type-size
- Severity: medium
- Effort: M
- Problem: validation errors (the thing a user must act on) are 12px; table headings are 12px in 4.05:1 grey; pills are 12px; with `text-sm` 13px and `text-base` 14px the entire app reads small on a 1080p monitor (80% of sized text is 13px or less).
- Suggested fix: raise `--ob-text-xs` to 0.8125rem (13px), `--ob-text-sm` to 0.875rem (14px), `--ob-text-base` to 0.9375rem (15px) or at least base to 16px for body/inputs; or change FieldError, hints and `TH_CLASSES` to `text-sm`. Keep 12px only for true captions.

### V-6: Warning text on soft fills fails in the light theme

- Where: `--ob-color-warning-text: amber-700` (oklch 0.552 0.114 66) on `warning-soft: amber-100`; used in `sales/vocabulary.tsx:73` (`part_paid` Pill), `settings/section.tsx:61`, `reconciliation/refusal.tsx:63`, `purchases/refusal.tsx:60`, `settings/periods.tsx:521`
- Category: contrast
- Severity: medium
- Effort: S
- Problem: 4.39:1 on warning-soft, 4.19:1 on selected rows, 4.17:1 on danger-soft; on hover 4.50 (borderline). The text is 12px in the Pill case.
- Suggested fix: set light `warning-text` to oklch L=0.46 (6.5:1 on amber-100); dark is fine (8.33).

### V-7: Dates and period names set in monospace

- Where: ~45 lines, e.g. `sales/document-list.tsx:228`, `purchases/document-list.tsx:129` (`font-mono text-base`), `purchase-orders/list.tsx:123-124`, `reconciliation/report.tsx:155,172`, `settings/periods.tsx:337`, `journal-entry.tsx:58`, mobile document views (8 files)
- Category: type-style
- Severity: medium
- Effort: S
- Problem: ISO dates in a code font in 40+ places make the app look like a log viewer, are wider than sans digits, and mix visually with sans labels in the same row. Dates do not need monospace; `tabular-nums` aligns them.
- Suggested fix: replace `font-mono` with `tabular-nums` on date cells and `period.name`; keep `font-mono` for account codes and document numbers. Also drop `font-mono` from money (use `tabular-nums` only) to match.

### V-8: Touch targets: `sm` Buttons are 28px, controls 36px, checkboxes 16px

- Where: `components/button.tsx` (`h-7`/`h-9`), `field.tsx` `CONTROL_CLASSES` (`h-9`), checkboxes (`size-4`) in `contacts/contact-form.tsx:581`, `settings/payment-terms.tsx:561`, `roles/role-editor.tsx:258`, `pay-bills/payable-bills-table.tsx:205`, `money-in/controls.tsx:96`
- Category: sizing
- Severity: medium
- Effort: M
- Problem: only nav rows have a 44px floor (`app-shell.tsx:68`). The hamburger, theme toggle, close button and row actions are 28px; inputs and `md` Buttons are 36px; checkboxes are 16px. All pass 24px (WCAG 2.2 AA) except the checkboxes' strict reading, but miss 44px on phones.
- Suggested fix: add `pointer-coarse:` variants (or the existing `@media (pointer: coarse)` block in index.css): `min-h-11` for Button/controls, `size-6` checkboxes with label-wide hit area; make `ghost sm` icon buttons `size-11` on compact.

### V-9: Dark theme accent/danger text on tinted and hover surfaces fails

- Where: dark `--ob-color-accent` (accent-500) as link text on `surface-hover`, `surface-selected` (accent-900), `*-soft` fills
- Category: contrast
- Severity: medium
- Effort: S
- Problem: accent text is 3.71:1 on hover rows, 3.30:1 on selected rows, 2.59:1 on warning-soft; 12 inherited usages plus links inside selected nav/rows.
- Suggested fix: introduce `--ob-color-accent-text` (light accent-600, dark accent-300 `oklch(0.786 0.104 258)`, ~8:1 on neutral-950 and ~5.5 on accent-900) and use it for all text-coloured accent.

### V-10: No content max-width on wide screens

- Where: `shell/app-shell.tsx:~213` (`<main className="min-w-0 flex-1 ... px-4 md:px-6">`), comment at line 143; `max-w-content` unused
- Category: layout
- Severity: medium
- Effort: S
- Problem: reports, ledgers and list tables stretch to the full window (about 2300px at 2560 wide); line length for hints, descriptions and tables becomes uncomfortable, and amount columns end up far from their labels.
- Suggested fix: wrap screens in `mx-auto w-full max-w-content` (80rem = 1280px; or 96rem for report tables) unless a screen opts into full width.

### V-11: Status shown by colour alone in a few places, warning used for neutral state

- Where: `sales/document-list.tsx:134,149,228` (overdue due date red only on desktop), `contacts.tsx:251` (`text-warning-text` "Inactive")
- Category: colour-semantics
- Severity: low
- Effort: S
- Problem: Red date with no icon or word; amber for inactive suggests a problem.
- Suggested fix: add "Overdue" Pill or icon next to the date; use `muted` Pill for Inactive.

### V-12: Type scale too compressed; 16px barely used

- Where: `tokens.css` `--ob-text-*` (12/13/14/16/18/22/28), `text-md` 8 uses, `text-base` 14px is body and control size
- Category: type-size
- Severity: low
- Effort: M
- Problem: 12, 13 and 14px differ by one pixel each, so hierarchy is carried by weight (medium 441 uses) and colour; inputs are 14px on desktop (16px only on coarse pointers).
- Suggested fix: widen steps to 12/14/16/18/22/28 and map body to 14-15, labels 14, headings 18+.

### V-13: Disabled state uses opacity-50 over already-light text

- Where: `components/button.tsx` (`disabled:opacity-50`), `field.tsx` disabled text `text-text-subtle` on `surface-sunken` (3.68:1 light)
- Category: contrast
- Severity: low
- Effort: S
- Problem: a disabled primary button in light is about 2.6:1 label contrast; acceptable by WCAG (disabled exempt) but users cannot read why an action is unavailable.
- Suggested fix: use explicit disabled tokens (e.g. `text-text-muted` on `surface-sunken`) instead of opacity, and show the reason in a hint.

### V-14: Focus outline radius override and clipping

- Where: `styles/index.css` `:focus-visible { border-radius: var(--ob-radius-sm) }`; `components/select.tsx` trigger `overflow-hidden`
- Category: focus
- Severity: low
- Effort: S
- Problem: ring is high-contrast (4.2:1 light / 6.8:1 dark) but forces a 4px radius onto rounded-full Pills and 6-8px controls, and `overflow-hidden` on the Select trigger can clip the outer edge of an outline placed with `outline-offset`.
- Suggested fix: drop the `border-radius` line (outline follows element radius in modern browsers) and use `outline-offset: -2px` or `ring-inset` on controls inside `overflow-hidden` wrappers.

### V-15: No info colour and no high-contrast theme

- Where: `tokens.css` (no `info` role), `theme/theme.tsx` (light/dark only)
- Category: theme-parity
- Severity: low
- Effort: M
- Problem: accent-soft is reused for informational notices, so "in progress", "selected" and "info" look identical; there is no high-contrast option although the token layer is designed for one.
- Suggested fix: add `info` role, and a `[data-theme='contrast']` block re-binding border, text-subtle and focus.

### V-16: Table rows are fairly dense, header and cells small

- Where: `settings/section.tsx:99-100` (`px-2 py-2`, 12px header, 13px body), `p-2` tables elsewhere
- Category: sizing
- Severity: low
- Effort: S
- Problem: row height is 36-38px with 13px text; compact but fine on desktop. The issue is size (V-5), not row height. On compact viewport the top 61 tables scroll sideways inside `ResponsiveTable` (focusable region) rather than reflow, except the money tables that have card layouts.
- Suggested fix: no change to heights; apply V-5; make `ResponsiveTable` cards the default for tables with more than 5 columns.

## Counts by severity

- High: 4 (V-1, V-2, V-3, V-4)
- Medium: 6 (V-5, V-6, V-7, V-8, V-9, V-10)
- Low: 6 (V-11, V-12, V-13, V-14, V-15, V-16)
