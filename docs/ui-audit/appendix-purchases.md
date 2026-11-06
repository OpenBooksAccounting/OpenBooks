# Code sweep — Purchases / AP

Code-read by a Sonnet subagent on 2026-11-06; not browser-verified unless the main audit says so. Paths are relative to `packages/web/src`. See [the audit](2026-11-ui-audit.md).

# Purchases / AP usability sweep (read-only code audit)

Paths below are relative to packages/web/src/. "Verify" = not confirmed in a browser.

### P-1: Bill "Save and submit" posts to the ledger with no confirmation

- Screen/route: Bill editor, /purchases/bills/:id
- Where: screens/purchases/document-editor.tsx:552-560, 394-407
- Category: destructive-safety
- Severity: high
- Effort: S
- Problem: The primary button on a draft bill is labelled "Save and submit" and runs approve immediately: it posts a journal and takes the document out of editing for good. Expenses (expenses.tsx:234) and POs (order-editor.tsx:500) both show an "Approve ...?" dialog first. "Submit" also suggests sending the bill to someone for approval. It says nothing about posting. While in flight the label becomes "Submitting…".
- Suggested fix: Rename it "Approve" (or "Save and approve") and add the same confirm dialog the expense and PO editors use: "Once approved this can't be edited, only voided."

### P-2: Errors from inside a modal appear behind the modal (void, expense approve/discard, others)

- Screen/route: Bill void dialog; Expenses approve/discard dialogs
- Where: screens/purchases/document-editor.tsx:430-446 (failure set, rendered at ~640 on the page), 960-1008 (dialog has no error slot); screens/expenses.tsx:121-123, 137-139, 183 (rowError banner on the page, dialog stays open, no error in the dialog)
- Category: feedback
- Severity: high
- Effort: S
- Problem: The void dialog's own hint says the reversal date "must fall in an open period", so a closed-period refusal is the expected failure. When it happens, the dialog stays open and the ErrorBanner renders in the page behind the overlay. The user clicks "Post the reversal" and appears to get nothing. Expense Approve and Discard behave the same way: the dialog stays open while the error is on the page. (Verify in browser.) The PO and Convert dialogs do this correctly by putting an ErrorBanner inside the dialog.
- Suggested fix: Render `<ErrorBanner error={failure}/>` inside DialogContent for void. Do the same for the expense approve and discard dialogs, or close the dialog on error so the page banner is visible.

### P-3: "New purchase order" silently creates a server draft for the alphabetically-first vendor

- Screen/route: /purchase-orders
- Where: screens/purchase-orders.tsx:115-129, 212-220
- Category: flow
- Severity: high
- Effort: M
- Problem: Clicking New creates a persisted draft PO with `vendors[0]` as the vendor, then opens it. The user never chose a vendor. If they abandon it, an orphan draft stays in the list. If they don't notice the vendor, it is wrong. Every click also writes a record. New bill, by contrast, only navigates to a blank form (purchases.tsx:246).
- Suggested fix: Navigate to a blank "new" editor with the vendor unset, and create on first Save as the bill editor does. Or at least open a vendor picker first.

### P-4: PO list is hidden entirely when the org has no vendors

- Screen/route: /purchase-orders
- Where: screens/purchase-orders.tsx:231-238
- Category: states
- Severity: medium
- Effort: S
- Problem: With zero vendors the whole screen is replaced by one paragraph, and New is disabled with no explanation. Existing POs are hidden if every vendor is archived or removed. The message points to "the Contacts screen" as plain text, not a link.
- Suggested fix: Always show the list. Keep the message as an inline notice with a link to Contacts. Add "New vendor" to the PO editor's vendor Combobox, as the bill editor does.

### P-5: Pay Bills is a two-step flow whose vocabulary is internal ("Build payments", "Building", "rail", "pending-payment queue")

- Screen/route: /pay-bills
- Where: screens/pay-bills.tsx:112-124, 137, 167, 190; screens/pay-bills/vendor-payment-group.tsx:112-122 ("Rail" label), 36-40 (Check/ACH/Wire)
- Category: terminology
- Severity: high
- Effort: M
- Problem: The intro reads "choose a bank account and a rail per vendor, and build the pending-payment queue. Nothing is disbursed here". The headline task, paying bills, ends in a button called "Build payments". Nothing is paid, and the user must go to a different page ("Disbursements") and press Issue. The section is headed "Building". A small-business owner will not know what "rail" means.
- Suggested fix: Rename the concept to "Payment method". Rename the button "Queue payments" or "Review payments". Rename the "Building" section "Payments to create". Merge the nav entries or relabel Disbursements as "Payments to issue". Make the success banner say "Not paid yet - issue them on Disbursements" with a button.

### P-6: Raw bill UUID shown in the payment group when a bill has no vendor reference

- Screen/route: /pay-bills, "Building" group
- Where: screens/pay-bills/vendor-payment-group.tsx:~84 (`bill.reference ?? bill.billId`)
- Category: terminology
- Severity: medium
- Effort: S
- Problem: A bill with no vendor invoice number is listed as its database id (a 32-hex UUID) in the group card.
- Suggested fix: Fall back to our bill number, then to "Bill dated <issue date>". Never show the id.

### P-7: Issuing a payment confirms without amount or bank account and uses internal wording; failures show raw codes

- Screen/route: /disbursements, Issue dialog and batch issue
- Where: screens/pay-bills/issue-dialog.tsx:60-62 ("Refused: <code>"), 103-104 ("Materialises it into a real Payment ... external ach handoff"), 80-83; screens/pay-bills/batch-issue-dialog.tsx:94 (raw `outcome.error`), 106
- Category: destructive-safety
- Severity: high
- Effort: M
- Problem: Issue is the money-moving, irreversible step (check number drawn, journal posted). The dialog never states the amount, the bank account, or which bills it settles. The description says "Materialises it into a real Payment for an external ach handoff". When issue fails, the user sees "Refused: invalid_bank_account" or similar in monospace. The batch dialog does the same per row.
- Suggested fix: Show "Pay $X to <vendor> from <bank account> by <check|ACH|wire>; settles N bills" at the top of the dialog. Map `outcome.error` through presentApiError, or a code-to-sentence table. Replace "materialise" and "handoff" with plain words.

### P-8: Bill capture upload gives no visible result and never updates

- Screen/route: /bill-captures
- Where: screens/bill-captures.tsx:79 (default filter 'extracted'), 108-118 (no success notice), bill-captures/queries.ts (no refetchInterval; invalidation only on mutations)
- Category: feedback
- Severity: high
- Effort: M
- Problem: After "Upload a bill" succeeds, the new capture is in `extracting` status, but the list is filtered to "Needs review", so the file doesn't appear. Nothing says "Uploaded - reading it now". The list never polls, so the user must reload or change the filter to see extraction finish. It looks as if the upload did nothing. (Verify in browser.)
- Suggested fix: On upload success, show a success notice ("<file> uploaded - reading it now"), switch the filter to All or Extracting, and poll the list while any item is `extracting`.

### P-9: "Open in Purchases" after creating a draft from a capture goes to the list, not the draft

- Screen/route: /bill-captures
- Where: screens/bill-captures.tsx:170-187
- Category: flow
- Severity: medium
- Effort: S
- Problem: The success notice has the new bill (`justCreated.id`) but links to `/purchases`. The user must find the bill among the others and then approve it.
- Suggested fix: Link to `/purchases/bills/${justCreated.id}` and label it "Open draft bill".

### P-10: Failed capture shows a raw extraction error string; accepted file types are not stated

- Screen/route: /bill-captures
- Where: screens/bill-captures/capture-list.tsx:~89-93 (`capture.extractionError`); screens/bill-captures.tsx:138, 149 (accept=PDF/PNG/JPEG only in the input)
- Category: terminology
- Severity: low
- Effort: S
- Problem: A backend error text is displayed as-is under the "Failed" pill, with no suggested next step. The Upload button doesn't say which files are accepted. The user learns only after picking a wrong file, and the browser file picker greys out others.
- Suggested fix: Add a hint "PDF, PNG or JPEG". Prefix failures with "Couldn't read this file" plus "Dismiss, or upload a clearer copy".

### P-11: Bill and expense editors validate silently - the Save/Approve button does nothing and the reason is at the bottom

- Screen/route: /purchases/bills/new; Expense dialog
- Where: screens/purchases/document-editor.tsx:375-383, 394-396 (early `return` when `hasProblems`), 882-883 (messages rendered below the line table); screens/expenses/expense-form.tsx:289-290, 421-423 (button disabled, reasons at the bottom)
- Category: forms
- Severity: medium
- Effort: S
- Problem: On a bill, clicking Save draft or "Save and submit" with no vendor does nothing visible. "Choose the vendor this is from." sits under the line items, off-screen on a long form. On the expense dialog the submit is disabled with no tooltip, and the "Choose the employee" message is at the bottom of a scrolling dialog. No field is marked required (Field has no required indicator anywhere in this area).
- Suggested fix: Mark required fields (asterisk or "Required"). Show vendor and date errors on the field itself (Field `error=`). Scroll to or focus the first invalid field on submit. Keep buttons enabled and report what is missing.

### P-12: Internal decision IDs (D-36, D-38) and ledger jargon shown to end users in dialogs and banners

- Screen/route: Bill editor; PO dialogs; Expense dialogs
- Where: screens/purchases/document-editor.tsx:500 ("Approved documents cannot be edited (D-38)."), 916-917 ("...create a new one (D-38)"), 937 ("(D-36)"), 968-970 ("reversing journal ... gapless sequence a lie ... (D-16)"), 1003 ("Post the reversal"); screens/purchase-orders/approve-dialog.tsx:62 and order-editor.tsx:506-507 ("Allocates its gapless number"); screens/purchase-orders/order-editor.tsx:524, 536-537; screens/expenses.tsx:242-243, 273
- Category: terminology
- Severity: medium
- Effort: S
- Problem: Users read "(D-38)" next to the save-status indicator and in notices on every approved bill. Dialogs talk about "reversing journal", "original journal", "gapless", "no number is freed", "nothing in the ledger changes". These are implementation details a small-business owner cannot act on.
- Suggested fix: Strip D-xx references from rendered strings (keep them in code comments). Rewrite in plain words, e.g. Void: "This cancels the bill and reverses its accounting. It stays on record as Void." Button: "Void bill".

### P-13: Approved purchase orders have no way to be cancelled or closed, but the dialog says "discard and re-issue is the correction"

- Screen/route: /purchase-orders/:id (approved or sent)
- Where: screens/purchase-orders/detail-view.tsx:70-105 (actions are Convert, Send, Print only); approve-dialog.tsx:62; order-editor.tsx:506
- Category: flow
- Severity: medium
- Effort: M
- Problem: Only drafts have Discard. After approval the only actions are Convert, Send, Print. The approve warning tells users the correction is "discard and re-issue", which isn't possible for an approved PO. A wrong PO stays open forever. (Verify against server capability.)
- Suggested fix: Add Cancel/Close for approved POs, or reword the warning to match what is possible.

### P-14: Pay Bills payment date is shown as a read-only value labelled like an input

- Screen/route: /pay-bills
- Where: screens/pay-bills.tsx:126-129
- Category: forms
- Severity: medium
- Effort: S
- Problem: "Payment date" renders as plain monospace text (`paymentDate`) and is set to today. Users cannot pay on a future due date, and the label looks like a field they should be able to change. The date is also asked for again on Issue (issue-dialog.tsx:154), so the two dates can disagree.
- Suggested fix: Make it a date input, or remove it here and rely on the Issue dialog date. The date shown on one screen should feed the other.

### P-15: Expenses screen is out of step with the redesigned bills/POs pattern (no search, no summary cards, modal form, raw dates)

- Screen/route: /expenses
- Where: screens/expenses.tsx:142-168 (h1 text-xl, status filter only), expenses/list.tsx:96-97 (`expense.issueDate` raw), 43-73 (row-level Edit/Approve/Discard buttons)
- Category: consistency
- Severity: medium
- Effort: L
- Problem: Bills and POs have summary cards, a search box, an employee/vendor filter, and a routed full-page editor. Expenses have only a status filter, a dialog form, and three buttons in every draft row. The empty state has no "New expense" button. The "Unknown employee" fallback shows when the employee is not loaded.
- Suggested fix: Add search and an employee filter. Add an empty-state call to action. At minimum, fix the heading size and date format; the full redesign can follow.

### P-16: Raw ISO dates (2026-11-06) displayed throughout the area; no shared date formatter

- Screen/route: all lists and detail views
- Where: screens/purchases/document-list.tsx:129-132, 216; purchase-orders/list.tsx:~116-118, 195-199; purchase-orders/detail-view.tsx:162, 224; expenses/list.tsx:96-97; inventory/item-detail.tsx:152; pay-bills.tsx:128 (only ten99/run-detail.tsx:46-49 uses toLocaleString; bill-captures/capture-list.tsx:~110 slices ISO)
- Category: display
- Severity: low
- Effort: M
- Problem: Dates read as 2026-11-06 in mono font. It is unambiguous but not how owners read dates, and it is inconsistent with the one place that formats (1099 run).
- Suggested fix: Add one `formatDate()` helper in lib/ (for example "Nov 6, 2026") and use it in these tables. Keep ISO in date inputs.

### P-17: Inventory movement ledger leaks document ids and enum values

- Screen/route: /inventory/:itemId
- Where: screens/inventory/item-detail.tsx:158-164
- Category: terminology
- Severity: medium
- Effort: S
- Problem: The "Source" column renders `${sourceDocType} · ${sourceDocId}`, such as "bill · 7c1f…" with a raw UUID, in small grey text. It isn't linked to the bill or invoice. "True-up" is an unexplained movement type.
- Suggested fix: Show "Bill INV-0012" (or the document number) as a link, using the source type to build the route. Add a tooltip or description for "True-up".

### P-18: Adjust stock is refused until a hidden setting is configured; "Adjust stock" posts immediately with no confirmation

- Screen/route: /inventory
- Where: screens/inventory/inventory.tsx:60-71 (settings collapsed), screens/inventory/settings-panel.tsx:46; adjustment-form.tsx:282, 293 ("The server prices the movement; nothing here estimates it.")
- Category: flow
- Severity: medium
- Effort: S
- Problem: The settings description says "A count or write-off is refused until one is nominated", but the setting is behind a collapsed button at the bottom of the page. The first stock adjustment fails with a server error and the user has to guess where to fix it. The dialog description is implementation talk. There is no preview of the value impact before posting.
- Suggested fix: Show a notice with a link to the setting when no shrinkage account is set (or ask for the account inside the dialog). Reword the dialog description in plain words.

### P-19: 1099 "E-file (manual)" and "Generate 1099s" lack explanation and confirmation

- Screen/route: /ten99, /ten99/runs/:id
- Where: ten99/run-detail.tsx:121-130 (label; reason for disabled only in `title`), 108-118 ("Submitted via {efileProvider} - {efileRef}" raw); ten99/worksheet.tsx:65-76 (`title` tooltip is the only reason Generate is disabled), 50
- Category: destructive-safety
- Severity: medium
- Effort: S
- Problem: "E-file (manual)" is ambiguous: users cannot tell whether it files with the IRS or just records that they did. It has no confirmation, and a run cannot be e-filed again afterwards. Generate 1099s creates an immutable run with no confirmation. Why Generate or E-file is disabled shows only as a hover `title`, which touch users never see. The "$600 NEC default" is hard-coded text.
- Suggested fix: Rename to "Mark as e-filed" (or explain it in plain text). Add a confirm dialog for both. Show the disabled reason as visible helper text.

### P-20: Disbursements / Pay Bills empty states have no next action; naming of the same concept differs

- Screen/route: /disbursements, /pay-bills
- Where: screens/pay-bills/pending-payments-table.tsx:101, 194 ("Nothing is queued."); pay-bills/payable-bills-table.tsx:107, 341 ("Nothing is payable right now."); shell/nav.ts "Pay bills" / "Disbursements"; screens/disbursements.tsx:43, 72-80
- Category: states
- Severity: medium
- Effort: S
- Problem: Both empty states are a single flat line with no link. The disbursements default filter is "Open", so after issuing everything the page reads "Nothing is queued" with no hint that Issued/All exist. The same object is "pending payment", "disbursement", "payment" and "queue" in different places. The intro says "Issuing materialises a real Payment".
- Suggested fix: Empty states: "No payments waiting. Go to Pay bills to start one" (with link). Pick one noun, for example "Payments to issue", and use it in the nav, headings and dialogs.

### P-21: Page heading size and structure differ across sibling screens

- Screen/route: Purchases area
- Where: text-2xl: purchases.tsx:242, purchase-orders.tsx:204, ten99-center.tsx:~72; text-xl: expenses.tsx:146, pay-bills.tsx:112, disbursements.tsx:~72, bill-captures.tsx:132, inventory.tsx:31, ten99/run-detail.tsx:~100. Sales uses 2xl (sales.tsx:292).
- Category: consistency
- Severity: low
- Effort: S
- Problem: Page titles jump between sizes as users move between nav items. Bills and POs use the new style; everything else is the old one. Titles also differ from nav labels: "Bill capture" (nav) vs "Bill captures" (title); "Pay bills" vs "Disbursements".
- Suggested fix: Use a shared PageHeader component (title, description, primary action) and set the size once.

### P-22: Line-level dimension picker shows an unexplained "reporting dimensions" empty state

- Screen/route: Bill and PO line editors, "Dimensions (N)" expander
- Where: dimensions/line-dimensions.tsx:~108-112
- Category: states
- Severity: low
- Effort: S
- Problem: When none exist the expander shows "This organization has no reporting dimensions yet." There is no explanation of what dimensions are (classes, locations, projects) and no link to create them. "Not tagged" is shown for every unselected value.
- Suggested fix: Use plain wording and link to where dimensions are created. For example: "Tag lines by project, location, etc. - set these up in Settings".

### P-23: After a bill is approved there is no path to pay it

- Screen/route: /purchases/bills/:id (approved)
- Where: screens/purchases/document-editor.tsx:511-531 (read-only actions: Print, Void; Apply credit for credits), 914-919
- Category: flow
- Severity: medium
- Effort: S
- Problem: The approved bill page shows Void and Print only. The most natural next step, paying it, has no button or link, and no cue that it lives under Pay bills. The expense list does carry a "Payable via Pay Bills." hint, so bills are inconsistent. The approve action itself shows no "Bill approved" confirmation, since the page just flips to read-only.
- Suggested fix: Add a "Pay this bill" button linking to /pay-bills (preselected if possible) on approved or part-paid bills, and a brief success notice on approve.

### P-24: Compact "Save and send" label on the PO editor does not match what it does

- Screen/route: /purchase-orders/:id (draft, phone)
- Where: screens/purchase-orders/order-editor.tsx:233, 252-254, 500-517
- Category: terminology
- Severity: low
- Effort: S
- Problem: On a phone the primary button is "Save and send", but it opens an "Approve this purchase order?" confirmation and numbers the PO; sending is a separate dialog afterwards. Desktop says "Approve & Send".
- Suggested fix: Use the same label on both ("Approve"), or make the dialog title match.

### P-25: Icon-only / glyph controls

- Screen/route: Expense form line removal
- Where: screens/expenses/expense-form.tsx:~394-401 ("✕" Button with aria-label)
- Category: accessibility
- Severity: low
- Effort: S
- Problem: Labelled for screen readers (OK), but it is a bare "✕" with no tooltip, next to a Quantity field. Minor. Other areas inspected (checkboxes, rail selects, row buttons) had proper aria-labels.
- Suggested fix: Add `title="Remove line"`, or use the shared remove-line control from the bill editor.

## Patterns

- Internal terms leaked into user-visible copy (decision ids D-xx, journal, ledger, gapless, rail, disburse, materialise, handoff, reversal): about 14 strings in 9 files (P-5, P-6, P-7, P-12, P-17, P-20, P-24).
- Errors raised from inside a modal are not shown inside the modal: 2 screens, 5 dialogs (P-2).
- Raw backend codes or strings shown to users: capture extractionError, issue "Refused: <code>", batch outcome.error, ids as labels (P-6, P-7, P-10, P-17), 5 places.
- Irreversible posting actions without confirmation: bill approve (P-1), 1099 generate and e-file (P-19), stock adjust (P-18). Expense and PO approvals do confirm, so the pattern is inconsistent.
- No required-field indicator and validation messages far from the control: every form in the area, 4 forms (P-11).
- Raw ISO dates in all tables: about 10 locations, no shared formatter (P-16).
- Heading size differs between the redesigned screens (2xl) and the rest (xl): 6 screens (P-21).
- Empty states with no call to action: pay bills, disbursements, inventory, PO (no vendors), expenses (P-4, P-15, P-20).
- Redesign parity: bills and POs have cards, search, filters and routed editors. Expenses, bill captures, disbursements and inventory are on the older table-and-dialog pattern (P-15, P-20, P-21).
- Disabled-button reasons only in `title` tooltips: 1099 (2), expense submit (1) (P-11, P-19).
