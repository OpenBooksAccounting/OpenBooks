import type { ReactElement } from 'react';

import { ErrorBanner, formatMoney } from '../../components';
import { cx } from '../../lib/cx';
import type { InvoicesSummaryResult } from './queries';

/** The cards that narrow the list. "Received" lists payments instead, so it is not one. */
export type InvoiceSummaryFilter = 'unpaid' | 'overdue';

/**
 * The three headline figures above the invoices list: what is owed, how much of it is
 * late, and what came in over the last 30 days (the AR mirror of
 * `purchases/summary-cards.tsx`).
 *
 * Every number is the server's — `useInvoicesSummary` reads them from
 * `/v1/invoices/summary`, where outstanding is total minus allocations computed on read
 * (D-34). Nothing here sums the invoice page: that page is one of many, so a browser total
 * would be wrong past the first.
 *
 * The first two are filter toggles over the list below. The third counts money received,
 * which the invoice list cannot show, so it leads to the payments.
 *
 * Below `sm` the cards are a horizontal-scroll strip so the third peeks and invites the
 * scroll (D-123's compact-tier polish); at `sm` and up they are a three-column grid.
 */
export function InvoicesSummaryCards({
  summary,
  activeFilter,
  onSelectFilter,
  onShowPayments,
}: {
  readonly summary: InvoicesSummaryResult;
  readonly activeFilter: InvoiceSummaryFilter | null;
  readonly onSelectFilter: (filter: InvoiceSummaryFilter) => void;
  /** Absent for someone who cannot see payments, and the card is then only a figure. */
  readonly onShowPayments?: () => void;
}): ReactElement {
  if (summary.error != null) {
    return <ErrorBanner error={summary.error} onRetry={summary.refetch} />;
  }

  const data = summary.data;
  const plural = (count: number): string => (count === 1 ? 'invoice' : 'invoices');

  return (
    <div className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-1 sm:mx-0 sm:grid sm:grid-cols-3 sm:gap-4 sm:overflow-visible sm:px-0 sm:pb-0">
      <Card
        label="Owed to you"
        subtext={data === null ? '' : `Across ${String(data.openCount)} ${plural(data.openCount)}`}
        amount={data === null ? null : formatMoney(data.totalUnpaid)}
        action="filter the list"
        pressed={activeFilter === 'unpaid'}
        onSelect={() => {
          onSelectFilter('unpaid');
        }}
      />
      <Card
        label="Overdue"
        subtext={
          data === null ? '' : `${String(data.overdueCount)} ${plural(data.overdueCount)} late`
        }
        amount={data === null ? null : formatMoney(data.totalOverdue)}
        tone={data !== null && data.totalOverdue !== '0' ? 'danger' : 'neutral'}
        action="filter the list"
        pressed={activeFilter === 'overdue'}
        onSelect={() => {
          onSelectFilter('overdue');
        }}
      />
      <Card
        label="Received, last 30 days"
        subtext={onShowPayments === undefined ? 'Money in from customers' : 'See payments'}
        amount={data === null ? null : formatMoney(data.paidLast30Days)}
        tone="success"
        action="see payments"
        {...(onShowPayments === undefined ? {} : { onSelect: onShowPayments })}
      />
    </div>
  );
}

const AMOUNT_TONE = {
  neutral: 'text-text',
  danger: 'text-danger-text',
  success: 'text-success-text',
} as const;

function Card({
  label,
  subtext,
  amount,
  tone = 'neutral',
  action,
  pressed,
  onSelect,
}: {
  readonly label: string;
  readonly subtext: string;
  /** Null while loading: a pulsing bar keeps the row's height until the figure arrives. */
  readonly amount: string | null;
  readonly tone?: keyof typeof AMOUNT_TONE;
  readonly action: string;
  readonly pressed?: boolean;
  readonly onSelect?: () => void;
}): ReactElement {
  const classes = cx(
    'min-w-[14rem] shrink-0 rounded-lg border bg-surface p-4 text-left sm:min-w-0',
    pressed === true ? 'border-accent ring-1 ring-accent' : 'border-border',
  );
  const body = (
    <>
      <p className="text-sm font-medium text-text-muted">{label}</p>
      {amount === null ? (
        <div className="mt-2 h-7 w-28 animate-pulse rounded bg-surface-sunken" aria-hidden />
      ) : (
        <p
          className={cx(
            'mt-1 text-2xl font-semibold sm:text-xl lg:text-2xl tabular-nums',
            AMOUNT_TONE[tone],
          )}
        >
          {amount}
        </p>
      )}
      {subtext === '' ? (
        <div className="mt-2 h-4 w-20 animate-pulse rounded bg-surface-sunken" aria-hidden />
      ) : (
        <p className="mt-1 text-sm text-text-muted">{subtext}</p>
      )}
    </>
  );

  if (onSelect === undefined) return <div className={classes}>{body}</div>;
  return (
    <button
      type="button"
      {...(pressed === undefined ? {} : { 'aria-pressed': pressed })}
      // Named for what it does, not for its three stacked text lines: a screen reader hears
      // "Overdue: $1,125.00, filter the list" rather than the figures run together.
      aria-label={amount === null ? `${label}, ${action}` : `${label}: ${amount}, ${action}`}
      onClick={onSelect}
      className={cx(classes, 'transition-colors hover:bg-surface-hover')}
    >
      {body}
    </button>
  );
}
