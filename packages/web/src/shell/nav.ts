import type { NavItem, NavSection } from './nav-types';

/**
 * The primary destinations, grouped into the sections the sidebar renders.
 *
 * ## This filter is advisory and it is not the gate (D-25)
 *
 * What it buys is that the shell does not offer actions that always fail, which D-25 calls
 * out as the difference between an interface and an unusable one. What it must never be
 * mistaken for is enforcement, and the shape of the code is what keeps that honest: nothing
 * in `src/App.tsx` consults this list when it builds the route table. Every screen stays
 * mounted at its own path and reachable by typing the URL, so hiding an item removes a link
 * and denies nothing. The service refuses regardless — `requirePermission` is service-layer
 * and lint-enforced (spec §2.4, §5), and OB-054's matrix asserts every operation against
 * every seeded role there, where a hidden button proves nothing.
 *
 * If a route guard ever appears that reads these permissions, that is the moment the second
 * half of D-25's predicted failure has happened: a UI that gates well enough becomes a UI
 * someone trusts as the gate.
 *
 * The permission is a plain string, not a union: `GET /v1/auth/me` returns `string[]` because
 * `permissions.code` is `VARCHAR(64)` and the catalog is owned by the server
 * (`packages/server/src/modules/permissions/catalog.ts`). A typo here hides a link; it cannot
 * grant anything.
 *
 * ## Grouping (Initiative UX, D-UX-8)
 *
 * Labels change; URLs do not. The sections are Sales, Purchases, Banking, Reports, Accounting
 * and Settings, each collapsible, plus a standalone Home. A section title is a toggle, never a
 * link: where it used to double as a screen (`Sales` → `/sales`) that screen is now an
 * explicit first item (`Invoices`, `Bills`), because a heading that both navigates and
 * collapses is two controls in one hit target. Settings holds two named subgroups
 * (Integrations, Automation) so the advanced surfaces sit under one roof instead of being
 * top-level peers of Sales.
 *
 * Filtering is still per-leaf: a section renders when any item survives the permission
 * filter, and drops out entirely when none do.
 */
interface PermissionedNavItem extends NavItem {
  readonly permission: string;
}

interface NavGroupSpec {
  readonly label: string;
  readonly children: readonly PermissionedNavItem[];
  readonly subgroups?: readonly {
    readonly label: string;
    readonly children: readonly PermissionedNavItem[];
  }[];
}

/** Home is not gated: it is where every signed-in caller lands, and its own cards filter. */
const HOME: NavItem = { to: '/home', label: 'Home' };

const NAV_GROUPS: readonly NavGroupSpec[] = [
  {
    label: 'Sales',
    children: [
      { to: '/sales', label: 'Invoices', permission: 'invoices.read' },
      { to: '/estimates', label: 'Estimates', permission: 'estimates.read' },
      // Both recurring templates and dunning policies read on `invoices.read`; their writes
      // want `invoices.write`/`invoices.send`, but naming those would hide the link from a
      // caller who can legitimately view the schedule or the ladder — the D-25 reasoning the
      // whole file rests on: drop links that always fail, not links whose every action
      // succeeds. The service enforces the write codes and the screen surfaces the refusal.
      { to: '/recurring-invoices', label: 'Recurring invoices', permission: 'invoices.read' },
      { to: '/dunning', label: 'Payment reminders', permission: 'invoices.read' },
      // `/customers` redirects to the Contacts screen with the role preset, so the item also
      // claims that destination — otherwise the sidebar would lose its place after the redirect.
      {
        to: '/customers',
        label: 'Customers',
        permission: 'contacts.read',
        matches: ['/contacts?role=customer'],
      },
      /**
       * `reports.read` (OB-220): a customer statement is the AR aging report scoped to one
       * customer, rendered branded and optionally emailed — it needs no permission that
       * report does not (`account-statement.service.ts`'s own module header).
       */
      { to: '/customer-statements', label: 'Customer statements', permission: 'reports.read' },
      /**
       * `payments_received.read`: the screen opens on the payments list, and an *unfiltered*
       * list spans both subledgers, so the service also asks for `payments_made.read`. Naming
       * the stricter pair here would hide the link from an AR clerk who can use most of the
       * screen; the service refuses the unfiltered list and the screen surfaces that (D-25).
       */
      { to: '/money', label: 'Payments received', permission: 'payments_received.read' },
    ],
  },
  {
    label: 'Purchases',
    children: [
      { to: '/purchases', label: 'Bills', permission: 'bills.read' },
      { to: '/expenses', label: 'Expenses', permission: 'expenses.read' },
      { to: '/purchase-orders', label: 'Purchase orders', permission: 'purchase_orders.read' },
      // `bills.read`: the capture review screen reads on it; its writes (upload, create-draft)
      // want `bills.write`, but naming that would hide the link from a caller who can view the
      // review queue (D-25, initiative O).
      { to: '/bill-captures', label: 'Bill capture', permission: 'bills.read' },
      /**
       * `pending_payments.read` (OB-116, initiative PB) for both Pay Bills and Payments made —
       * the service is the real gate (`buildPendingPayment`, `issuePendingPayment`,
       * `cancelPendingPayment` each enforce their own release-authority permission per D-109),
       * and this filter only drops a link that would always fail to load its queue.
       */
      { to: '/pay-bills', label: 'Pay bills', permission: 'pending_payments.read' },
      { to: '/disbursements', label: 'Payments made', permission: 'pending_payments.read' },
      {
        to: '/vendors',
        label: 'Vendors',
        permission: 'contacts.read',
        matches: ['/contacts?role=vendor'],
      },
    ],
  },
  {
    label: 'Banking',
    children: [
      /**
       * `banking.read`, the one code every banking screen enforces for its reads (M4). The
       * section's writes want `banking.import`/`banking.match`/`banking.reconcile`, but naming a
       * write code here would hide the link from a `read_only` caller who can legitimately view
       * imports, proposals and reconciliations (D-25).
       */
      { to: '/banking', label: 'Bank accounts and matching', permission: 'banking.read' },
      /**
       * `banking.read`, the read half `bank-feeds/connections.service.ts` enforces for every
       * `GET` on this surface (OB-227); connecting and disconnecting want `banking.connect` and
       * a manual sync wants `banking.import`, but naming a write code here would hide the link
       * from a caller who can legitimately view the connections (D-25).
       */
      { to: '/bank-feeds', label: 'Bank feeds', permission: 'banking.read' },
      /**
       * `processing.read`, the read half `connections.service.ts` enforces for every `GET` on
       * this surface (OB-151); the write actions want `processing.write` (D-25).
       */
      { to: '/processing', label: 'Card payments', permission: 'processing.read' },
    ],
  },
  {
    label: 'Reports',
    children: [
      { to: '/reports', label: 'Reports', permission: 'reports.read' },
      /**
       * `reports.read` (initiative P, OB-195): a statement package stitches together the same
       * three reports that permission already gates into one branded PDF, so it needs no
       * permission those reports do not (`statement-packages.ts`'s own module header).
       */
      { to: '/statement-packages', label: 'Statement packages', permission: 'reports.read' },
      // 1099 contractor tax reporting (OB-228): the worksheet, vendor W-9/TIN setup, and
      // filing runs. `ten99.read` — its own key, PII-gated, distinct from `reports.read`.
      { to: '/ten99', label: '1099 Center', permission: 'ten99.read' },
    ],
  },
  {
    label: 'Accounting',
    children: [
      { to: '/accounts', label: 'Chart of accounts', permission: 'accounts.read' },
      // One item for the list and the editor (D-UX-8): the list is the destination and carries
      // a "New journal entry" button; `/journal-entry` stays routable as the editor.
      {
        to: '/journals',
        label: 'Journal entries',
        permission: 'journals.read',
        matches: ['/journal-entry'],
      },
      // Initiative L: recurring GL templates read on their own key (D-117, no SoD); the
      // service enforces `recurring_journals.write` and the screen surfaces the refusal.
      {
        to: '/recurring-journals',
        label: 'Recurring journals',
        permission: 'recurring_journals.read',
      },
      { to: '/fixed-assets', label: 'Fixed assets', permission: 'fixed_assets.read' },
      { to: '/inventory', label: 'Inventory', permission: 'inventory.read' },
      { to: '/budgets', label: 'Budgets', permission: 'budgets.read' },
      // Closing a period lives on the Settings screen's fiscal-periods section; this is a
      // hash link into it, not a screen of its own (D-UX-8).
      { to: '/settings#fiscal-periods', label: 'Close', permission: 'orgs.read' },
    ],
  },
  {
    label: 'Settings',
    // `orgs.read` and not the union of dimensions/members/periods: the settings screen is the
    // organization's own administration, and the seeded roles that hold any of its parts hold
    // this one too — except the job-scoped ones (`ap_only`, `ar_only`), for whom the whole
    // section is somebody else's work.
    children: [
      { to: '/settings', label: 'Company settings', permission: 'orgs.read' },
      /**
       * `roles.read`: the custom-role builder (OB-226). The seeded roles that can view roles
       * (owner, bookkeeper, read-only, approver, accountant) see the link; only `owner` holds
       * `roles.write` and can actually compose one, but the screen is a viewer for the rest.
       */
      { to: '/roles', label: 'Roles', permission: 'roles.read' },
      /**
       * `accounts.write`: the cutover's primary write is creating the chart, and naming the
       * narrower permission here — rather than a would-be `imports.write` the server does not
       * have — hides the link from a caller who could not do the one thing that always has to
       * happen for this screen to matter (Phase 3, the QuickBooks migration gate).
       */
      { to: '/quickbooks-import', label: 'Import from QuickBooks', permission: 'accounts.write' },
    ],
    subgroups: [
      {
        label: 'Integrations',
        /**
         * `api_keys.read` and `integrations.read` (twice) were OB-105's management screens, each
         * gated on the read half of the permission its own writes sit under (D-25).
         * `/oauth/consent` gets no entry anywhere — it is reached only by the 302
         * `GET /oauth/authorize` sends a logged-in user to, never typed or linked.
         */
        children: [
          { to: '/api-keys', label: 'API keys', permission: 'api_keys.read' },
          { to: '/oauth-clients', label: 'OAuth clients', permission: 'integrations.read' },
          { to: '/connected-apps', label: 'Connected apps', permission: 'integrations.read' },
        ],
      },
      {
        label: 'Automation',
        children: [
          { to: '/agent-proposals', label: 'Agent proposals', permission: 'agents.review' },
          /**
           * `workflows.read` (initiative Q) for both Automations and the Work queue: gates viewing
           * an automation's composition and what its `agent_task` actions have enqueued. Composing
           * wants `workflows.write` and activate/deactivate/run want `workflows.activate`
           * (owner-only), but naming either here would hide the link from a caller who can view
           * what exists without being able to change it (D-25).
           */
          { to: '/automations', label: 'Automations', permission: 'workflows.read' },
          { to: '/work-items', label: 'Work queue', permission: 'workflows.read' },
        ],
      },
    ],
  },
];

function surviving(
  items: readonly PermissionedNavItem[],
  permissions: ReadonlySet<string>,
): NavItem[] {
  return items
    .filter((item) => permissions.has(item.permission))
    .map(({ to, label, matches }) => ({ to, label, ...(matches ? { matches } : {}) }));
}

export function visibleNavSections(permissions: ReadonlySet<string>): readonly NavSection[] {
  const sections: NavSection[] = [{ label: HOME.label, to: HOME.to, items: [] }];
  for (const group of NAV_GROUPS) {
    const items = surviving(group.children, permissions);
    const groups = (group.subgroups ?? [])
      .map((sub) => ({ label: sub.label, items: surviving(sub.children, permissions) }))
      .filter((sub) => sub.items.length > 0);
    if (items.length === 0 && groups.length === 0) continue;
    sections.push({ label: group.label, items, ...(groups.length > 0 ? { groups } : {}) });
  }
  return sections;
}

/**
 * Where `/` sends the caller: Home (OB-268). A landing choice, not an authorization one — it
 * forbids nothing. Home is not permission-gated; each of its cards hides itself when the
 * caller cannot read what it summarises, so a job-scoped role still lands somewhere that
 * renders (at worst an empty "all clear") instead of on a screen that answers 403.
 */
export function landingPath(): string {
  return HOME.to;
}

/**
 * The nav item the current location belongs to, or `undefined`. One item wins: the most
 * specific candidate (a hash or query it matches outranks a bare path), then the longest
 * path, so `/settings#fiscal-periods` selects Close and not Company settings, and
 * `/journals/abc` selects Journal entries.
 */
export function activeNavItem(
  sections: readonly NavSection[],
  location: { readonly pathname: string; readonly search: string; readonly hash: string },
): { readonly section: string; readonly to: string } | undefined {
  let best: { section: string; to: string; score: number } | undefined;
  const consider = (section: string, item: NavItem): void => {
    for (const candidate of [item.to, ...(item.matches ?? [])]) {
      const hashAt = candidate.indexOf('#');
      const hash = hashAt === -1 ? '' : candidate.slice(hashAt);
      const rest = hashAt === -1 ? candidate : candidate.slice(0, hashAt);
      const queryAt = rest.indexOf('?');
      const path = queryAt === -1 ? rest : rest.slice(0, queryAt);
      const query = queryAt === -1 ? '' : rest.slice(queryAt + 1);

      const onPath = location.pathname === path || location.pathname.startsWith(`${path}/`);
      if (!onPath) continue;
      if (hash !== '' && location.hash !== hash) continue;
      if (query !== '') {
        const want = new URLSearchParams(query);
        const have = new URLSearchParams(location.search);
        if ([...want].some(([key, value]) => have.get(key) !== value)) continue;
      }
      const score = path.length + (hash !== '' ? 1000 : 0) + (query !== '' ? 500 : 0);
      if (best === undefined || score > best.score) best = { section, to: item.to, score };
    }
  };
  for (const section of sections) {
    if (section.to !== undefined) consider(section.label, { to: section.to, label: section.label });
    for (const item of section.items) consider(section.label, item);
    for (const group of section.groups ?? []) {
      for (const item of group.items) consider(section.label, item);
    }
  }
  return best === undefined ? undefined : { section: best.section, to: best.to };
}
