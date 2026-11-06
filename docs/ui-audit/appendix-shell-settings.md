# Code sweep — Shell, settings & admin

Code-read by a Sonnet subagent on 2026-11-06; not browser-verified unless the main audit says so. Paths are relative to `packages/web/src`. See [the audit](2026-11-ui-audit.md).

# Usability sweep: shell, shared components, onboarding/auth, settings, admin screens

## Nav map

Source: `packages/web/src/shell/nav.ts:46-205`. Header-links are section titles that are themselves links. Sidebar is always fully expanded (no collapse). Total links for an Owner: 6 headers + 29 children = 35, in one scrolling list.

- Sales (-> /sales): Estimates /estimates, Recurring invoices /recurring-invoices, Dunning /dunning
- Purchases (-> /purchases): Purchase orders /purchase-orders, Expenses /expenses, Bill capture /bill-captures, Pay bills /pay-bills, Disbursements /disbursements
- Banking (-> /banking): Money /money, Bank feeds /bank-feeds, Payment processing /processing
- Accounting (inert title): Accounts /accounts, Journal entry /journal-entry, Journals /journals, Recurring journals /recurring-journals, Fixed assets /fixed-assets, Inventory /inventory
- Reports (-> /reports): Statement packages /statement-packages, Customer statements /customer-statements, Budgets /budgets, 1099 Center /ten99
- Contacts (-> /contacts): no children
- Automation (inert title): Agent proposals /agent-proposals, Automations /automations, Work queue /work-items
- Settings (-> /settings): Import from QuickBooks /quickbooks-import, Roles /roles, API keys /api-keys, OAuth clients /oauth-clients, Connected apps /connected-apps

Routes in `App.tsx:204-246` NOT directly in the nav (reached only via in-page links, or not at all):

- `/` (redirect to /accounts via `landingPath`, nav.ts:236-243), `*` redirects to `/`
- `/inventory/:itemId` (drill-down from Inventory)
- `/oauth/consent` (only via server 302; App.tsx:242)
- Sub-routes of wildcard routes: `/sales/*`, `/estimates/*`, `/journals/*`, `/purchases/*`, `/purchase-orders/*`, `/banking/*` (bank import, matching, reconciliation, bank accounts sit under here and have no nav entry of their own), `/ten99/*`
- Signed-out/no-org only: `/auth`, `/select-org`; public `/i/:token`
- Everything else in App.tsx is in the nav. Nav visibility is permission-filtered (D-25) while routes stay mounted.

---

### G-1: No home/dashboard; every login lands on the Chart of Accounts

- Screen/route: `/` redirects to `/accounts`
- Where: packages/web/src/shell/nav.ts:236-243, packages/web/src/App.tsx:205
- Category: navigation
- Severity: high
- Effort: L
- Problem: There is no landing page that says what needs attention (overdue invoices, bills due, unreconciled bank lines, proposals awaiting review, unclosed periods, cash position). The owner opens the app and sees a raw list of accounts. The nav comment openly says the Chart of Accounts "has always been the signed-in home". For a small-business owner this is the single biggest gap versus QuickBooks/Xero.
- Suggested fix: Add a `/home` route (becomes `landingPath`) with 4-6 cards using endpoints that already exist: invoices summary (overdue/open), bills summary, bank lines to match, pending agent proposals, period status, and a "Create invoice / Enter bill / Record payment" quick-action row. Put "Home" first in the nav.

### G-2: New org cannot post anything until fiscal periods are generated, and nothing guides the user there

- Screen/route: register -> `/accounts`; Settings -> Fiscal periods
- Where: packages/web/src/screens/settings/periods.tsx:41 (header comment) and ~260 (warning Notice "This organization cannot record anything yet"); packages/web/src/screens/auth.tsx:183-185; packages/web/src/auth/create-org.tsx:23,152
- Category: onboarding
- Severity: high
- Effort: M
- Problem: After register the user lands on an empty Chart of Accounts (no starter chart, D-23) and an org with zero fiscal periods. The first invoice or journal they try is refused. The explanation exists, but only on the Settings page (the 7th-ish thing they would think to open). Nothing links Accounts -> "apply a starter chart" -> "generate periods" -> "connect bank" -> "import from QuickBooks" in order.
- Suggested fix: Add a first-run checklist (on the new Home, G-1, and as a banner while incomplete): 1) Company details/branding, 2) Chart of accounts (starter chart or QuickBooks import), 3) Generate fiscal periods (one click, default to current fiscal year), 4) Connect a bank, 5) Add opening balances. Alternatively auto-generate the current fiscal year's periods on org creation, since the fiscal start month is already collected.

### G-3: Registration silently creates an empty chart; starter chart is not offered at the moment it matters

- Screen/route: `/auth` (Create an account), `/select-org` (Create an organization)
- Where: packages/web/src/screens/auth.tsx:183-185,232-251; packages/web/src/auth/org-selection.tsx:70-80
- Category: onboarding
- Severity: medium
- Effort: M
- Problem: The first-org flows cannot list starter charts (needs an org scope), so the user is never asked "what kind of business?" and ends with zero accounts. Starter-chart choice only appears later on the Accounts screen and in the "New organization" dialog (hidden below `sm`).
- Suggested fix: Make the templates endpoint callable pre-org (or bundle them in the register response), or add a post-create "Pick a starter chart" step that is shown once before the first screen.

### G-4: Navigation is a 35-link flat list mixing everyday bookkeeping with developer/agent features

- Screen/route: sidebar, all screens
- Where: packages/web/src/shell/nav.ts:112-204; packages/web/src/shell/app-shell.tsx:94-115
- Category: navigation
- Severity: high
- Effort: M
- Problem: Always-expanded sidebar of 8 sections / 35 links. "Agent proposals", "Work queue", "Automations", "API keys", "OAuth clients", "Connected apps" are first-class peers of Invoices and Bills. "Automation" (3 items) and Settings (5 sub-items, 3 of them developer features) take about a third of the sidebar. Also: "Journal entry" and "Journals" are adjacent near-duplicates, "Recurring invoices/Dunning" appear as sales children while "Recurring journals" lives under Accounting, "Inventory" and "Fixed assets" sit under Accounting, "Budgets" and "1099 Center" under Reports, and the Reports section header links to a hub while its children are not reports.
- Suggested fix: (a) Make sections collapsible with the active section auto-expanded, remembering state. (b) Move API keys / OAuth clients / Connected apps / Agent proposals / Work queue / Automations into a single "Integrations & automation" area under Settings (or a collapsed "Advanced" group) so a bookkeeper never sees them. (c) Merge "Journal entry" into "Journals" with a "New entry" button. (d) Consider moving Budgets/1099 under their domain or a "More" group.

### G-5: "Money" nav item under Banking is actually money received (customer payments)

- Screen/route: `/money`
- Where: packages/web/src/shell/nav.ts:97 (label), :92-96 (gate is `payments_received.read`); App.tsx:224 `MoneyInScreen`
- Category: terminology
- Severity: medium
- Effort: S
- Problem: A user looking for "bank transactions / match / reconcile" sees "Money" as a child of "Banking" and cannot tell it is the customer-payments (AR) list. The section header "Banking" goes to `/banking` (import/match/reconcile), so two "money" concepts sit side by side with names that don't say which is which. "Dunning" is accountant jargon for "payment reminders"; "Disbursements" for "payments you've issued".
- Suggested fix: Rename "Money" -> "Payments received" and place under Sales; rename "Dunning" -> "Payment reminders"; "Disbursements" -> "Payments made"; "Payment processing" -> "Card payments (Stripe/Square)".

### G-6: Current location is only a background highlight; no breadcrumbs or page-level context for nested/deep routes

- Screen/route: all, notably `/sales/:id`, `/inventory/:itemId`, `/banking/*`
- Where: packages/web/src/shell/app-shell.tsx:63-73 (NavLink isActive styling); nav.ts has no entries for deep routes
- Category: navigation
- Severity: low
- Effort: M
- Problem: Active state is only `bg-surface-selected` plus `font-medium` (subtle, and a mild colour shift in dark mode). On `/inventory/:itemId` or `/banking/*` subroutes, the parent nav item is only highlighted if NavLink's prefix match applies; there is no breadcrumb or back link, and the sidebar section is never auto-scrolled into view (sidebar scrolls independently, app-shell.tsx:204), so a user deep in Reports may not see which section they are in. (verify in browser)
- Suggested fix: Add `aria-current` styling with a left accent bar, scroll the active link into view on route change, and add a small breadcrumb/"Back to X" in detail screens.

### G-7: No toast/notification system; success feedback is invented per screen (or absent)

- Screen/route: all mutating screens
- Where: packages/web/src/screens/settings/section.tsx:58-96 (`Notice`, settings-only); screens/settings/branding.tsx:395 ("Saved."); screens/settings/periods.tsx:295; screens/api-keys.tsx:42-48, screens/connected-apps.tsx:27-33 (revoke: no feedback besides row state); components/index.ts has no Toast
- Category: feedback
- Severity: medium
- Effort: M
- Problem: There is a `Notice` that lives under `screens/settings/` and is used inline by a few sections. Most other actions (revoke key, delete role, cancel work item, activate/run automation, create API key) give no confirmation beyond the row changing; a "Run now" on an automation shows nothing. Users can't tell whether a click worked.
- Suggested fix: Add a global `Toaster` (role="status" live region, auto-dismiss, optional Undo/link) in `components/`, mount it in AppShell, and call it from mutation `onSuccess` for: save, create, revoke, delete, run, send, post. Move `Notice` to `components/` for persistent states.

### G-8: Destructive actions with no confirmation: revoke API key, revoke connected app, cancel work item, deactivate automation

- Screen/route: `/api-keys`, `/connected-apps`, `/work-items`, `/automations`
- Where: packages/web/src/screens/api-keys.tsx:42-48 and api-keys/list.tsx:73-83; connected-apps.tsx:27-33 and connected-apps/list.tsx; work-items/list.tsx:118-128; automations/list.tsx:97-107
- Category: destructive-safety
- Severity: high
- Effort: S
- Problem: A single click on a red "Revoke" button immediately and irreversibly kills the key / disconnects the app (any integration using it breaks) with no confirm dialog. By contrast Delete role, Remove member and Close period do confirm. "Run now" on an automation likewise fires immediately. Inconsistent protection.
- Suggested fix: Reuse the Delete-role confirm pattern (roles/list.tsx:102-139): a `ConfirmDialog` shared component with title, consequence sentence ("Anything using this key will stop working immediately"), Cancel, and a danger button. Put it in `components/` and use it in all four places.

### G-9: Permission codes (`journals.write`) and role codes shown raw to users

- Screen/route: `/roles` editor, `/select-org`, Settings > Members invitations, OAuth consent
- Where: packages/web/src/screens/roles/role-editor.tsx:263-266 (`{permission.code}` is the checkbox label); packages/web/src/auth/org-selection.tsx:48 (`{membership.roleCode}`); packages/web/src/screens/settings/members.tsx:434 (`{invitation.roleCode}` in mono); screens/oauth-consent.tsx:209 (scope list - verify wording)
- Category: terminology
- Severity: medium
- Effort: M
- Problem: In the role builder, every checkbox is labelled with the dotted key (`ap_only`, `invoices.write`, `ten99.read`) with the human description in small grey text below it; with 78 permissions grouped by the key's prefix, a small-business owner has to decode keys to build a role. Org picker shows role slugs like `read_only`, `ap_only`, `ar_only` beneath each org. Invitations show the slug where the members table shows a role name.
- Suggested fix: Show `permission.description` (or a friendly label) as the primary text and the code as small mono secondary or tooltip; render role names (look up by code) wherever a role is displayed; humanise slugs through one `roleLabel()` helper.

### G-10: Raw ISO timestamps, UUID-bearing labels and snake_case enum values rendered in admin tables

- Screen/route: `/api-keys`, `/agent-proposals`, `/work-items`, `/connected-apps`
- Where: packages/web/src/screens/api-keys/list.tsx:66 (`key.lastUsedAt`), agent-proposals/list.tsx:51 (`proposal.createdAt` under "Proposed"), work-items/list.tsx:68-69 (`item.sourceKind`, `item.status`), work-items/list.tsx:93-99 (`leasedBy`, `submittedAt` raw), :119 (`aria-label="Cancel work item ${item.id}"` = UUID)
- Category: display
- Severity: medium
- Effort: S
- Problem: Users see strings like `2026-11-03T14:22:08.114Z`, status pills such as `needs_review`/`in_progress`-style enum values, a "Provenance" column stacking model name, a worker lease id and a timestamp, and a screen-reader label containing a UUID. Settings screens already have `formatTimestamp` (periods.tsx:348) but these screens don't use it.
- Suggested fix: Use a shared `formatTimestamp`/relative-time helper everywhere; map enum values through label tables (`STATUS_LABEL`); hide lease/worker ids behind a details disclosure; use the prompt text for aria-labels.

### G-11: Required fields are not marked; validation is browser-native only after submit

- Screen/route: every form (auth, create org, dialogs)
- Where: packages/web/src/components/field.tsx:77-84 (`FieldLabel` has no `required` support/asterisk); packages/web/src/screens/auth.tsx:113-136,194-242 (`required` attr on inputs but label shows nothing); auth/create-org.tsx:111-121
- Category: forms
- Severity: medium
- Effort: S
- Problem: `FieldLabel` takes only children, so no form in the app can show a required marker or "(optional)". Users discover requirements via the browser's native tooltip on submit (inconsistent across browsers, not themed, not attached to the field by `Field`'s error mechanism). Server field errors only appear after a round trip.
- Suggested fix: Add `required`/`optional` props to `FieldLabel` (asterisk + `aria-required`, or "(optional)" suffix), have `TextInput` pass `required` through context, and add `noValidate` + client-side validation via `Field error` for blur/submit.

### G-12: Registration has no password rules, no confirmation, no "forgot password"

- Screen/route: `/auth`
- Where: packages/web/src/screens/auth.tsx:94-146 (sign-in), 219-230 (password field with no hint); no reset flow anywhere in web/src
- Category: forms
- Severity: medium
- Effort: M
- Problem: The password field says nothing about length/complexity; a rejected password returns a generic "Check the highlighted fields" banner (api/presentation.ts:60-64) whose field message may or may not map. There is no way to recover a forgotten password. Sign-in errors for bad credentials display the server's text under a "Signed out" title (presentation.ts:65-69: unauthenticated -> "The session has ended. Sign in again"), which is misleading on a failed login.
- Suggested fix: Add a hint ("At least N characters"), show/hide toggle, and a "Forgot password?" flow (or at least a visible contact path). For login failure map to "Email or password is incorrect" instead of the session-ended text.

### G-13: Auth submit buttons and shared Button have no loading state

- Screen/route: `/auth`, create org, every dialog
- Where: packages/web/src/components/button.tsx:41-61 (no `loading` prop, only `disabled:opacity-50`); auth.tsx:141-143,255-257; create-org.tsx:154-156; compare roles/list.tsx:127 which hand-writes "Deleting..."
- Category: states
- Severity: medium
- Effort: S
- Problem: On click the button just fades; register does a multi-request chain (register -> adoptSession -> maybe login) with no spinner or "Creating account...", so users double-click or assume it hung. Some screens hand-roll pending labels, most do not.
- Suggested fix: Add `loading` + `loadingText` to `Button` (spinner, `aria-busy`, disabled), apply to all submit buttons.

### G-14: Settings is one 7-section, very long single page with no in-page navigation

- Screen/route: `/settings`
- Where: packages/web/src/screens/settings.tsx:37-56 (Periods, Dimensions, Catalog, Members, Branding, Payment terms, Discount accounts stacked); intro paragraph at :41-45 is one long run-on sentence; sizes: dimensions.tsx 953 lines, periods.tsx 595, members.tsx 563, payment-terms.tsx 567
- Category: navigation
- Severity: medium
- Effort: M
- Problem: Company name/letterhead (Branding) - what a new owner wants first - is the 5th card, below dimensions, items catalog and team. Team members are mid-page. Nothing like a section index or sticky sub-nav; the sidebar "Settings" link is also the header of a section with Roles/API keys/etc. under it, so Settings is split across two UIs (long page + five sibling screens). Section names are jargon: "Dimensions", "Discount accounts", "Catalog".
- Suggested fix: Turn Settings into a left sub-nav or tabs: Company (branding), Team (members, roles), Accounting (fiscal periods, payment terms, discount accounts, dimensions), Items (catalog), Integrations (API keys, OAuth, connected apps, QuickBooks import). Rename "Dimensions" -> "Tracking categories (class/location/project)" or similar and write a one-line description of each.

### G-15: Periods section is the first card yet the "close" and "reopen" flows are the only guarded settings; role/member changes lack consistent safeguards

- Screen/route: `/settings` (Members), `/roles`
- Where: packages/web/src/screens/settings/members.tsx:195-204,279-285,328-357 (remove confirmed; role change path - verify), screens/roles/role-editor.tsx:250-267 ("High-privilege" badge but no confirm on saving)
- Category: destructive-safety
- Severity: low
- Effort: S
- Problem: Close period, Remove member and Delete role are confirmed with consequence text, and the last-owner rule is explained (members.tsx:204). But changing a member's role (including to Owner) and saving a custom role that adds high-privilege keys have no confirmation. (verify in browser: member role Select may apply on change immediately)
- Suggested fix: Confirm role changes to Owner/high-privilege roles with a summary of what the person can now do.

### G-16: Dialog has no visible close button and uses `vh`, tall forms can overflow on mobile

- Screen/route: all dialogs
- Where: packages/web/src/components/dialog.tsx:41-57,77 (no X; footer only if supplied; `max-h-[90vh]` not `dvh`)
- Category: accessibility
- Severity: low
- Effort: S
- Problem: Escape and focus trap work (Radix), but touch users on the top-anchored sheet have no X, and dialogs that don't pass a Cancel footer button (several do not) can only be dismissed by tapping the scrim. On iOS Safari `90vh` can exceed the visible area when the toolbar is shown, pushing the footer buttons off-screen (the shell itself uses `dvh` for this reason, app-shell.tsx:130).
- Suggested fix: Add a corner close icon button (aria-label "Close") to `DialogContent` by default; switch to `max-h-[90dvh]`.

### G-17: Small controls below touch-target size and icon-only buttons depend on glyph characters

- Screen/route: shell header, every table with row actions on mobile
- Where: packages/web/src/components/button.tsx:25 (`sm: 'h-7 px-2 text-xs'` = 28px tall, 12px text); app-shell.tsx:154-161,176-180,233-242 (theme toggle uses a text glyph, hamburger is a `☰` character)
- Category: accessibility
- Severity: low
- Effort: S
- Problem: Nav rows are lifted to 44px for touch (app-shell.tsx:68) but every `size="sm"` button (row Revoke/Edit/Run/Review, header Sign out/New org, theme toggle) is 28px high with 12px text. The icon buttons do have aria-labels (good). Theme toggle glyphs (☾/☀) and ☰ rely on platform font rendering.
- Suggested fix: Add `min-h-[44px] md:min-h-0` for `sm` on compact viewports (as done for nav rows) and replace glyphs with SVG icons.

### G-18: Org name/switcher squeezed to 128px on phones; "New organization" hidden; org identity unclear

- Screen/route: header at ~390px
- Where: packages/web/src/shell/org-switcher.tsx:44 (`w-32 sm:w-48`), :67 (`hidden sm:inline-flex`); app-shell.tsx:192 (wordmark hidden below `sm`)
- Category: display
- Severity: low
- Effort: S
- Problem: On a phone the active org is a 128px truncated select, the wordmark disappears, "New organization" is unreachable, and the switch error shows only a bare title in the header (org-switcher.tsx:38) which may overflow. (verify in browser)
- Suggested fix: Show the org name in the drawer header and put org switch / new org / sign out / theme in the drawer on compact screens, leaving only the hamburger and page title in the header.

### G-19: Error banner exposes error code concepts and recoveries are inconsistent ("Check the highlighted fields" with nothing highlighted)

- Screen/route: all forms
- Where: packages/web/src/api/presentation.ts:60-64, :93-97, :105-109; components/error-banner.tsx:48-51; screens/auth.tsx:113 (field errors only for a hardcoded list of paths)
- Category: forms
- Severity: medium
- Effort: M
- Problem: Central mapping exists (good, and no raw codes leak), but validation errors always say "Check the highlighted fields" even when the failing path isn't one the screen wired (nothing highlighted, `fieldErrors` silently dropped). "That clashes with something already here / Something else in this organization already occupies this value" doesn't tell the user which value. `idempotency_key_conflict` tells the user "This form was submitted twice with different contents - reload the page", a developer-level message. The banner also has no dismiss, and `onSignIn` is rarely passed, so "Signed out" shows no button. (verify in browser)
- Suggested fix: When `fieldErrors` is non-empty but unmatched, list them in the banner ("name: must not be empty"); prefer server messages for conflict; have ErrorBanner call the sign-in navigate itself (it can use `useNavigate`); rewrite the idempotency copy as "That was already submitted. Refresh to see the latest."

### G-20: Automation and agent features exposed to bookkeepers without explanation of what they are

- Screen/route: `/agent-proposals`, `/automations`, `/work-items`
- Where: packages/web/src/shell/nav.ts:158-172; screens/work-items/list.tsx:46-64 (columns "Prompt", "Attempts", "Flagged", "Provenance"); screens/automations/list.tsx
- Category: terminology
- Severity: medium
- Effort: S
- Problem: "Work queue" with Prompt/Attempts/Provenance columns, "Agent proposals", "Flagged: Yes/No" are MCP/LLM-agent concepts. A bookkeeper without AI agents connected sees three empty pages ("Nothing waiting on review.") with no explanation of what would fill them or how to get started.
- Suggested fix: Hide the Automation group unless an agent/API integration exists or the org enables "AI & automation" in Settings; add an intro empty state ("AI assistants you connect through API keys will propose entries here for you to approve") with a link to API keys.

### G-21: QuickBooks import is not surfaced during onboarding and is gated on `accounts.write`, buried at the bottom of Settings

- Screen/route: `/quickbooks-import`
- Where: packages/web/src/shell/nav.ts:187 (child of Settings); screens/quickbooks-import/quickbooks-import.tsx:120-160 (4 file inputs, no template/download-sample links)
- Category: onboarding
- Severity: medium
- Effort: S
- Problem: The migration path the app markets is the 5th child of Settings, after Roles. The screen asks for four CSV files with column hints only as text; there is no downloadable sample or "how to export from QuickBooks" help, and "Required"/optional differentiation is in hint prose only.
- Suggested fix: Offer it as a choice on the first-run checklist ("Starting fresh / Coming from QuickBooks"); add export instructions and sample CSV links on the screen.

### G-22: Sign-out and org controls appear without any identity display (who am I signed in as)

- Screen/route: header
- Where: packages/web/src/shell/org-switcher.tsx:93; auth/sign-out.tsx; no user name/email in the shell
- Category: consistency
- Severity: low
- Effort: S
- Problem: The header shows an org select, "New organization", "Sign out" and the theme glyph, but never the user's name/email or role, which matters for accountants who work in several orgs and for knowing why an action is refused ("Your role in this organization does not include this action").
- Suggested fix: Put an account menu (name, email, role in this org, theme, sign out) in the header and mention the current role in permission-denied banners.

### G-23: Permission-denied/hidden-nav gives no hint; screens remain reachable by URL and just fail

- Screen/route: any route without permission
- Where: packages/web/src/App.tsx:189-198; presentation.ts:77-81
- Category: states
- Severity: low
- Effort: M
- Problem: By design (D-25) routes stay mounted, so a role without a permission who follows a stale link or an in-page link sees an empty screen plus the generic "Not available to you - Your role in this organization does not include this action". The message does not say what to do (ask an owner) or whom.
- Suggested fix: Add recovery text ("Ask an organization Owner to change your role") and show the owner list or a link in the `no-access` banner.

---

## Patterns

- **No global feedback layer** (G-7): 1 shared `Notice` (settings-only) vs. ~0 toasts; at least 8 admin mutations show no success message.
- **Unconfirmed destructive actions** (G-8): 4 screens (API keys, connected apps, work items, automations run/deactivate); 3 screens do it right (roles delete, members remove, period close) - promote a shared `ConfirmDialog`.
- **Internal identifiers shown to users** (G-9, G-10, G-12): at least 6 places (permission codes, role slugs x2, ISO timestamps x4, enum status pills, UUID aria-labels).
- **Shared form primitives lack required/loading affordances** (G-11, G-13): `FieldLabel` and `Button` have no required/loading props, so 100% of forms inherit the gap.
- **Admin/developer features mixed into everyday nav** (G-4, G-20): ~9 of 35 nav links (Agent proposals, Automations, Work queue, API keys, OAuth clients, Connected apps, Roles, Import, Dunning) are not daily bookkeeping.
- **No guided first-run** (G-1, G-2, G-3, G-21): zero onboarding components; four separate prerequisites (periods, chart, bank, opening balances) are each discovered on a different screen.
- **Mobile touch targets / header density** (G-16, G-17, G-18): `size="sm"` buttons (28px) used in 15+ places; header cluster compromises org name at 390px.
- **Strengths worth keeping**: central error presentation table (no raw codes leak), Radix dialog (Esc, focus trap, return focus), combobox uses aria-activedescendant, skip link, drawer nav on mobile, labelled icon buttons, period close checklist, secret-reveal-once for API keys.
