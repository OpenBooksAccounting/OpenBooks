import type { ReactElement, ReactNode } from 'react';

import { formatMoney } from '../../components';
import { formatDate, formatMonth } from '../../lib/dates';
import {
  useBillsSummary,
  useCashProjection,
  useInvoicesSummary,
  useMonthlyProfitAndLoss,
  useStatementLinesSummary,
} from './queries';
import { CardLink, LOADING, LOAD_FAILED, basisParam, plural } from './shared';

interface SummaryCardProps {
  readonly title: string;
  /** Wire minor units; `undefined` until it is known. */
  readonly amount: string | undefined;
  readonly failed: boolean;
  readonly detail: ReactNode;
  readonly to: string;
  readonly linkLabel: string;
}

function SummaryCard({
  title,
  amount,
  failed,
  detail,
  to,
  linkLabel,
}: SummaryCardProps): ReactElement {
  return (
    <section
      aria-label={title}
      className="flex min-w-0 flex-col gap-1 rounded-lg border border-border bg-surface p-4"
    >
      <h2 className="text-sm font-medium text-text-muted">{title}</h2>
      <p className="text-2xl font-semibold text-text tabular-nums">
        {amount === undefined ? '—' : formatMoney(amount)}
      </p>
      <p className="text-sm text-text-muted">
        {failed ? LOAD_FAILED : amount === undefined ? LOADING : detail}
      </p>
      <CardLink to={to}>{linkLabel}</CardLink>
    </section>
  );
}

function Late({ amount }: { readonly amount: string }): ReactElement {
  return <span className="font-medium text-danger-text">{formatMoney(amount)} late</span>;
}

/**
 * The top row (D-UX-15): four figures, each ending in the work behind it. A count that belongs
 * to a figure (overdue invoices under what is owed) lives on that card and nowhere else, so
 * the same number is never on the page twice.
 */
export function SummaryCards({ can }: { readonly can: ReadonlySet<string> }): ReactElement | null {
  const canReports = can.has('reports.read');
  const canInvoices = can.has('invoices.read');
  const canBills = can.has('bills.read');
  const canMatch = canReports && can.has('banking.read');

  const cash = useCashProjection(canReports);
  const lines = useStatementLinesSummary(canMatch);
  const invoices = useInvoicesSummary(canInvoices);
  const bills = useBillsSummary(canBills);
  const months = useMonthlyProfitAndLoss(canReports);

  if (!canReports && !canInvoices && !canBills) return null;

  const unmatched = lines.data?.unmatchedCount ?? 0;
  // The last entry is the month in progress; "last month" is the newest complete one.
  const lastMonth = months.data?.months.at(-2);
  const monthBefore = months.data?.months.at(-3);

  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {canReports && (
        <SummaryCard
          title="Cash in the bank"
          amount={cash.data?.openingCash}
          failed={cash.isError}
          detail={`As of ${formatDate(cash.data?.asOf)}`}
          to={canMatch ? '/banking/match' : '/reports?report=cash-flow'}
          linkLabel={
            !canMatch
              ? 'Open cash flow'
              : unmatched > 0
                ? `${plural(unmatched, 'bank line', 'bank lines')} to match`
                : 'Match transactions'
          }
        />
      )}
      {canInvoices && (
        <SummaryCard
          title="Owed to you"
          amount={invoices.data?.totalUnpaid}
          failed={invoices.isError}
          detail={
            (invoices.data?.overdueCount ?? 0) > 0 ? (
              <Late amount={invoices.data?.totalOverdue ?? '0'} />
            ) : (
              'Nothing late'
            )
          }
          to={(invoices.data?.overdueCount ?? 0) > 0 ? '/sales?card=overdue' : '/sales'}
          linkLabel={
            (invoices.data?.overdueCount ?? 0) > 0
              ? plural(invoices.data?.overdueCount ?? 0, 'overdue invoice', 'overdue invoices')
              : 'Open invoices'
          }
        />
      )}
      {canBills && (
        <SummaryCard
          title="You owe"
          amount={bills.data?.totalUnpaid}
          failed={bills.isError}
          detail={
            (bills.data?.overdueCount ?? 0) > 0 ? (
              <Late amount={bills.data?.totalOverdue ?? '0'} />
            ) : (
              'Nothing late'
            )
          }
          to={
            (bills.data?.openCount ?? 0) > 0 && can.has('pending_payments.read')
              ? '/pay-bills'
              : '/purchases'
          }
          linkLabel={
            (bills.data?.openCount ?? 0) > 0
              ? `${plural(bills.data?.openCount ?? 0, 'bill', 'bills')} to pay`
              : 'Open bills'
          }
        />
      )}
      {canReports && (
        <SummaryCard
          title={
            lastMonth === undefined ? 'Net income' : `Net income, ${formatMonth(lastMonth.from)}`
          }
          amount={lastMonth?.netIncome}
          failed={months.isError}
          detail={
            monthBefore === undefined
              ? null
              : `${formatMonth(monthBefore.from)} was ${formatMoney(monthBefore.netIncome)}`
          }
          to={`/reports?preset=last-month${basisParam(months.data?.basis)}`}
          linkLabel="Open profit and loss"
        />
      )}
    </div>
  );
}
