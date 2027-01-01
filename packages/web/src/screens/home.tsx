import type { ReactElement, ReactNode } from 'react';
import { Link } from 'react-router-dom';

import { permissionSet } from '../auth/identity';
import type { CallerIdentity } from '../auth/identity';
import { EmptyState, PageHeader } from '../components';
import { cx } from '../lib/cx';
import { IncomeAndExpensesChart, ProjectedCashChart, ReceivablesByAgeChart } from './home/charts';
import { NeedsAttention } from './home/needs-attention';
import { SetupChecklist } from './home/setup-checklist';
import { SummaryCards } from './home/summary-cards';

/**
 * Home (OB-268, OB-295; D-UX-15): how the business is doing, then what is waiting. Four figures
 * that each link to the work behind them, three charts that each link to their report, and a
 * list of whatever no figure covers. D-UX-9 first made this a task list with no charts; the
 * owner chose this layout over it once both existed to compare.
 *
 * **Permission-aware, and advisory like the nav (D-25).** A card or chart is omitted when the
 * caller cannot read the thing it summarises; a query is not even issued for it. Nothing here
 * gates access — every linked screen still answers for itself.
 */
export interface HomeScreenProps {
  readonly identity: CallerIdentity;
}

/** Any one of these puts at least one card on the page. */
const READS_SOMETHING = [
  'reports.read',
  'invoices.read',
  'bills.read',
  'pending_payments.read',
  'banking.read',
  'journals.read',
] as const;

export function HomeScreen({ identity }: HomeScreenProps): ReactElement {
  const can = permissionSet(identity);
  const canReports = can.has('reports.read');

  const quickActions: ReactElement[] = [];
  if (can.has('invoices.read') && can.has('invoices.write')) {
    // The invoice list is where a draft is started (it needs a customer first), so this lands
    // there rather than on an editor route that does not exist.
    quickActions.push(
      <ActionLink key="invoice" to="/sales" primary>
        New invoice
      </ActionLink>,
    );
  }
  if (can.has('bills.read') && can.has('bills.write')) {
    quickActions.push(
      <ActionLink key="bill" to="/purchases/bills/new">
        New bill
      </ActionLink>,
    );
  }
  if (can.has('payments_received.read')) {
    quickActions.push(
      <ActionLink key="payment" to="/sales?tab=payments">
        Record payment
      </ActionLink>,
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Home"
        subtitle="How the business is doing, and what needs you today."
        actions={quickActions.length > 0 ? quickActions : undefined}
      />
      <SetupChecklist can={can} />
      {READS_SOMETHING.some((permission) => can.has(permission)) ? (
        <>
          <SummaryCards can={can} />
          {canReports && (
            <div className="grid gap-5 lg:grid-cols-2">
              <IncomeAndExpensesChart />
              <ProjectedCashChart />
            </div>
          )}
          <div className={cx('grid gap-5', canReports ? 'lg:grid-cols-2' : '')}>
            {canReports && <ReceivablesByAgeChart />}
            <NeedsAttention can={can} />
          </div>
        </>
      ) : (
        <EmptyState
          title="Nothing to show here yet"
          body="Use the menu to open the parts of OpenBooks your role can see."
        />
      )}
    </div>
  );
}

function ActionLink({
  to,
  primary = false,
  children,
}: {
  readonly to: string;
  readonly primary?: boolean;
  readonly children: ReactNode;
}): ReactElement {
  return (
    <Link
      to={to}
      className={cx(
        'inline-flex h-11 items-center justify-center rounded-md border px-3 text-base font-medium transition-colors md:h-9',
        primary
          ? 'border-transparent bg-accent text-accent-on hover:bg-accent-hover'
          : 'border-control bg-surface text-text hover:bg-surface-hover',
      )}
    >
      {children}
    </Link>
  );
}
