import type { ReactElement } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';

import { Button, EmptyState, PageHeader } from '../../components';
import { cx } from '../../lib/cx';
import { BankAccountsScreen } from '../bank-accounts';
import { BankImportScreen } from '../bank-import';
import { MatchingScreen } from '../banking-match';
import { ReconciliationScreen } from '../reconciliation';
import {
  ACCOUNT_PARAM,
  BankAccountSelectionProvider,
  useSelectedBankAccount,
} from './bank-account-selection';

/**
 * The banking section (M4), and the one reason it is a section rather than three top-level
 * destinations.
 *
 * Import, matching and reconciliation are one workflow read left to right - a statement is
 * imported, its lines are matched, and a session reconciles them against the bank - so they
 * belong under one heading a user returns to, not siblings of Sales and Reports. The sub-tabs
 * are the workflow in order - accounts are set up, statements imported, lines matched, sessions
 * reconciled. Matching stays the landing because it is the recurring daily work once an account
 * exists, where setting up an account is once, importing is periodic, and reconciling is
 * monthly; an org with no account lands on Accounts instead, and the other three tabs say so
 * rather than showing an empty picker (W-18).
 *
 * This wrapper is transport only: it owns the tab bar, the nested route table, and the one
 * piece of state the tabs share - which bank account is selected (B-5,
 * `bank-account-selection.tsx`). As with every other screen, mounting is unconditional
 * (D-25) - the nav entry is gated on `banking.read`, the routes are not, and the services
 * refuse regardless.
 */
// Absolute paths, not relative. A `NavLink` resolves `to` against the current URL, and this
// wrapper is mounted under the `/banking/*` splat - so a relative `to="import"` from
// `/banking/match` resolves to `/banking/match/import`, which no child route matches, so the
// `*` catch-all below redirects again and the URL grows without bound (an OOM the E2E caught
// and the jsdom tests could not, because they mount the sub-screens directly). Absolute `to`
// resolves the same from every sub-route.
const TABS: readonly { readonly to: string; readonly label: string }[] = [
  { to: '/banking/accounts', label: 'Accounts' },
  { to: '/banking/import', label: 'Import' },
  { to: '/banking/match', label: 'Match' },
  { to: '/banking/reconcile', label: 'Reconcile' },
];

export function BankingScreen(): ReactElement {
  return (
    <BankAccountSelectionProvider>
      <BankingShell />
    </BankAccountSelectionProvider>
  );
}

function BankingShell(): ReactElement {
  const { selectedId } = useSelectedBankAccount();
  // Carry the selection across tabs in the URL, so a refresh or a shared link keeps it.
  const search = selectedId === null ? '' : `?${ACCOUNT_PARAM}=${selectedId}`;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Banking" />
      <nav
        aria-label="Banking"
        className="flex flex-wrap items-center gap-1 border-b border-border"
      >
        {TABS.map((tab) => (
          <NavLink
            key={tab.to}
            to={{ pathname: tab.to, search }}
            className={({ isActive }) =>
              cx(
                '-mb-px flex min-h-11 items-center rounded-t-md px-3 text-base transition-colors md:min-h-9',
                isActive
                  ? 'border-b-2 border-accent font-medium text-text'
                  : 'text-text-muted hover:bg-surface-hover hover:text-text',
              )
            }
          >
            {tab.label}
          </NavLink>
        ))}
        {/* Live feeds are managed on their own screen (B-23); this is the way to it. */}
        <Link
          to="/bank-feeds"
          className="ml-auto flex min-h-11 items-center px-3 text-base text-accent-text hover:underline md:min-h-9"
        >
          Bank feeds
        </Link>
      </nav>

      <Routes>
        <Route index element={<DefaultTab />} />
        <Route path="accounts" element={<BankAccountsScreen />} />
        <Route
          path="import"
          element={
            <NeedsAccount>
              <BankImportScreen />
            </NeedsAccount>
          }
        />
        <Route
          path="match"
          element={
            <NeedsAccount>
              <MatchingScreen />
            </NeedsAccount>
          }
        />
        <Route
          path="reconcile"
          element={
            <NeedsAccount>
              <ReconciliationScreen />
            </NeedsAccount>
          }
        />
        <Route path="*" element={<DefaultTab />} />
      </Routes>
    </div>
  );
}

/** Match when there is an account to match for; otherwise Accounts (W-18). */
function DefaultTab(): ReactElement | null {
  const { accounts, isLoading, isError } = useSelectedBankAccount();
  const { search } = useLocation();
  if (isLoading) return null;
  const pathname = accounts.length === 0 && !isError ? '/banking/accounts' : '/banking/match';
  return <Navigate to={{ pathname, search }} replace />;
}

/**
 * Import, Match and Reconcile all act on a bank account; with none, a picker has nothing to
 * offer, so say so and point at the way out (W-18).
 */
function NeedsAccount({ children }: { readonly children: ReactElement }): ReactElement {
  const { accounts, isLoading, isError } = useSelectedBankAccount();
  const navigate = useNavigate();

  if (!isLoading && !isError && accounts.length === 0) {
    return (
      <EmptyState
        title="Add a bank account first"
        body="Importing, matching and reconciling all work on a bank account. Add one to get started."
        action={
          <Button
            variant="primary"
            onClick={() => {
              void navigate('/banking/accounts');
            }}
          >
            Add a bank account
          </Button>
        }
      />
    );
  }
  return children;
}
