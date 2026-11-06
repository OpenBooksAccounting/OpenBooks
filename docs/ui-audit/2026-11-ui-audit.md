# UI usability audit — November 2026

**Date:** 2026-11-06 · **Build:** `develop` @ `bd21a9c`, running in the local Compose stack (`:8089`)
**Status:** findings only — nothing here has been changed. This is the working document for
deciding what to fix and in what order.

> **Status, 2026-11-06 (end of day): addressed by Initiative UX, now BUILT** (`ROADMAP.md`, OB-257…OB-292, 34 commits `47adaef`…`0cfca4e`).
>
> - **All T0 bugs are fixed:** W-1, W-2, B-1, B-2 and B-3.
> - **Every theme T1–T8 is implemented** against `docs/design-system.md`.
> - **Re-measuring with this audit's own scanner** gives 0 contrast failures on every page in both themes, against 19–73 per page in light before. Field borders went from 1.24:1 to at least 3.49:1. Text at 12px or smaller went from 12–47% of each page to 0–7%.
> - **Gate:** green at 3,408 tests, and all 18 e2e narratives pass.
>
> Findings not closed are listed in the roadmap as **OB-293** (server gaps the UI now routes around: estimate statuses, stopped vs paused, public-invoice status, contact search, dunning send-now, PO cancel and others) and **OB-294** (polish and defects found during the build). Everything below is the original audit, kept as written.

## How this was done

| Pass                                | Who                 | Coverage                                                                                                             | Confidence                                                                                                         |
| ----------------------------------- | ------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Browser walkthrough, desktop 1440px | orchestrator (Opus) | first run in a brand-new org; then a seeded org: invoices, record payment, bank match, bills, P&L                    | **verified** — each `W-` finding was reproduced on screen                                                          |
| Browser walkthrough, phone 375px    | orchestrator        | invoice list and detail, Money, Reports                                                                              | verified                                                                                                           |
| Code sweep, 4 areas in parallel     | Sonnet subagents    | every screen under `packages/web/src` (sales/AR, purchases/AP, banking/ledger/reports, shell/settings/admin)         | **code-read**. Items marked "(verify in browser)" are unconfirmed. Cross-checked items are listed under each theme |
| Demo data                           | Sonnet subagent     | a seed script over the API: 1 org, 19 invoices, 15 bills, 35 bank lines, payments, journals, a budget, a fixed asset | the seeding produced the API notes in §6                                                                           |

There are 99 code-sweep findings (S-, P-, B-, G-) and 19 browser findings (W-). Many describe the
same root cause from different screens, so **§2 (themes) is the part to plan from.** §4–§5 are
reference material.

---

## 1. Verdict

The ledger underneath is solid, and several screens are good: the invoice list's summary cards,
the bank match screen's reason chips and keyboard flow, P&L drill-down, and the phone card layouts.
What makes the app feel unfriendly is not any single screen. It comes from six systemic gaps:

1. **First run is broken.** A new user cannot post their first invoice without discovering, unaided,
   that fiscal periods must be generated in Settings. Every login lands on the Chart of Accounts.
2. **There is no feedback layer.** No toasts and no shared success pattern, so most actions succeed
   silently. Some errors render behind the modal that caused them.
3. **The UI talks like the spec.** Roadmap decision IDs ("D-38", "(B7)") appear in user-facing text,
   and almost every form field carries a paragraph of ledger theory.
4. **Common next steps are missing.** You can't record a payment from an invoice or pay from a bill,
   and a recorded payment does not settle anything unless you open a collapsed "optional" section.
5. **Text is small and faint, and fields are hard to see** (T8). Body text is 13–14px; secondary
   text fails contrast in the light theme; input borders measure 1.24:1. A token bug has
   silently disabled most `max-w-*` width limits. All of this sits at the token level, so it is cheap to fix.
6. **Navigation is a flat list of 35 links.** Invoices and Bills are never named; developer and
   agent features sit beside everyday bookkeeping.

There are also **four correctness bugs** that surfaced through the UI (§2, T0). They should be
fixed regardless of any redesign.

---

## 2. Themes

Severity: 🔴 blocks or misleads on a core task · 🟠 friction on a common task · 🟡 polish.
Effort: S ≤ ½ day · M ≈ 1–3 days · L = a design-level change.

### T0 — Bugs found through the UI (fix first)

| ID      | Sev | Eff | Finding                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------- | --- | --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **W-1** | 🔴  | S   | **The invoice editor silently deletes any line without an account when you save**, then says "All changes saved". The editor deliberately leaves incomplete lines out of the PATCH (`sales/document-state.ts:136-170`, whose comment says such a row "stays on screen"). `persist()` then replaces local state with the server response (`sales/document-editor.tsx:253`), so the row is wiped. Reproduced twice, via Save draft and via a failed Approve. **Estimates** (`estimate-editor.tsx:173`) and **POs** (`order-editor.tsx:180`) re-read the server response the same way. Verify whether they drop lines too. |
| **W-2** | 🔴  | S   | **A voided invoice shows "Still owed $1,300.00"** in the invoice list. The API returns a non-zero `settlement.outstanding` on a void (seeder note). Check whether the "Total unpaid" card counts it.                                                                                                                                                                                                                                                                                                                                                                                                                    |
| **B-1** | 🔴  | M   | **The Journals list loads only the oldest page and has no way to reach newer entries.** A footnote admits it (`journals/journals-list.tsx:135`, `journals/queries.ts:51`). It also has no "New entry" button. _Confirmed in source._                                                                                                                                                                                                                                                                                                                                                                                    |
| **B-2** | 🔴  | S   | The Matched-lines list ignores the cursor and has no Load more, so older matches can never be reviewed or undone.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| B-3     | 🟠  | S   | Match Accept and Enter have no pending guard and mint a new idempotency key on every press (`banking-match/matching-screen.tsx:224`). _Confirmed in source._ Whether the server refuses a second clear of the same line is unverified.                                                                                                                                                                                                                                                                                                                                                                                  |

### T1 — First run and onboarding

A new owner registers and lands on an empty Chart of Accounts. They then hit, in order:

| ID            | Sev | Eff | Finding                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------- | --- | --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **W-3 / G-2** | 🔴  | M   | **The first invoice can't be approved:** "No fiscal period covers 2026-11-06. Generate the fiscal year…". There is no link, and registration created no periods. _Verified._ At minimum, register should create the current fiscal year.                                                                                                                                                |
| **W-4**       | 🔴  | S   | **Contact role trap.** A contact made on the Contacts page saves as role "Neither". The Customer checkbox sits at the bottom of a long scrolling form, below the address. Invoices then still say "This organization has no customers yet… add one on the Contacts screen first", with no link. It also reads "A invoice". _Verified._ The invoice editor has no inline "New customer". |
| G-1           | 🔴  | M   | There is no home or dashboard; `/` redirects to the Chart of Accounts. Nothing says what needs attention: overdue invoices, bills due, unmatched bank lines, unclassified accounts.                                                                                                                                                                                                     |
| G-3           | 🟠  | S   | Registration creates an empty chart, and the starter chart is a separate step whose copy is about template provenance. The register API already accepts `org.chartTemplateId`.                                                                                                                                                                                                          |
| **W-5**       | 🟠  | S   | Applying the app's own starter chart immediately raises a 65-account "not yet classified for cash-basis reporting" warning. _Verified._ This is already scoped as **OB-240**.                                                                                                                                                                                                           |
| W-18          | 🟠  | S   | Banking with no bank account opens on **Match** with an empty picker and no "Add a bank account" call to action.                                                                                                                                                                                                                                                                        |
| G-21          | 🟡  | S   | QuickBooks import isn't offered at onboarding; it sits at the bottom of Settings.                                                                                                                                                                                                                                                                                                       |
| W-15 / G-12   | 🟡  | S   | Sign-in and register forms stretch the full 1440px width. The 12-character password rule appears only after a failed submit. There is no "forgot password".                                                                                                                                                                                                                             |

### T2 — Missing next steps on core tasks

| ID             | Sev | Eff | Finding                                                                                                                                                                                                                  |
| -------------- | --- | --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **S-1**        | 🔴  | M   | **An invoice has no "Record payment"** (`sales/document-view.tsx:253`). You have to go to Money, re-pick the customer and find the invoice. _Verified_ on overdue invoice #7: its only actions are Send, Print and Void. |
| **S-2 / W-11** | 🔴  | M   | **Record payment defaults to unapplied.** "Apply it to documents — optional" is collapsed at the bottom, so the invoice stays owed. _Verified._ Each field also carries an accounting paragraph (see T4).                |
| P-23           | 🔴  | M   | An approved bill has no path to pay it.                                                                                                                                                                                  |
| B-5            | 🟠  | M   | Banking tabs (Accounts, Import, Match, Reconcile) don't share the selected account. "Done" after an import resets the form instead of going to Match. W-12 confirms that even a single bank account isn't auto-selected. |
| B-13           | 🟠  | M   | General-ledger lines aren't clickable, so there's no path from a ledger line to its journal or source document. P&L drill-down _does_ work.                                                                              |
| P-9            | 🟠  | S   | "Open in Purchases" after capturing a bill goes to the list, not to the new draft.                                                                                                                                       |
| S-12, P-20     | 🟡  | S   | Dunning and Pay Bills empty states offer no next action.                                                                                                                                                                 |

### T3 — Feedback and safety (needs one shared pattern)

| ID                         | Sev | Eff | Finding                                                                                                                                                                                                                                                                                     |
| -------------------------- | --- | --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **G-7** (+S-13, B-29, P-8) | 🔴  | M   | **There is no toast or notification system.** Save, void, send, accept a match, record payment, deactivate and upload all succeed silently. `Notice` exists only inside the settings code. _Verified:_ contact save, match accept (the row just vanishes, no undo) and starter chart apply. |
| **P-2**                    | 🔴  | S   | Errors raised inside a modal (void bill, expense approve or discard, others) render on the page _behind_ the overlay, so nothing appears to happen.                                                                                                                                         |
| **P-1**                    | 🔴  | S   | The bill's "Save and submit" approves and posts with no confirmation; invoices, expenses and POs all confirm. "Submit" also reads like "send for approval". _Confirmed in source._                                                                                                          |
| G-8                        | 🔴  | S   | Revoke API key, revoke connected app, cancel work item and deactivate automation each take one click with no confirmation.                                                                                                                                                                  |
| S-3, B-8, B-10, B-22, P-18 | 🟠  | S   | These also have no confirmation: un-apply a payment, finalise a reconciliation, post a journal, deactivate a bank account, adjust stock.                                                                                                                                                    |
| W-8 / G-19                 | 🟠  | S   | "Check the highlighted fields — This invoice is not ready to approve" appears with nothing highlighted. _Verified._                                                                                                                                                                         |
| W-6                        | 🟠  | M   | Invoice totals stay at $0.00 while you type and update only after a server save, which the editor states outright. A live client estimate would help, even if the server stays authoritative.                                                                                               |
| W-10                       | 🟡  | S   | Void (red) sits beside Send at equal weight; on phones it's in the thumb bar.                                                                                                                                                                                                               |
| G-13, B-11, P-11           | 🟠  | S   | Buttons have no loading state and required fields have no markers. The bill and expense editors' Save/Approve does nothing visible, and the reason is at the bottom of the page.                                                                                                            |

### T4 — Language: the UI talks like the spec

| ID                                                                    | Sev | Eff | Finding                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| --------------------------------------------------------------------- | --- | --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **S-7, P-12, B-6**                                                    | 🔴  | S   | **Roadmap and decision IDs leak into user-facing copy.** "Approved documents cannot be edited (D-38)" (_verified_), "(B7)" in the P&L note (_verified_), "D-37's credit balance" under a Money filter (_verified_), plus "(E1)", "(B4)", "(D-02)", "D-36". A grep for `\(D-\d                                                                                                                                                                                                                 | \(B\d | \(E\d` in JSX strings finds them all. |
| W-11, W-16, W-19 (+B-9, B-21, B-23, B-27, P-5, P-7, S-12, S-15, S-16) | 🟠  | M   | **Every field explains ledger theory.** For example "Required even with nothing applied: an unapplied payment is a credit balance on a contact, and one belonging to nobody could never be found again." and "Oldest first by creation, which is how the server pages it." Vocabulary includes "materialise", "rail", "disbursement", "subledger", "Link to entry", "Slice by" and "Retire". This needs a full copy pass: one short hint per field at most, with detail behind a "?" popover. |
| G-9, G-10, P-6, P-17, S-19, B-7, B-25                                 | 🟠  | S   | Raw values reach users: permission codes (`journals.write`), role slugs, UUIDs (a bill label, reconciliation "by" column), snake_case enums.                                                                                                                                                                                                                                                                                                                                                  |
| —                                                                     | 🟡  | S   | Regional and grammar slips: "cheque", "As at", "finalise" in an otherwise US-English app; "A invoice" and "A estimate" (articles generated from a noun variable).                                                                                                                                                                                                                                                                                                                             |

### T5 — Navigation and information architecture

| ID              | Sev | Eff | Finding                                                                                                                                                                                                                                                                                                                                                                                         |
| --------------- | --- | --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **G-4**         | 🔴  | L   | **35 always-expanded sidebar links.** Group headings ("Sales", "Purchases", "Banking") are themselves links to the invoice and bill lists, so **the words "Invoices" and "Bills" appear nowhere in the nav.** _Verified._ Agent proposals, Work queue, Automations, API keys, OAuth clients and Connected apps sit beside everyday screens. "Journal entry" and "Journals" are near-duplicates. |
| G-5             | 🟠  | S   | "Money" under Banking actually lists customer and vendor payments, so "Payments" would be clearer. Customer statements and 1099 Center sit under Reports; Contacts sits at the very bottom.                                                                                                                                                                                                     |
| G-6, G-22, G-18 | 🟡  | S   | Nothing shows who you're signed in as. On phones "Sign out" takes prime header space while the org name is truncated to 128px.                                                                                                                                                                                                                                                                  |
| G-14            | 🟠  | M   | Settings is one long seven-section page with no in-page navigation.                                                                                                                                                                                                                                                                                                                             |
| G-20, G-23      | 🟡  | S   | Automation and agent features have no explanation. A screen hidden by permissions is still reachable by URL and simply fails.                                                                                                                                                                                                                                                                   |

**Proposed nav shape** (for discussion): Home · Sales (Invoices, Estimates, Recurring, Customers) ·
Purchases (Bills, Expenses, Purchase orders, Pay bills, Vendors) · Banking (Bank accounts &
matching, Payments, Reconcile) · Reports · Accounting (Chart of accounts, Journal entries, Fixed
assets, Inventory, Budgets, Close) · Settings (incl. Team & roles, Integrations → API keys / OAuth
/ Connected apps / Automations). Collapse groups by default.

### T6 — Consistency and display

| ID                  | Sev | Eff | Finding                                                                                                                                                                                                                                 |
| ------------------- | --- | --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **S-6, P-16, B-15** | 🟠  | S   | **Dates are raw ISO everywhere** (`2026-10-05`), including the customer-facing public invoice, and there is no shared date formatter. _Verified._ One `formatDate` helper and a sweep would fix it.                                     |
| W-13                | 🟠  | S   | The same state has different names: the AR list says "Unpaid" where the AP list says "Approved". Page titles are "Sales Invoices" vs "Purchases". Expenses appear in the bills list as overdue bills from "Unknown vendor". _Verified._ |
| P-15, P-21, S-21    | 🟠  | M   | Expenses, bill capture, disbursements and inventory still use the older table-and-modal pattern; bills, POs, estimates and invoices are redesigned. Heading sizes differ between sibling screens.                                       |
| **B-14 / W-14**     | 🟠  | S   | Reports opens on Trial balance (an accountant's report) over all time, with no "This month / Quarter / YTD" presets and zero-rows visible (65 rows of $0.00 in a new org). The selected report isn't in the URL. _Verified._            |
| S-9 / W-16          | 🟠  | M   | Contacts has no search, defaults to oldest-first, has no detail page, and rows don't link to the contact's invoices or bills. _Verified._                                                                                               |
| W-7                 | 🟠  | S   | The invoice-line account picker lists every account (Sales tax payable, Cost of sales), not just income. Free-typed descriptions offer 'Create "…"' as a catalog item, which is confusing for one-off lines.                            |
| W-9                 | 🟡  | S   | Invoice rows highlight on hover but only the number cell opens the invoice. Summary cards are unlabeled buttons for screen readers.                                                                                                     |
| B-16                | 🟡  | S   | Report amounts are red/green by sign, which implies good and bad and relies on colour alone.                                                                                                                                            |
| W-12                | 🟡  | M   | The match screen shows about 3 lines per screen (low density) and has no "accept all exact matches". Two competing proposals ("Link to entry" vs "Settle 9") have no hint about which is right.                                         |

### T7 — Phone width (375px)

This is mostly good: no page-level horizontal scroll, and the invoice list and detail cards read well.

| ID         | Sev | Eff | Finding                                                                                                                                                                         |
| ---------- | --- | --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| W-17       | 🟡  | S   | Money's filter panel fills the whole first screen (invoices use a collapsed "Filters" button). Report tabs wrap onto four rows, and the trial-balance credit column is clipped. |
| G-16, G-17 | 🟡  | S   | Dialogs have no visible close button and use `vh` units; several controls are below touch-target size.                                                                          |

### T8 — Visual design: readability, sizing, colour, layout

_Added 2026-11-06 at the owner's request._ Sources: a scanner run in the browser on 9 pages
(Sales, invoice detail, Money, Purchases, Reports, Accounts, Settings) in **both themes** at
1440×900, measuring every visible text element's computed size, its contrast against the real
composited background, target sizes and line lengths. A Sonnet agent also audited the tokens:
contrast for 262 token pairs in both themes, plus type-scale usage counts. Its file is
[appendix-visual.md](appendix-visual.md); the full matrix and scripts are in the session scratchpad.

**Verdict:** the palette and layout are sound in principle, with restrained colour, tabular figures
on amounts, and a visible focus ring in both themes (≥3.6:1). But **the text is too small and too
faint, form fields are almost invisible, and a token bug has silently disabled most width limits.**
Nearly all of this is fixable at the token level rather than screen by screen.

**Measured in the browser** (light theme unless noted):

| Page           | Text ≤12px | Monospace | Contrast fails (light) | Fails (dark) | Longest help line |
| -------------- | ---------- | --------- | ---------------------- | ------------ | ----------------- |
| Sales invoices | 15%        | 29%       | 19                     | 1            | —                 |
| Invoice detail | 26%        | 11%       | 30                     | 2            | —                 |
| Money          | 12%        | 27%       | 20                     | 1            | 64 chars          |
| Purchases      | 14%        | 42%       | —                      | 1            | —                 |
| Reports (TB)   | 15%        | 42%       | 73                     | 0            | 190 chars         |
| Chart of accts | **47%**    | 3%        | 67                     | —            | 170 chars         |
| Settings       | 21%        | 7%        | 55                     | —            | 180 chars         |

Body text is 13–14px everywhere: `text-base` is remapped to 14px, `text-sm` to 13px, and 16px is
almost unused. The dark theme's only failures are white text on the blue and red buttons.

| ID             | Sev | Eff | Finding                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| -------------- | --- | --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **V-1**        | 🔴  | S   | **A token bug disables most width limits.** `--*: initial` in `styles/tokens.css:301` wipes Tailwind's `--container-*` scale, so `max-w-sm/md/xl/2xl/3xl/4xl/prose` generate **no CSS**. That is 34 uses in 28 files. _Verified live:_ the running stylesheet defines only 7 `max-w-*` rules. Visible effects: the sign-in form stretches to 1440px (W-15), help paragraphs run 170–190 characters per line, and "wide" dialogs stay at 512px. Fix: declare the container sizes in `@theme`, or map the uses to `form`/`content`/`dialog`. |
| **V-2**        | 🔴  | S   | **Form-field borders are nearly invisible**: 1.24:1 in light and 1.23:1 in dark, against 3:1 required for UI components. Inputs read as text floating on the page, which is clear in the light screenshots of Sales filters and Settings.                                                                                                                                                                                                                                                                                                  |
| **V-3**        | 🔴  | S   | **Secondary text is too faint.** `text-text-subtle` (423 uses: field hints, table headers, card labels, placeholders, Void/Draft pills) measures **3.66–4.05:1 in light** in the browser and 3.43:1 on selected rows. In dark it is 2.72:1 on warning fills. Usually 12px as well. One token change: darken light-theme `--text-subtle` to ≥4.6:1.                                                                                                                                                                                         |
| **V-4**        | 🔴  | S   | **Dark theme: white on the primary button is 4.24:1, and 2.85:1 on hover**; white on danger is 4.30:1. Measured on every page's primary action ("New invoice", "Send", "Void"). Darken the fills or use near-black labels.                                                                                                                                                                                                                                                                                                                 |
| **V-5 / V-12** | 🟠  | M   | **Small, flat type scale.** 32% of sized text is 12px and 80% is 13px or smaller, including field **errors**, hints, table headers and pills. Steps of 12, 13 and 14px are too close to give hierarchy; page titles (22–28px) are the only contrast. Proposal: body 15–16px, secondary 13–14px, 12px only for true metadata, and a clearer heading step for section titles.                                                                                                                                                                |
| V-10           | 🟠  | S   | `main` has no max width, so tables and forms stretch on wide monitors (`max-w-content` is defined but never used). The measured pages cap near 1,200px only by accident of their own markup.                                                                                                                                                                                                                                                                                                                                               |
| V-6, V-9       | 🟠  | S   | Coloured text on tinted fills fails: light warning text on its soft fill is 4.39:1; dark accent text on selected and hover fills is 2.6–3.7:1 (selected sidebar item, tabs).                                                                                                                                                                                                                                                                                                                                                               |
| **V-7**        | 🟠  | S   | **Monospace is overused**: 27–42% of characters on list and report pages. Tabular figures on amounts are right, but dates, period names ("January 2027") and invoice numbers in mono read as code. Use the sans with `tabular-nums` instead.                                                                                                                                                                                                                                                                                               |
| V-8            | 🟠  | S   | Small Button is 28px, controls are 36px, checkboxes are 16px. Accounts has 3 text buttons per row (Edit, Deactivate, Delete…) at 22–28px, beside each other. Fine with a mouse, cramped by touch, and above WCAG 2.2's 24px minimum only for non-checkbox controls.                                                                                                                                                                                                                                                                        |
| VW-1           | 🟠  | M   | **Dialogs are too narrow for their content.** Record payment is 512px wide on a 1440px screen and scrolls internally even at 900px height (605px visible of 849px content). The "apply to invoices" section, which matters most, is below the internal fold. This is partly V-1.                                                                                                                                                                                                                                                           |
| VW-2           | 🟠  | S   | **Settings opens on fiscal periods as a 24-row table** (12 per year, each with its own Close button), pushing every other section far down. Period dates there use "1 Jan 2027" while the rest of the app uses ISO, which is a third date style.                                                                                                                                                                                                                                                                                           |
| VW-3           | 🟡  | S   | The invoice list's first column is a row counter (1, 2, 3…) beside the real invoice number, so two number columns compete. Remove it.                                                                                                                                                                                                                                                                                                                                                                                                      |
| VW-4           | 🟡  | S   | Invoice detail: the invoice number is set as a 22px heading ("7") with the status repeated three times (T3/W-10). "Still owed" in red and "Total paid" have equal weight. Lines are a bare table, while the sections around them are cards.                                                                                                                                                                                                                                                                                                |
| V-11, V-13     | 🟡  | S   | Red is used for non-error states; some statuses are colour-only; disabled controls use `opacity-50` over already-faint text, which falls below 3:1.                                                                                                                                                                                                                                                                                                                                                                                        |
| V-15           | 🟡  | M   | There's no `info` colour and no high-contrast option.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

**Before/after examples:** [OpenBooks visual options](https://claude.ai/artifact/4veDGKUA8h9TBhd6rFnYWi) shows today next to Option A (compact, fixed) and Option B (comfortable) for five screens, in both themes, with contrast measured live. Source: [visual-options.html](visual-options.html).

**Decision (2026-11-06): Option A, compact and fixed.** _Token values below were refined to meet every contrast floor (D-UX-2); `docs/design-system.md` §2 has the final values._ Keep 14px body and 36px controls. Light `--text-subtle` → `oklch(0.52 0.018 264)` and dark → `oklch(0.70 0.016 264)`. Form-control borders → `oklch(0.66 0.015 264)` light and `oklch(0.50 0.016 266)` dark (decorative dividers stay as they are). Dark accent and danger fills move one step darker (accent-600/700, red-600/700). Light warning text → `oklch(0.50 0.11 66)`. Hints and errors go to 13px. Card labels become sentence case. Dates and IDs use sans with `tabular-nums`; **amounts stay monospace**. Dialogs widen to 640px; help text is capped at 65 characters; the row-number column is removed. Date style defaults to "Oct 5, 2026" unless changed.

**What's good and should stay:** amounts right-aligned with tabular figures; a calm palette with
colour reserved for state; a focus ring visible in both themes; dark theme text contrast; summary
cards on the redesigned lists; sidebar width (~240px) and a single-column content flow.

---

## 3. Draft plan (for discussion, not decided)

> **Superseded 2026-11-06** by **Initiative UX** in `ROADMAP.md` (OB-257…OB-293), built from a full-UI inventory (`inventory/`) against `docs/design-system.md`. The table below is kept as the original sketch.

Ordered so each wave makes the next one cheaper. Rough sizes assume the house pattern of Sonnet
streams with Opus integration.

| Wave                        | What                                                                                                                                                                                                                                                                                                                                                           | Covers               | Size                            |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- | ------------------------------- |
| **0 — Bugs**                | W-1 line wipe (+ estimates and POs check), W-2 void outstanding, B-1 journals paging + newest-first, B-2 matched paging, B-3 pending guard                                                                                                                                                                                                                     | T0                   | S–M, one stream                 |
| **1 — Foundations**         | Toast system plus a `useMutationFeedback` convention; `formatDate`; required markers on `Field`; `Button` loading state; one `ConfirmDialog` used for every post/void/revoke; render modal errors inside the modal; scrub decision IDs from copy                                                                                                               | T3, T6 dates, T4 IDs | M — unlocks the waves after it  |
| **1b — Visual tokens**      | V-1 restore the `--container-*` scale; V-2 field borders ≥3:1; V-3 darken `--text-subtle`; V-4 dark button labels; **Option A chosen**: keep 14px body, hints and errors to 13px; sans + `tabular-nums` instead of mono for dates/codes; `main` max width; 24px minimum targets. Mostly `styles/tokens.css` + `components/*`, so every screen improves at once | T8                   | S–M — cheapest high-impact wave |
| **2 — First run & Home**    | Register creates the current fiscal year and starter chart (with pre-classified cash roles = OB-240); Home dashboard (needs attention: overdue AR, bills due, unmatched lines, setup checklist); contact form puts role first and defaults it from the entry point; inline "New customer" in editors                                                           | T1, G-1              | M–L                             |
| **3 — Core-flow shortcuts** | Record payment on the invoice (pre-applied); Pay on the bill; Record payment applies by default; banking tabs share the account and auto-select a lone account; import → match → reconcile hand-offs                                                                                                                                                           | T2                   | M                               |
| **4 — Navigation**          | Regroup and collapse the sidebar (proposal in T5); move developer and agent features under Settings → Integrations; rename Money → Payments; Contacts → Customers/Vendors entries                                                                                                                                                                              | T5                   | M                               |
| **5 — Copy pass**           | Rewrite helper text to one short line per field (plain English, US spelling), with detail in "?" popovers; fix article generation                                                                                                                                                                                                                              | T4                   | M, mostly text                  |
| **6 — Consistency**         | Bring expenses, bill capture, disbursements and inventory onto the redesigned pattern; unify status vocabulary; Contacts search and detail; reports default to P&L this month, with presets, hide zero rows, view in the URL                                                                                                                                   | T6, T7               | M–L                             |

Open questions for us to decide:

1. Should Home be a dashboard (numbers) or a task list (what needs doing)? The data for both exists.
2. Should "Record payment applies by default" auto-apply oldest-first, or pre-select only the invoice
   you came from?
3. Wave 5 copy pass: how much accounting explanation should survive? Is there an "accountant mode",
   or is it always plain?
4. Should the seed script (§6) become a committed `scripts/seed-demo.mjs`? It would make every
   future UI check repeatable.
5. ~~Density~~ **Decided 2026-11-06: Option A (compact).** Was: move to a "comfortable" default (16px body, roomier rows) for owners, or keep the
   compact 14px for bookkeepers who scan long tables? A per-user density toggle is possible, but it
   doubles the testing surface.
6. Which theme is primary? Dark currently passes contrast and light doesn't, so a light-first owner
   sees the weaker version.

---

## 4. Browser-verified findings (detail)

- **W-1 Invoice line wipe.** New invoice → type a description and price → leave Account empty →
  Save draft. The line clears, the banner says "All changes saved", and the network shows `PATCH
/v1/invoices/:id → 200` with the incomplete line left out. The same happens on a failed Approve.
- **W-2 Void shows owed.** `/sales`: invoice 16, status Void, Still owed $1,300.00.
- **W-3 No fiscal periods.** New org → contact → invoice with an account → Approve → "Not possible right
  now — No fiscal period covers 2026-11-06. Generate the fiscal year that contains this date
  before posting into it."
- **W-4 Contact role trap.** Contacts → New contact → name and email → Save → Roles "Neither" →
  `/sales` still says there are no customers.
- **W-5 Cash-basis warning** appears immediately after "Apply a starter chart" (65 accounts).
- **W-6 Totals lag.** The editor footnote: "These are the figures from the last save… never in this browser."
- **W-7 Account picker** for an invoice line, typing "sales", offers Sales tax payable (2200) and Cost of
  sales (5000).
- **W-8 Approve error** "Check the highlighted fields / This invoice is not ready to approve" with no field
  highlighted.
- **W-9 Invoice list:** row hover with only the number cell clickable; summary-card buttons have no accessible name.
- **W-10 Invoice detail:** status shown three times (OVERDUE pill, "Past due", "Overdue"); no Record
  payment or reminder action; "(D-38)" footnote; Void red at equal weight to Send.
- **W-11 Record payment dialog:** paragraph-length hints on Direction, Contact, Date, Account and
  Reference; "Apply it to documents — optional" is collapsed last; "cheque".
- **W-12 Match:** a lone account isn't auto-selected; accepted rows vanish with no confirmation or
  undo; low density; proposal ambiguity. Positive: reason chips ("exact amount", "same day") and
  keyboard shortcuts work well.
- **W-13 Bills list:** "Unknown vendor" expense rows; "Approved" vs AR's "Unpaid"; "Purchases" title.
- **W-14 Reports:** opens on Trial balance; P&L From is blank (meaning all time); Amount and Subtotal
  columns need a footnote that cites "(B7)"; "As at". Positive: account rows drill down.
- **W-15 Auth:** full-width form; the password rule is revealed only after an error.
- **W-16 Contacts:** "Oldest first by creation, which is how the server pages it. Renaming a contact
  does not move it."; with zero contacts it says "No contacts match these filters" (Money does the same).
- **W-17 Phone:** Money filters expanded; report tabs wrap onto four rows; trial-balance columns clipped.
- **W-18 Banking, no account:** Match tab with an empty picker and no add-account call to action.
- **W-19 Money copy:** "Money that moved, in both directions. What each payment settles is
  recorded separately, and it does not have to be decided today."

## 5. Code-sweep findings

The four area files are reproduced in `appendix-*.md` next to this document, unedited apart from
their headings:

- [appendix-sales.md](appendix-sales.md) — S-1…S-22
- [appendix-purchases.md](appendix-purchases.md) — P-1…P-25
- [appendix-banking-ledger.md](appendix-banking-ledger.md) — B-1…B-29
- [appendix-visual.md](appendix-visual.md) — V-1…V-16, tokens and typography, with the contrast tables
- [appendix-shell-settings.md](appendix-shell-settings.md) — G-1…G-23, plus a full nav map and the
  routes not reachable from the nav

**Cross-checked so far:** confirmed in the browser: S-1, S-2, S-4, S-6, S-7, S-9, G-1, G-2, G-4,
G-19, B-14. Confirmed in source: B-1, P-1, and B-3 (pending guard only). Everything else is a code
read and should be checked before it's built.

## 6. API notes from seeding

These came from writing the seed script against the API. Some leak into the UI.

- `validation_failed` says only "Request validation failed"; the real reason is in
  `details.issues[]`. Make sure the UI surfaces the field.
- A bodyless `POST …/approve` with `content-type: application/json` gets 400 "The request could not
  be read."
- An expense requires an **employee** contact (412). Expenses are reimbursements, but nothing in the UI
  says so, which explains the "Unknown vendor" rows in W-13.
- 412 copy reads "A estimate must be…". The article is generated from a noun variable (same cause as "A invoice").
- A voided invoice reports `settlement.outstanding` ≠ 0 (cause of W-2).
- A new org has no fiscal periods until `POST /v1/fiscal-years` (cause of W-3).

## Environment left behind

The local Compose stack is running from `bd21a9c` (rebuilt without a reset; no migration changed).
The audit created test users and orgs in that local database: "First Run Bakery", "Harbor &
Pine Studio", and four abandoned seeder orgs. Their logins are in the session scratchpad, not in this repo.
