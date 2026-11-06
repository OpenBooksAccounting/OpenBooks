# Code sweep — Sales / AR

Code-read by a Sonnet subagent on 2026-11-06; not browser-verified unless the main audit says so. Paths are relative to `packages/web/src`. See [the audit](2026-11-ui-audit.md).

All paths are under /Users/ianberryman/Documents/Github/OpenBooks/packages/web/src/screens/ (abbreviated `S/`).

### S-1: Invoice page has no "Record payment" action

- Screen/route: Invoice detail, /sales/invoices/:id
- Where: S/sales/document-view.tsx:253-289 (actions: Send, Print, Void only); payment entry lives in S/money-in/payments.tsx:72
- Category: flow
- Severity: high
- Effort: M
- Problem: The most common AR task, "customer paid this invoice", is not reachable from the invoice. The user has to find "Money" in the Banking nav section, click Record payment, re-pick the customer, then click "Choose documents" and find the invoice again. The invoice page only shows "No payments recorded for this invoice." with no next step.
- Suggested fix: Add a primary "Record payment" button on the invoice header (and the empty payment-history state) that opens RecordPaymentDialog with direction=received, contact and the invoice pre-selected and the allocation pre-filled with the outstanding amount.

### S-2: Recording a payment defaults to "unapplied", so the invoice stays unpaid

- Screen/route: Money > Payments > Record a payment
- Where: S/money-in/record-payment-dialog.tsx:92,314-342, 83-91
- Category: forms
- Severity: high
- Effort: M
- Problem: Allocation is hidden behind an optional "Choose documents" button. A user who records a customer payment and saves sees the invoice still "Still owed" with no hint why. The dialog also copy-explains "credit balance on a contact" and "journal". Direction (received/made) is the first field, which mixes AR and AP in a sales workflow. There are no required markers, and the submit button is silently disabled until contact, account and amount are filled, with no message about what is missing.
- Suggested fix: Once a customer is chosen, auto-load their open invoices and show them pre-expanded with the amount auto-applied oldest-first (user can un-tick). Mark required fields. Show "Choose a customer, account and amount to continue" next to the disabled button. Default the account to the last-used bank account.

### S-3: Un-apply a payment/credit has no confirmation and uses jargon

- Screen/route: Invoice detail payment history; Payment detail
- Where: S/sales/payment-history.tsx:102-111,169-179; S/money-in/payment-detail.tsx:235-248
- Category: destructive-safety
- Severity: medium
- Effort: S
- Problem: One click on "Un-apply" instantly removes the payment from the invoice, which flips it back to owing, and a ghost-styled button sits on every row. There is no confirm and no success feedback. "Un-apply"/"allocation" is accounting-system vocabulary, not what a small-business owner calls it.
- Suggested fix: Confirm dialog ("Remove this $X payment from invoice #N? The invoice will show as owing again. The payment stays on the customer's account."), then toast. Rename to "Remove from invoice".

### S-4: Sales Invoices "New invoice" silently picks the first customer and gives no failure handling

- Screen/route: /sales and /estimates (New invoice / New estimate)
- Where: S/sales.tsx:188-199, S/estimates.tsx:86-97
- Category: flow
- Severity: medium
- Effort: S
- Problem: Clicking New creates a persisted draft for `customers[0]` (whatever customer happens to be first), then navigates. The user must notice and change the customer. Abandoned drafts accumulate in the list as blank "Draft" rows for an arbitrary customer. A failed create is not caught (`mutateAsync` without try/catch), so the rejection is unhandled. Sales shows it via `Refusal`, Estimates via `ErrorBanner` with retry, so the two siblings differ. The button is also silently disabled with 0 customers (the explanatory text is below the fold).
- Suggested fix: Open the editor with a blank "Customer" combobox (create the draft lazily on first save) or at least pick the customer first. Wrap in try/catch. Use ErrorBanner in both places. When 0 customers, make the button "Add your first customer" linking to Contacts.

### S-5: Retired recurring invoice looks identical to a paused one, and can be "Resumed"

- Screen/route: /recurring-invoices
- Where: S/recurring-invoices/list.tsx:82-118; S/recurring-invoices/queries.ts:312-345; S/recurring-invoices/deactivate-dialog.tsx:44
- Category: consistency
- Severity: medium
- Effort: S
- Problem: Retire says "This cannot be undone from here", but afterwards the row shows the same "Paused" pill and a "Resume" button as a paused template (both are `isActive=false`), and the filter calls them "Active and paused". Users can't tell what they retired or whether it is truly gone. (Verify in browser whether Resume on a retired template succeeds or errors.) Pause/Retire/Edit/Resume also render as three adjacent buttons per row, with "Retire" in danger red as an unlabelled sibling of a reversible action.
- Suggested fix: Return a distinct "Retired" state (or hide retired rows by default), remove Resume for retired, and fold Retire into a kebab/secondary menu.

### S-6: Dates are shown as raw ISO strings across AR screens

- Screen/route: Invoice list/detail, estimates list, dunning overdue panel, payments list, public invoice, recurring "Next run"
- Where: S/sales/document-list.tsx:137,229; S/sales/document-view.tsx:498,576; S/estimates/list.tsx:102,164; S/dunning/overdue-panel.tsx:61,68; S/money-in/payments.tsx:270,353; S/public-invoice.tsx:176-177; S/recurring-invoices/list.tsx:83; S/sales/payment-history.tsx:96
- Category: display
- Severity: medium
- Effort: S
- Problem: Users see "2026-11-06" in monospace in all these places, while Customer statements (customer-statements.tsx:30,221) formats "Nov 6, 2026". Worst is the customer-facing public invoice ("Issued 2026-10-01", "Due 2026-10-31") and "Nothing is overdue as at 2026-11-06".
- Suggested fix: One shared `formatDate()` (the `formatCalendarDate` helper already exists in customer-statements.tsx) used everywhere. Keep ISO only in date inputs.

### S-7: Decision IDs and internal accounting terms leak into UI copy

- Screen/route: Money filters, invoice detail, void dialog, lifecycle text, payment forms
- Where: S/money-in/payments.tsx:139 ("D-37's credit balance, asked for directly."); S/sales/document-view.tsx:645 ("Approved documents cannot be edited (D-38)."); S/sales/vocabulary.tsx:108-127 ("journal", "ledger", "allocations ... computed, not stored", "gapless number series"); S/sales/document-view.tsx:296-299,333-362 (void dialog: "A second journal reverses the first", "subledger and the control account"); S/money-in/record-payment-dialog.tsx:221,253,291; S/money-in/payment-detail.tsx:111,266
- Category: terminology
- Severity: medium
- Effort: M
- Problem: Owners reading these see roadmap tickets ("D-37", "D-38") and bookkeeping-engine internals (control account, subledger, journal, allocations, "computed on read"). The void dialog, which should reassure, explains the number-series invariant instead of what will happen to the customer's balance.
- Suggested fix: Strip all D-nn references. Rewrite void: "Voiding cancels this invoice. It stays in your records marked Void, and its number is not reused. Reversal date must be in an open period." Keep a plain-language lifecycle line ("Posted. Can't be edited. Fix it with a credit note or void it.").

### S-8: Money screen is a bare title with a mixed AR/AP list and unhelpful empty state

- Screen/route: /money (nav label "Money", under Banking section)
- Where: S/money-in.tsx:21-26; S/money-in/payments.tsx:22-26,169-173; shell/nav.ts:97
- Category: flow
- Severity: medium
- Effort: M
- Problem: The place a customer sells-side user records payments is called just "Money", sits under Banking, and defaults to "Received and made" (customer receipts and vendor payments intermixed). Empty state says "No payments match these filters." even with no filters and nothing ever recorded, with no Record payment prompt. Payment detail renders above the filters/list (payments.tsx:147), so clicking "Open" on a row deep in the list opens a panel off-screen (verify in browser). Aging is a second tab with no summary cards, unlike the invoices list. Column "On account" + sublabel "credit on this contact" is unexplained.
- Suggested fix: Rename to "Payments" and put "Payments received" under Sales (or default to Received). Distinguish "no payments yet" vs "no matches" with a CTA. Open detail as a dialog/side sheet or scroll into view. Rename "On account" to "Unapplied".

### S-9: Contacts list: no search, oldest-first default, page-local sort, no detail page

- Screen/route: /contacts
- Where: S/contacts.tsx:18-21,111-138,151-155,188-251
- Category: consistency
- Severity: medium
- Effort: M
- Problem: There is no search box at all (invoices and estimates have one), the default order is "Oldest first (as paged)" and the Name sort is "within loaded rows", with a paragraph of paging-internals copy explaining it. A name sort that is wrong beyond page 1 is misleading. Rows are not clickable, no balance, open invoices or statement link, so there is no way from a customer to their invoices (dead end). The column called "Contact" holds email/phone. Empty state offers no New contact action. Three row buttons (Edit, Deactivate, Delete) with no confirmation for Deactivate.
- Suggested fix: Add a server-side name search, default to name order, remove the paging-internals sentence, link name to a contact page (or at least to Sales filtered by that customer), rename column "Email / phone".

### S-10: Customer statements: sending email has no confirmation or success feedback

- Screen/route: /customer-statements
- Where: S/customer-statements.tsx:80-95,145-148,170-176
- Category: feedback
- Severity: medium
- Effort: S
- Problem: "Generate & send" emails a customer immediately from an inline filter bar. There is no confirm, and on success the only feedback is the email field clearing and a new row appearing below (a long list, maybe offscreen). A user may not realize it sent, or may click twice. Empty state is "No statements generated yet." with no explanation of the first step. Page lives under Reports permission but is linked in AR flows, and no link from a customer/invoice.
- Suggested fix: Success banner "Statement for X emailed to Y" with Download link; confirm dialog when emailing; prefill email from the customer; disable until a customer is chosen with hint.

### S-11: Invoice "Send" dialog placeholder shows the customer's name where an email goes (estimates do it right)

- Screen/route: Invoice detail > Send
- Where: S/sales/document-view.tsx:424-433 vs S/estimates/send-dialog.tsx:112
- Category: consistency
- Severity: medium
- Effort: S
- Problem: The "Send to a different address" field shows the customer's display name as placeholder (e.g. "Acme Ltd") instead of their email, so the user can't confirm where the invoice will go. The estimate dialog shows the real email. The dialog also never says which address it will use, and if the contact has no email the failure is only revealed by the server. After sending, a banner says "Sent to ..." (or "Send failed to ...") that is neutral grey and disappears on navigation; the page's status pill does not change.
- Suggested fix: Show "To: <email on file>" as text with an override field; if none, require an email. Style the banner success/danger and persist "Last sent ..." on the invoice.

### S-12: Dunning screen is unexplained jargon with read-only, unlinked overdue list

- Screen/route: /dunning
- Where: S/dunning.tsx:30-31,66,84; S/dunning/policy-list.tsx:39-45,54-58,84-105; S/dunning/overdue-panel.tsx:61-75
- Category: terminology
- Severity: medium
- Effort: M
- Problem: Title "Dunning" (nav label too) and "Stages/ladder/policy" mean nothing to most small-business owners, and the screen has no intro sentence saying "automatic payment reminders". Policy rows have Edit/Pause/Deactivate (Pause vs Deactivate unexplained; recurring uses Retire for the same idea). Pause fires immediately with no pending state. The overdue invoices table has no links (invoice number, contact) and no "Send reminder" action: "Read-only: nothing here is sent from this screen" so it's a dead end. Edit warning "Saving replaces the whole ladder".
- Suggested fix: Rename to "Payment reminders" (keep Dunning in help). Add one-line explainer + example. Link invoice numbers to /sales/invoices/:id. Use same Pause/Retire vocabulary as recurring.

### S-13: Void and Retire/Deactivate pattern inconsistencies, and destructive actions lacking feedback

- Screen/route: Invoice view, Processing, Contacts, Dunning
- Where: S/processing/list.tsx:92-101 (Deactivate/Reactivate processor, no confirm); S/contacts.tsx:224-239 (Deactivate no confirm); S/dunning/policy-list.tsx:84-95 (Pause no confirm/pending); S/sales/document-view.tsx:187-207 (void success: no message, dialog just closes)
- Category: feedback
- Severity: medium
- Effort: M
- Problem: There is no toast/snackbar system anywhere in these screens (no matches for toast), so voids, sends, pause/resume, payment-recorded, contact-deactivated all succeed silently, and the user must infer success from a state change. Deactivating the payment processor stops customers paying hosted invoices, with no warning. On a void failure, the dialog is closed (`setVoiding(false)` in catch at document-view.tsx:204) and the error appears at the top of the page, away from the dialog and the user's typed reversal date/reason is kept only in state.
- Suggested fix: Add a small shared toast/live-region (role=status) and call it from every mutation success. Keep dialog open and show the error inside it on failure. Add confirm to deactivating a processor.

### S-14: Invoice list columns and row/card inconsistencies

- Screen/route: /sales, /estimates lists
- Where: S/sales/document-list.tsx:86-91,117,126; S/estimates/list.tsx:60-65,86; S/sales/document-list.tsx:202-243; S/sales/invoice-list.ts:58-64 vs S/sales/vocabulary.tsx:62-68
- Category: display
- Severity: low
- Effort: S
- Problem: (a) Two number columns: "#" (row index 1,2,3 that changes with search/sort) next to "Invoice number" - the index is noise and confusing next to invoice numbers. (b) Status vocabulary disagrees: filter says "Approved / Part paid / Paid / Void", list pill says "Unpaid / Overdue / Paid", detail lifecycle says "Settled". Filtering "Approved" shows rows labelled "Unpaid". (c) Mobile card for a credit-card-paid invoice shows "Total amount" in green only by colour. (d) Drafts show 'Draft' as the number. Overdue is colour + Pill label (OK), but the due-date text turning red is colour only.
- Suggested fix: Drop the "#" column; align filter labels with pill labels (Unpaid/Overdue/Paid/Draft/Void); use "Paid" everywhere.

### S-15: Recurring invoice form leaks formulas and internal wording

- Screen/route: /recurring-invoices > New/Edit dialog
- Where: S/recurring-invoices/template-form.tsx (Due days hint "dueDate = issueDate + this, each cycle."; Name hint "What an operator picks this template out by, not a line."); S/recurring-invoices.tsx:47-49 ("the scheduler turns into..."); S/recurring-invoices/deactivate-dialog.tsx:70-71 ("materialise", "the engine"); S/recurring-invoices/vocabulary.ts:50-51 ("posts its journal and allocates its number")
- Category: terminology
- Severity: low
- Effort: S
- Problem: Developer-speak in hint text. "Due days" with a camelCase formula in the hint. The select option "Approved - post automatically each cycle" doesn't say invoices will be emailed or not. The list has no "Last invoice" or "Invoices created" so users can't see what a template has done, and only "Next run" is shown.
- Suggested fix: Replace with "Payment due N days after the invoice date", "Name (just for you)"; rename mode options "Create as draft for me to review" / "Create and approve automatically". Add "Last run / invoices created" column.

### S-16: Payment processing screen exposes test processor, internal accounts and "summary journals"

- Screen/route: /processing
- Where: S/processing.tsx:21,60,83,107-109; S/processing/connect-dialog.tsx:45 ("Fake (test)"), 129, 172-199; S/processing/list.tsx:44-52
- Category: terminology
- Severity: low
- Effort: S
- Problem: "Fake (test)" processor option is offered to real users (verify it is gated by env). Loading text says "Loading the chart of accounts…" on a payments page. Table headers "Clearing account" / "Fee account" and the required account pickers require accounting knowledge, with no defaults suggested. "Payout sync ... one grossed-up summary journal per payout" is jargon. The connect dialog asks for Webhook secret with no explanation of where to get it. There is no guided link to Stripe docs.
- Suggested fix: Hide "Fake" outside dev. Default clearing/fee accounts to the org's detected ones; add "Where do I find this?" hint with doc link; plain-language payout sync description.

### S-17: Public (customer-facing) invoice page lacks status and friendly feedback

- Screen/route: /public/invoices/:token (public-invoice.tsx)
- Where: S/public-invoice.tsx:104-110,118-120,175-177,271-280
- Category: states
- Severity: medium
- Effort: S
- Problem: The customer only sees "Total" and a Pay now button when `payable`; for a paid or voided invoice the page shows no "Paid" / "Void" state, no amount due, and no payment history, just no button, so a customer who already paid can't tell, and one who can't pay sees no explanation. Loading is a bare "Loading…"; error is a generic line with no contact info for the sender (branding.displayName is unavailable then). ISO dates (see S-6). "Pay now" error shows the raw message in small red text.
- Suggested fix: Show a status banner (Paid on X / Void / Amount due $X) and "Contact <business> to pay" when not payable; format dates; show amount due prominently.

### S-18: Estimate flow has similar silent/ambiguous states

- Screen/route: /estimates
- Where: S/estimates.tsx:27-32,166-185; S/estimates/detail-view.tsx:50-62; S/estimates/list.tsx:27-33
- Category: flow
- Severity: low
- Effort: S
- Problem: Status filter offers only Draft/Approved/Converted, so a sent, accepted, or declined estimate cannot be represented, and "Approved" (internal wording) is what the user sees for "ready to send". Primary action on an approved estimate is "Convert to invoice" with Send secondary, so the natural first step (send the quote) is demoted. Empty state quotes UI string `"New estimate"` in straight quotes and speaks of "converted" before the user knows. Expiry shown as ISO date.
- Suggested fix: Add Sent/Accepted/Declined or rename Approved to "Ready to send"; make Send primary for an approved, unsent estimate; empty state with a New estimate button.

### S-19: Allocation rows can show raw ids; "Unknown contact" fallbacks

- Screen/route: Payment detail, invoice lists
- Where: S/money-in/payment-detail.tsx:225 (`allocation.targetNumber ?? allocation.targetId`); S/sales/document-list.tsx:62; S/estimates/list.tsx:37; S/recurring-invoices/list.tsx:77; S/money-in/payments.tsx:220 ('—')
- Category: terminology
- Severity: low
- Effort: S
- Problem: When the target has no number (e.g. a draft-turned-void or credit), the row prints a UUID. When a contact is inactive/not in the loaded reference data the list says "Unknown contact" (and Money prints "—"), which looks like data loss. (Verify whether reference data includes inactive contacts.)
- Suggested fix: Fall back to "Invoice (no number)"; include inactive contacts in the lookup used for display.

### S-20: Timezone: "today" computed from UTC

- Screen/route: Invoice list/detail overdue, estimates
- Where: S/sales.tsx:152, S/estimates.tsx:104, S/sales/document-view.tsx:122, S/sales/document-editor.tsx:115 (`new Date().toISOString().slice(0, 10)`) vs customer-statements.tsx:23 (local-date helper)
- Category: display
- Severity: low
- Effort: S
- Problem: In the evening in the Americas, UTC is already tomorrow, so "Due today" shows as "Overdue" and the red styling appears a day early (verify in browser, only when the summary query hasn't returned `asOf`). Dunning/money-in use their own helpers, so screens can disagree on "today".
- Suggested fix: Use a single local-date helper (`todayCalendarDate`) everywhere.

### S-21: Search / summary-card parity across AR siblings

- Screen/route: Sales, Estimates, Recurring, Dunning, Contacts, Money, Statements
- Where: S/sales.tsx:235-249, S/estimates.tsx:120-133 (search+cards); S/recurring-invoices.tsx:64-75 (status filter only); S/contacts.tsx:88-132 (no search); S/money-in/payments.tsx:82-145 (no search, no cards); S/customer-statements.tsx (no filter on list); credit-note tab has no summary cards or search (S/sales.tsx:354,235)
- Category: consistency
- Severity: low
- Effort: M
- Problem: Only Invoices and Estimates have search and summary cards; Contacts (the biggest list) and Payments have none, and the Credit notes tab silently loses search and cards when switched to. Filtering/search state is lost when you open an invoice and press Back (filter state is local `useState`, S/sales.tsx:137-146).
- Suggested fix: Persist list filters in URL search params; add search to Contacts and Payments; show a short "search not available for credit notes" or add it.

### S-22: Accessibility and small-target issues

- Screen/route: various
- Where: S/sales/document-list.tsx:117-128 (row opens only via the number button; whole-row hover implies clickability); S/estimates/list.tsx:88; S/sales/vocabulary.tsx:78-88 (StatusBadge colour-led); S/contacts.tsx:205-210 (Active/Inactive text colour only, "Active" has no emphasis); S/sales/document-view.tsx:320 (Date via toLocaleString inconsistent with rest); S/sales/document-view.tsx:496-540 (cards not headings); S/money-in/payments.tsx:292-299 ("Open" buttons all read identically but have aria-labels - OK)
- Category: accessibility
- Severity: low
- Effort: S
- Problem: List rows show a hover highlight and pointer-looking row but only the invoice-number text is clickable (small target on desktop); other columns (customer, amount) do nothing. Contact status and overdue date use colour with minimal text difference. The delivery banner (`role="status"`) and void error are fine.
- Suggested fix: Make the whole row clickable (`onClick` on tr with keyboard-accessible link in the number cell); don't rely on colour alone for overdue (add "Overdue" text, partially present already).

## Patterns

- No success feedback mechanism (no toast/snackbar) across all AR mutations: void, send, pause/resume, deactivate, record payment, un-apply, statement send. Count: ~9 actions (S-13, S-10, S-3, S-11).
- Raw ISO dates (YYYY-MM-DD): 8+ screens/components (S-6).
- Decision IDs and bookkeeping jargon ("journal", "ledger", "subledger", "allocation", "control account", "(D-37)", "(D-38)", "dunning", "materialise", "clearing account"): 10+ locations (S-7, S-12, S-15, S-16).
- Destructive or state-flipping one-click actions without confirmation: Un-apply x2, Pause (recurring, dunning), Deactivate contact/processor/policy x3 (S-3, S-13).
- Inconsistent vocabulary for the same concept: Retire (recurring) vs Deactivate (dunning, contacts, processor) vs Pause; "Paid" vs "Settled" vs "Unpaid/Approved" for invoice status; "Payments"/"Money"/"Received"; "Record payment" vs "Apply credit"/"Un-apply" (S-5, S-12, S-14).
- Empty states are plain text without a next-step button: Sales (lists), Estimates, Recurring, Dunning policies, Statements, Payments, Contacts (7 screens) (S-4, S-8, S-9, S-10, S-12, S-18).
- Primary-flow dead ends: invoice -> record payment (S-1), contact -> invoices (S-9), overdue panel -> invoice (S-12), statement -> customer.
- Filters are local component state and are lost on navigation (3 list screens) (S-21).
