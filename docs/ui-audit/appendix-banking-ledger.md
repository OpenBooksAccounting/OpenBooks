# Code sweep — Banking, ledger & reports

Code-read by a Sonnet subagent on 2026-11-06; not browser-verified unless the main audit says so. Paths are relative to `packages/web/src`. See [the audit](2026-11-ui-audit.md).

# Usability sweep: Banking, Ledger, Reports (code audit, no browser)

Paths are relative to packages/web/src unless noted. "(verify in browser)" = inferred from code, not seen running.

### B-1: Journals list shows only the oldest page, with no way to reach newer entries

- Screen/route: Journals, /journals
- Where: screens/journals/journals-list.tsx:135-139, screens/journals/queries.ts:51-58
- Category: flow
- Severity: high
- Effort: M
- Problem: The list fetches one page, oldest first, and ignores the cursor. A footnote says "the most recent entries are on a later page", but there is no Next or Load more control. Once an org has more than one page of journals, the user cannot see or open their latest entries from the list. The list also has no search, date or memo filter, no amount column, and no "New entry" button.
- Suggested fix: Sort newest first, add Load more or pagination using nextCursor, and add a date and memo filter. Add a "New journal entry" button linking to /journal-entry. Show the total debit amount per row.

### B-2: Matched-lines list is silently truncated (no Load more)

- Screen/route: Banking > Match > Matched tab, /banking/match
- Where: screens/banking-match/matching-screen.tsx:484-566 (compare the To-match view at :424-435, which has Load more)
- Category: states
- Severity: high
- Effort: S
- Problem: MatchedView flattens the pages but never renders fetchNextPage or hasNextPage. Any lines beyond the first page can never be reviewed or undone. The user sees a list that looks complete.
- Suggested fix: Add the same "Load more lines" button as ToMatchView, plus a "N loaded" count. Consider search and date filtering, since Undo only works on lines the user can reach.

### B-3: Accepting a match gives no confirmation and can double-fire

- Screen/route: Banking > Match, /banking/match
- Where: screens/banking-match/matching-screen.tsx:224-239 (accept), :293-300 (Enter key), banking-match/line-row.tsx:117-126 (Accept button)
- Category: feedback
- Severity: high
- Effort: S
- Problem: Accept and the Enter shortcut post a journal, but they never check clear.isPending, and each call mints a new idempotency key. Pressing Enter twice, or double-clicking Accept, can post twice before the first response removes the row. On success the row just disappears, with no message saying what was posted (which account, which invoice). A user working from the keyboard cannot tell whether Enter did anything.
- Suggested fix: Ignore accept while a clear for that line is in flight, and disable the row's buttons and show "Matching..." while pending. Show a toast or inline status such as "Coded to Office Supplies - Undo". Keep the key stable per line while pending.

### B-4: Deferred lines are client-only and vanish on reload, with an unhelpful empty state

- Screen/route: Banking > Match, /banking/match
- Where: screens/banking-match/matching-screen.tsx:178, :336-343, banking-match/line-row.tsx:143-145
- Category: states
- Severity: medium
- Effort: M
- Problem: "Defer" hides the line in component state only. After a refresh or tab switch the line is back, and the screen tells the user to "Reload to bring the deferred lines back". There is no way to see or restore deferred lines without a reload. "Defer" does not say it is temporary and local. The empty state "No uncleared lines. This statement is fully matched." has no next step (go reconcile, or import).
- Suggested fix: Rename to "Skip for now". Add a "Show N skipped" toggle that restores them. Make the all-done empty state say "All caught up" with a primary "Go to Reconcile" button and a secondary "Import another statement".

### B-5: Banking journey (Accounts, Import, Match, Reconcile) has no next-step guidance and no shared bank-account selection

- Screen/route: Banking section, /banking/*
- Where: screens/banking/index.tsx:34-39 (tab order, landing on Match), bank-import/import-progress.tsx:96-101, reconciliation/session-detail.tsx:196-200, banking-match/matching-screen.tsx:94-107
- Category: flow
- Severity: high
- Effort: M
- Problem: Each tab owns its own bank-account picker, so the user re-picks the account on every tab. After "Statement imported" the only buttons are "Import another file" and "Done", and Done just clears the form. It does not take the user to Match. When Finalise is disabled the hint says "Clear the missing lines on the matching screen" with no link. A first-run user lands on Match, sees an empty picker saying "No bank accounts. Add one before matching.", and has no button to Accounts. Nothing shows the user where they are in the import, match, reconcile sequence.
- Suggested fix: Hold the selected bank account in the /banking wrapper (or a ?account= query param) and share it across tabs. After import, show a primary "Match N new lines" button. In Reconcile, link "Go to Match". On first run, if there are no bank accounts, show a setup empty state with a "Register bank account" button. Add a status line per tab such as "12 lines to match".

### B-6: Internal acceptance-criteria and decision ids leak into user-facing copy

- Screen/route: Import, General ledger, Posted journal
- Where: screens/bank-import/import-progress.tsx:68 and :92, screens/bank-import/preview.tsx:40 ("(E1)"); screens/reports/general-ledger.tsx:193 ("(B4)"); screens/journal-entry/posted-entry.tsx:94 ("(D-02)")
- Category: terminology
- Severity: medium
- Effort: S
- Problem: Users read "the parse is all-or-nothing (E1)", "Opening plus movement equals closing (B4)" and "Both remain in the books (D-02)". These are roadmap ids that mean nothing to a business owner and look like error codes.
- Suggested fix: Strip every "(E1)/(B4)/(D-nn)" from rendered strings. Grep screens for parenthesised ids inside JSX text and move them into code comments.

### B-7: Reconciliation history shows raw user UUIDs and raw ISO timestamps

- Screen/route: Banking > Reconcile > session detail
- Where: screens/reconciliation/session-detail.tsx:311 and :313
- Category: display
- Severity: medium
- Effort: S
- Problem: Each history event reads "by 7f3c9a2e-..." (event.actorUserId) with a raw "2026-11-06T14:03:11.000Z" timestamp. Who finalised or reopened a reconciliation is the whole point of this log, and the user cannot read it.
- Suggested fix: Resolve the actor to a member display name (the /v1/members lookup already exists in reports/audit.tsx) and format the time with toLocaleString. Fall back to "Removed user".

### B-8: Finalising a reconciliation has no confirmation, and its consequences are small print

- Screen/route: Banking > Reconcile
- Where: screens/reconciliation/session-detail.tsx:169-203
- Category: destructive-safety
- Severity: medium
- Effort: S
- Problem: "Finalise reconciliation" is a primary button that freezes the lines. Reopening later needs a permission and a typed reason. The consequence ("freezes the lines this session covered") is in 12px grey text. One click commits it, and there is no success banner. The panel silently turns into the Reopen panel.
- Suggested fix: Open a confirm dialog that states the statement balance and the line count, and what will be locked. On success show "Reconciled to <date>" with a link to the Report tab.

### B-9: Reconciliation vocabulary is accountant-only, and the open dialog has no defaults or help

- Screen/route: Banking > Reconcile
- Where: screens/reconciliation/reconciliation.tsx:73-77, reconciliation/balances.tsx:123-203, reconciliation/open-session-dialog.tsx:80 (endDate '') and :178-215
- Category: terminology
- Severity: medium
- Effort: M
- Problem: The copy uses "unpresented cheque", "reconciling difference", "cleared balance", "uncleared amount", "credit-normal account" and "normal frame" with no plain-English lead-in. The Open dialog starts with a blank end date and a blank closing balance, with no hint of where on the bank statement to find it and no required markers. The submit button is disabled with no reason. The detail panel renders below the sessions list, so after opening a session it may be below the fold (verify in browser).
- Suggested fix: Lead with one plain sentence ("Check that your books match your bank statement"). Default the end date to the last day of the previous month and say "Use the ending balance printed on your statement". Scroll the detail into view on select. Replace "credit-normal frame" text with "For credit cards, a positive number means you owe this amount."

### B-10: Posting a journal entry has no confirmation, no success toast, and no leave-page guard

- Screen/route: Journal entry, /journal-entry
- Where: screens/journal-entry/draft-editor.tsx:380-416 (Post), :198-221 (save). No beforeunload or useBlocker anywhere in src
- Category: destructive-safety
- Severity: medium
- Effort: M
- Problem: "Post entry" is a primary button sitting next to Save draft. It writes an immutable ledger entry (the posted view says it can never be edited), but it fires immediately with no summary of debits, credits and date. Unsaved edits are lost if the user navigates away, because there is no autosave and no unsaved-changes prompt. "New entry" creates a server draft immediately, even if the user abandons it, so the drafts list fills with empty "Untitled" items.
- Suggested fix: Add a confirm step: "Post 2 lines, total $1,200.00 dated 2026-11-06? This can only be corrected by a reversal." Add a navigation blocker when dirty. Consider creating the draft lazily on first Save.

### B-11: Journal entry form does not mark required fields and only validates at post time

- Screen/route: Journal entry editor
- Where: screens/journal-entry/draft-editor.tsx:262-311, screens/journal-entry/line-row.tsx
- Category: forms
- Severity: medium
- Effort: M
- Problem: Entry date, account and amounts are required, but nothing is marked required. Errors come from the server after Post is clicked, shown in a banner at the top plus per-line messages. The live balance bar is good. It does not say "Add a line" when only one line exists, and a one-sided entry is only reported after the round trip.
- Suggested fix: Add a required indicator to FieldLabel (see Patterns). Show client-side hints from the existing totals: "Add at least two lines", "Line 2 needs an account", and disable Post with a tooltip reason until the entry balances.

### B-12: Posted entry shows a raw UUID, raw ISO date, and a mislabelled Back button; reversal chain is a dead end

- Screen/route: Journals > journal detail, /journals/:id, and Journal entry after post
- Where: screens/journal-entry/posted-entry.tsx:211-215 (dl with journalId), :288 ("Back to drafts"), :256-259 (falls back to raw dimension id), no link for reversedByJournalId
- Category: display
- Severity: medium
- Effort: S
- Problem: The header shows "Journal 3e9f...-uuid" instead of "Entry #42". The button reads "Back to drafts" even when the user came from the Journals list (it goes to the list). A reversed entry says "A later reversing entry has undone it" but gives no link to that entry, and a reversal gives no link to the original. The date is raw ISO. Tags fall back to showing dimension value ids.
- Suggested fix: Show the sequence number as the title ("Journal entry #42"). Label the button by origin ("Back to journals" or "Back to drafts"). Add "View reversal" and "View original" links. Hide the UUID or move it under a "Details" disclosure.

### B-13: General ledger entries are not clickable; there is no path from a ledger line to the journal or source document

- Screen/route: Reports > General ledger
- Where: screens/reports/general-ledger.tsx:288-289 (EntryRow shows sequenceNumber as plain text)
- Category: flow
- Severity: medium
- Effort: M
- Problem: Reports drill nicely from a P&L, balance-sheet or trial-balance line into the general ledger, but the trail stops there. The "Entry" number is plain text, so a user cannot open the journal, see its other lines, or reach the invoice or bill behind it. Bank lines on the Matched list also have no link to their journal.
- Suggested fix: Make Entry a link to /journals/:journalId (the route exists). Where the journal source is an invoice, bill or payment, link to that document. Do the same on Matched lines.

### B-14: Reports page opens on Trial balance, over an unbounded date range, and the view is not in the URL

- Screen/route: Reports, /reports
- Where: screens/reports.tsx:113 (default view 'trial-balance'), screens/reports/filters.ts:67-76 (from = '', to = today), screens/reports.tsx:131-153 (8 flat toggle buttons)
- Category: flow
- Severity: medium
- Effort: M
- Problem: A small-business owner opens Reports and gets a Trial Balance, an accountant's report. The P&L defaults to "from the ledger's beginning" to today, which is an all-time total unless the user notices the empty From date. There are no date presets (This month, Last quarter, This year). The selected report and filters live in component state, so refresh, Back, and sharing a link all reset to Trial balance. All eight reports sit in one undifferentiated toggle row, with accountant-only items (Trial balance, Audit, General ledger) next to everyday ones.
- Suggested fix: Default to Profit and loss with "This year to date". Add a presets dropdown. Put the report and filters in the URL (/reports/profit-and-loss?from=...). Group the picker into "Everyday" (P&L, Balance sheet, Cash flow, Budget vs actual) and "Accountant" (Trial balance, General ledger, Audit).

### B-15: Dates and range text are raw ISO strings; there is no shared date formatter

- Screen/route: Reports, Banking, Journals, Fixed assets, Recurring journals
- Where: screens/reports/layout.tsx:44-48 ("2026-01-01 to 2026-11-06, both inclusive"), screens/reports/trial-balance.tsx:73, screens/banking-match/line-row.tsx:82, screens/banking-match/matching-screen.tsx:540, screens/journals/journals-list.tsx:115, screens/fixed-assets/list.tsx:94, screens/recurring-journals/list.tsx (nextRunDate); only statement-packages.tsx and customer-statements.tsx format dates for humans
- Category: display
- Severity: medium
- Effort: M
- Problem: Dates render as monospaced "2026-11-06" almost everywhere, while "Posted" columns use toLocaleString and Statement packages uses "Nov 6, 2026". The same screen can mix both. Range text such as "the ledger's beginning to every posting to date, both inclusive" reads like a spec.
- Suggested fix: Add one `formatDate(iso)` in money/ or lib/ (the calendar-date parser in statement-packages.tsx is the model) and use it for display. Keep ISO only in date inputs. Rewrite describeRange as "Jan 1, 2026 - Nov 6, 2026".

### B-16: Report amounts are coloured green/red by sign, which implies good/bad and relies on colour

- Screen/route: All reports, reconciliation balances, bank lines
- Where: screens/reports/cells.tsx (Amount: text-amount-positive / text-amount-negative), screens/reconciliation/balances.tsx:62-66, screens/banking-match/line-row.tsx:88-95, screens/reports/budget-vs-actual.tsx:317-319
- Category: accessibility
- Severity: medium
- Effort: M
- Problem: Every positive figure is green and every negative is red, including expenses, liabilities and trial-balance credits, where "positive" is not "good". On Budget vs actual the variance colour follows the number's sign, not whether it is favourable (the code comment says positive is favourable, which flips for revenue vs expense lines). Negative numbers rely on a leading "-" plus colour. There is no parentheses convention, so a "-" can be missed. Red/green only is hard for colour-blind users.
- Suggested fix: Use neutral text for balances on statements. Reserve green/red for variance and net-change cells, and add a word or icon ("Over budget", "Under"). Consider showing negatives as (1,234.00) in statements.

### B-17: Cash-flow projection "Horizon" input can't be edited normally

- Screen/route: Reports > Cash-flow projection
- Where: screens/reports/cash-flow-projection.tsx:138-153
- Category: forms
- Severity: medium
- Effort: S
- Problem: The number input is controlled and ignores any value outside 1-HORIZON_MAX, including the empty string. A user who selects the field and presses Backspace to type a new number sees nothing change, because the clear is rejected. The labels "Bucket" and "Horizon (buckets)" are also internal terms.
- Suggested fix: Keep a local string draft and commit on blur or when valid. Relabel "Group by" (weekly/monthly) and "Look ahead (weeks/months)".

### B-18: Budgets: switching period or dimension silently discards typed amounts; save gives no confirmation; no default period

- Screen/route: Budgets, /budgets
- Where: screens/budgets.tsx:115, :165, :179, :193 (setPendingEntries(new Map())), :208 ("Choose a fiscal period to begin"), :52 (periodId starts null)
- Category: destructive-safety
- Severity: medium
- Effort: M
- Problem: Changing the period, dimension or value clears all unsaved edits with no warning. After "Save budgets" the grid just remounts, with no "Saved" message. A user must pick a period before seeing anything, and budgets are one period at a time (twelve passes for a year, no copy-forward or "apply to all months"). The Budget vs actual report, by contrast, defaults to the current period.
- Suggested fix: Default to the current fiscal period (reuse defaultPeriodId from reports/budget-vs-actual.tsx). Warn or auto-save when leaving a dirty grid. Show "Budgets saved" with a count. Add "Copy from last period" and "Fill across the year".

### B-19: Budget and fiscal-period dependency is a dead end when no periods exist

- Screen/route: Budgets and Reports > Budget vs actual
- Where: screens/reports/budget-vs-actual.tsx:118-122 ("Generate one from Settings"), screens/budgets.tsx:150-160 (empty select, no explanation)
- Category: states
- Severity: medium
- Effort: S
- Problem: With no fiscal periods, Budgets shows an empty "Choose a period..." select and no explanation. Budget vs actual says to generate one "from Settings" with no link.
- Suggested fix: Show an empty-state card on both ("Set up your fiscal year first") with a button linking to the period settings screen.

### B-20: Accounts: normal balance is a separate required choice that is not defaulted from Type, and parents show codes only

- Screen/route: Chart of accounts, /accounts
- Where: screens/accounts/account-dialogs.tsx:264-290 (Type and Normal balance fields), screens/accounts/account-table.tsx:85 ("Rolls up into {parent.code}")
- Category: forms
- Severity: medium
- Effort: S
- Problem: A small-business owner must pick "Normal balance: debit/credit" with the hint "Stored, never derived from the type". Picking Asset does not pre-select Debit, so the user must know accounting. Table rows say "Rolls up into 6000" with no name. The Cash-basis column shows "Unclassified" in warning colour on every account until classified, which reads as an error. The chart shows no balances and has no link to an account's ledger.
- Suggested fix: Preselect Debit for asset/expense and Credit for the rest, changeable under an "Advanced" disclosure. Show the parent name. Add a Balance column and make the account name link to General ledger for that account.

### B-21: Recurring journals: "Retire", "Pause", "materialise" and "automation actor" vocabulary

- Screen/route: Recurring journals, /recurring-journals
- Where: screens/recurring-journals/list.tsx:120-130, screens/recurring-journals/deactivate-dialog.tsx:42-60, screens/recurring-journals/vocabulary.ts (MATERIALIZATION_MODE_LABELS / EXPLANATIONS)
- Category: terminology
- Severity: low
- Effort: S
- Problem: Three terms for stopping: Pause (list), Retire (danger button), and "deactivate" elsewhere (bank accounts, accounts). The dialog says "The engine stops materialising journals" and the explanation says "posts directly under the org's automation actor". The "Each cycle" column prints "Draft - land for review each cycle". The Retire dialog says it "cannot be undone from here".
- Suggested fix: Use "Stop repeating" and "Pause". Use "Create a draft each time (review before it posts)" and "Post automatically each time". Drop "engine", "materialise" and "actor". Pick one deactivation verb app-wide.

### B-22: Deactivating a bank account has no confirmation; bank-account copy is jargon-heavy

- Screen/route: Banking > Accounts
- Where: screens/bank-accounts/bank-accounts.tsx:43-51 (toggleActive fires immediately), :58-61 and :183 ("Bank identifier"), screens/bank-accounts/create-dialog.tsx:171-173 ("OFX's ACCTID")
- Category: destructive-safety
- Severity: low
- Effort: S
- Problem: "Deactivate" fires with one click, and the account disappears from every banking picker. The intro says "a ledger account plus the metadata a statement import needs". The create form asks for a "Bank's account identifier" with the hint "OFX's ACCTID". The empty state has no button, though "Register bank account" sits in the page header.
- Suggested fix: Confirm with a sentence about what stops. Replace the intro with "Add the bank accounts and credit cards you want to import and reconcile". Hint the identifier as "Usually the account number on your statement (optional)". Put the "Register" button in the empty state.

### B-23: Bank feeds screen is Stripe/secrets jargon and errors are raw

- Screen/route: Bank feeds, /bank-feeds
- Where: screens/bank-feeds/index.tsx:89-93, screens/bank-feeds/connect-dialog.tsx:201 and :281-283, screens/bank-feeds/list.tsx:113-117 ("Last sync failed: {connection.lastSyncError}"), screens/bank-feeds/index.tsx:188-190 (Disconnect confirm is a primary button, not danger)
- Category: terminology
- Severity: medium
- Effort: M
- Problem: The page asks for "your own Stripe Financial Connections credential" and a "restricted key ... stored through the secrets provider". A normal user does not know what to do. lastSyncError prints whatever the server stored, which may be a raw provider message. Nav puts it under Banking but the Banking tabs do not link to it, so it is hard to discover. The no-feeds state says only "No bank feeds connected yet." with no explanation of when to use it.
- Suggested fix: Add a plain-language lead ("Automatically pull transactions from your bank. Needs a Stripe account"). Map known sync errors to a friendly message plus "Reconnect". Add a Feeds link or button on the Banking Accounts tab. Make Disconnect confirm a danger button.

### B-24: Statement packages: blank dates, no presets, and no confirmation that a package was generated

- Screen/route: Reports > Statement packages, /statement-packages
- Where: screens/statement-packages.tsx:75-76 (periodStart/periodEnd ''), :37 ("Org default" basis), :103-112 (onSuccess only clears the form)
- Category: forms
- Severity: low
- Effort: S
- Problem: A user must type two dates from scratch, with no "Last month/quarter/year" choices. "Generate package" gives no success message and no direct download link. The new row just appears in the table below. "Org default" basis is a jargon option.
- Suggested fix: Add period presets and default to the last full month. After success show "Package ready - Download PDF". Label the basis option "Use my default (Accrual)".

### B-25: Audit report shows raw action tokens and actor types (verify in browser)

- Screen/route: Reports > Audit
- Where: screens/reports/audit.tsx:266 (actor.type), :268 ({entry.action}), :270 (reference)
- Category: terminology
- Severity: low
- Effort: S
- Problem: Action and actor type are printed as returned by the API (probably snake_case such as `journal_posted` and `user`/`agent`). The audit report also has its own copy of the date controls and labels (From/To, "Actor") that differ from the main report controls ("As at", "Slice by").
- Suggested fix: Add a label map for the action values, and render actor types as "Person", "Automation", "AI agent". Reuse the shared DateControl.

### B-26: Reports "Slice by", "Basis", "Unassigned" terms with no explanation; cash basis state leaks across tabs (verify in browser)

- Screen/route: Reports toolbar; Budget vs actual
- Where: screens/reports/controls.tsx (labels "Slice by", "Basis", "Filters", "Unassigned"), screens/reports/cells.tsx (GroupHeading: "lines carrying no value on this axis"), screens/reports/budget-vs-actual.tsx:90 (uses state.basis though the tab shows no Basis control)
- Category: consistency
- Severity: low
- Effort: M
- Problem: "Slice by" and "axis" are internal dimension terms. Basis (Accrual or Cash) has a toggle on P&L only, but the filter state is shared, so switching to Cash on P&L and then opening Budget vs actual (which has no Basis control) may silently run on cash. Controls differ on every tab: the Hide zero rows checkbox only appears where ReportControls does, and three tabs have no Export button.
- Suggested fix: Rename to "Break down by" with a short hint ("Class, location, project..."). Say what Accrual vs Cash means in a tooltip. Show a Basis badge on Budget vs actual and clear or lock the shared basis for tabs that ignore it.

### B-27: Fixed assets: jargon and heavy first form

- Screen/route: Fixed assets, /fixed-assets
- Where: screens/fixed-assets.tsx (intro paragraph: "daily depreciation sweep ... compute the whole schedule once"), screens/fixed-assets/asset-form.tsx:232-270 (three account pickers), :288-320 (salvage value, in-service date)
- Category: terminology
- Severity: low
- Effort: M
- Problem: The register form asks a small-business owner for an asset account, accumulated depreciation account, depreciation expense account, salvage value, in-service date and method, all on one dialog. The intro describes the system's sweep job rather than what the page does for the user. "Register asset" is disabled while reference data loads or if it fails, with no reason.
- Suggested fix: Lead with "Track equipment and vehicles and have depreciation posted automatically". Put the accounts under "Accounting accounts (defaults filled in)". Add a plain-English line under Method ("Equal amount every month" vs "Larger deductions early").

### B-28: Match screen empty and keyboard-hint states are weak for new users

- Screen/route: Banking > Match
- Where: screens/banking-match/matching-screen.tsx:102 and :107, :360-362 (shortcut hint), screens/banking-match/line-row.tsx:131-133, :136-146
- Category: states
- Severity: low
- Effort: S
- Problem: With no bank account chosen, the screen shows only "Pick a bank account to start matching its statement." Keyboard shortcuts are described in 12px grey text. A row's buttons are Correct, Multiple entries and Defer, which are unclear verbs ("Correct" actually means "Choose a different account"). "Nothing in the books resembles this line" is followed by no primary action. The UI has no "Create a rule" or "Add expense/bill" path from an unmatched line.
- Suggested fix: Rename Correct to "Categorize..." and Multiple entries to "Split...". Make the primary button on an unmatched line "Categorize". Remember the last bank account. Surface the shortcuts via a "?" help popover.

### B-29: No success feedback pattern for mutations across the area

- Screen/route: Banking, Budgets, Reconciliation, Statement packages, Accounts
- Where: screens/budgets.tsx:107-117, screens/statement-packages.tsx:103-112, screens/reconciliation/session-detail.tsx:184-195, screens/bank-accounts/bank-accounts.tsx:43-51, screens/accounts.tsx (create/update/activation onSuccess just close dialogs), screens/banking-match/matching-screen.tsx
- Category: feedback
- Severity: medium
- Effort: M
- Problem: Nearly every mutation reports success by silently closing a dialog or re-rendering. There is no toast or "Saved" confirmation component in components/. Users cannot tell whether a save, finalise, generate or deactivate worked, especially for async imports and generated PDFs.
- Suggested fix: Add a small Toast or live-region component to components/ and call it from each mutation's onSuccess with a past-tense message and, where useful, an Undo or View link.

## Patterns

- Raw ISO dates (YYYY-MM-DD, or ISO timestamps) rendered to users: about 14 sites; the only human-formatted dates are in statement-packages.tsx and customer-statements.tsx. No shared formatter exists. (B-7, B-15)
- No required-field indicator: `FieldLabel` (components/field.tsx:77-84) has no `required` support; 10+ forms in this area (journal entry, reconcile open, accounts, bank accounts, new transaction, fixed assets, statement packages, budgets) rely on disabled submit buttons with no explanation. Optional is marked inconsistently ("(optional)" in the label, "Optional." in hints). (B-9, B-11, B-24)
- No success toast: 0 mutation sites in the area use a confirmation component; 8+ close a dialog silently. (B-29, B-3, B-8, B-18)
- Internal ids in copy: "(E1)" x3, "(B4)" x1, "(D-02)" x1 in rendered text. (B-6)
- Unconfirmed one-click state changes: bank-account deactivate, accept match, post journal, finalise reconciliation, account deactivate. Only bank-feed disconnect, journal discard, journal reverse, recurring retire, fixed-asset dispose and match undo have dialogs. (B-3, B-8, B-10, B-22)
- Dead-end lists with no drill-through: general-ledger entries, matched bank lines, reversed/reversal journals, accounts table (no balance or ledger link), reconciliation "clear lines" hint. (B-12, B-13, B-20, B-5)
- Pagination gaps: journals list (no next page), matched lines (no Load more); other lists use Load more correctly. (B-1, B-2)
- Accountant vocabulary without plain-English lead-in on owner-facing screens: normal balance, cleared/uncleared, unpresented cheque, accumulated depreciation, salvage value, trial balance, "Slice by", "dimension", "materialise", "automation actor". 10+ sites. (B-9, B-20, B-21, B-26, B-27)
- Inconsistent verbs for the same action: Deactivate (bank accounts, accounts), Disconnect (feeds), Retire (recurring), Pause, Dispose, Undo/Reverse (matching vs journals). (B-21, B-22)
- Local state instead of URL: Reports view and filters, journal-entry drafts view, banking sub-screens' account selections. (B-5, B-14)
- Good, worth keeping: journal-entry live balance indicator, ErrorBanner/Refusal mapping with retry, discard/reverse/dispose dialogs that explain consequences, report drill-through from statements to the general ledger, aria-labels on per-row buttons.
