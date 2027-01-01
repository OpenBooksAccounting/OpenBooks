import type { ReactElement, ReactNode } from 'react';

import { BarList, ChartLegend, ColumnChart, LineChart, formatMoney } from '../../components';
import type { ChartSeries } from '../../components';
import { formatDate, formatDayShort, formatMonth } from '../../lib/dates';
import { useCashProjection, useMonthlyProfitAndLoss, useReceivablesByAge } from './queries';
import { CardLink, LOADING, LOAD_FAILED, basisParam } from './shared';

/**
 * Home's three charts (D-UX-15, DS-G). Each is one report drawn: the headline, the shape, and a
 * link to the report with the same dates, where every figure can be read and drilled into.
 * All three need `reports.read`, so the caller decides once whether to render them.
 */

interface ChartCardProps {
  readonly title: string;
  readonly amount: string | undefined;
  readonly failed: boolean;
  readonly detail: ReactNode;
  /** Said instead of drawing axes around nothing (DS-G6); `null` when there is data. */
  readonly empty: string | null;
  readonly note?: string;
  readonly to: string;
  readonly linkLabel: string;
  readonly children: ReactNode;
}

function ChartCard({
  title,
  amount,
  failed,
  detail,
  empty,
  note,
  to,
  linkLabel,
  children,
}: ChartCardProps): ReactElement {
  return (
    <section
      aria-label={title}
      className="flex min-w-0 flex-col gap-4 rounded-lg border border-border bg-surface p-4"
    >
      <div className="flex flex-col gap-1">
        <h2 className="text-base font-medium text-text-muted">{title}</h2>
        {amount === undefined ? (
          <p className="text-base text-text-muted">{failed ? LOAD_FAILED : LOADING}</p>
        ) : empty !== null ? (
          <p className="text-base text-text-muted">{empty}</p>
        ) : (
          <>
            <p className="text-2xl font-semibold text-text tabular-nums">{formatMoney(amount)}</p>
            <p className="text-sm text-text-muted">{detail}</p>
          </>
        )}
      </div>
      {amount !== undefined && empty === null && children}
      <div className="mt-auto flex flex-col gap-1">
        {note !== undefined && amount !== undefined && empty === null && (
          <p className="max-w-prose text-sm text-text-muted">{note}</p>
        )}
        <CardLink to={to}>{linkLabel}</CardLink>
      </div>
    </section>
  );
}

const INCOME_AND_EXPENSES: readonly ChartSeries[] = [
  { key: 'income', label: 'Income', color: 'chart-1' },
  { key: 'expenses', label: 'Expenses', color: 'chart-2' },
];

function dayOf(date: string): number {
  return Number(date.slice(8));
}

/** `'Nov 1–6'` for a month still in progress, `'Nov'` for a whole one. */
function monthAxisLabel(month: { readonly from: string; readonly to: string }, partial: boolean) {
  if (!partial) return formatMonth(month.from, 'short');
  const first = formatDayShort(month.from);
  return month.to === month.from ? first : `${first}–${String(dayOf(month.to))}`;
}

/** Whether `date` is the last day of its month: the next day is a 1st. Calendar maths in UTC. */
function isMonthEnd(date: string): boolean {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, (day ?? 1) + 1)).getUTCDate() === 1;
}

export function IncomeAndExpensesChart(): ReactElement {
  const query = useMonthlyProfitAndLoss(true);
  const months = query.data?.months ?? [];
  const first = months[0];
  const last = months.at(-1);
  const net = months.reduce((sum, month) => sum + BigInt(month.netIncome), 0n);
  const hasActivity = months.some((month) => month.revenue !== '0' || month.expenses !== '0');

  return (
    <ChartCard
      title="Income and expenses"
      amount={query.data === undefined ? undefined : net.toString()}
      failed={query.isError}
      detail={`Net income since ${formatDate(first?.from)}`}
      empty={
        hasActivity
          ? null
          : `No income or expenses recorded since ${formatDate(first?.from)}. They show here once an invoice, bill or journal entry is posted.`
      }
      to={
        first === undefined || last === undefined
          ? '/reports'
          : `/reports?preset=custom&from=${first.from}&to=${last.to}${basisParam(query.data?.basis)}`
      }
      linkLabel="Open profit and loss"
    >
      <div className="flex flex-col gap-2">
        <ChartLegend series={INCOME_AND_EXPENSES} />
        <ColumnChart
          label="Income and expenses by month"
          series={INCOME_AND_EXPENSES}
          points={months.map((month) => {
            const partial = month === last && !isMonthEnd(month.to);
            return {
              axisLabel: monthAxisLabel(month, partial),
              title: `${formatMonth(month.from)} ${month.from.slice(0, 4)}${partial ? ' so far' : ''}`,
              amounts: [month.revenue, month.expenses],
              extra: { label: 'Net income', amount: month.netIncome },
            };
          })}
        />
      </div>
    </ChartCard>
  );
}

/** Everything past due, added from the buckets rather than read as total less current. */
function lateAmount(totals: NonNullable<ReturnType<typeof useReceivablesByAge>['data']>): bigint {
  return [totals.days1To30, totals.days31To60, totals.days61To90, totals.days90Plus].reduce(
    (sum, amount) => sum + BigInt(amount),
    0n,
  );
}

export function ProjectedCashChart(): ReactElement {
  const query = useCashProjection(true);
  const receivables = useReceivablesByAge(true);
  const data = query.data;
  const end = data?.buckets.at(-1);
  const late = receivables.data === undefined ? 0n : lateAmount(receivables.data);

  const points =
    data === undefined
      ? []
      : [
          { axisLabel: 'Today', title: 'Today', amount: data.openingCash },
          ...data.buckets.map((bucket) => ({
            axisLabel: formatDayShort(bucket.periodEnd),
            title: formatDate(bucket.periodEnd),
            amount: bucket.projectedClosingCash,
          })),
        ];

  // The projection puts everything overdue in its first week, which is the assumption most
  // likely to be wrong, so the card says it, with the amount that depends on customers.
  const assumption =
    late > 0n ? `, including the ${formatMoney(late.toString())} your customers are late on` : '';

  return (
    <ChartCard
      title="Projected cash"
      amount={data === undefined ? undefined : (end?.projectedClosingCash ?? data.openingCash)}
      failed={query.isError}
      detail={`Expected by ${formatDate(end?.periodEnd)}, from ${formatMoney(data?.openingCash ?? '0')} today`}
      empty={
        points.some((point) => point.amount !== '0')
          ? null
          : 'No cash or open invoices and bills to project from yet.'
      }
      note={`Counts open invoices and bills only, and assumes everything overdue is paid this week${assumption}.`}
      to="/reports?report=cash-flow-projection"
      linkLabel="Open cash-flow projection"
    >
      <LineChart label="Projected cash by week" seriesLabel="Cash" points={points} />
    </ChartCard>
  );
}

export function ReceivablesByAgeChart(): ReactElement {
  const query = useReceivablesByAge(true);
  const totals = query.data;
  const late = totals === undefined ? 0n : lateAmount(totals);
  const rows =
    totals === undefined
      ? []
      : [
          { label: 'Not due yet', amount: totals.current },
          { label: '1–30 days late', amount: totals.days1To30, late: true },
          { label: '31–60 days late', amount: totals.days31To60, late: true },
          { label: '61–90 days late', amount: totals.days61To90, late: true },
          { label: 'Over 90 days late', amount: totals.days90Plus, late: true },
        ];

  return (
    <ChartCard
      title="Who owes you, by age"
      amount={totals?.total}
      failed={query.isError}
      detail={
        late > 0n ? (
          <span className="font-medium text-danger-text">
            {formatMoney(late.toString())} is late
          </span>
        ) : (
          'Nothing late'
        )
      }
      empty={rows.some((row) => row.amount !== '0') ? null : 'Nobody owes you anything right now.'}
      to="/reports?report=aging"
      linkLabel="Open aging"
    >
      <BarList label="Amount owed to you by age" rows={rows} />
    </ChartCard>
  );
}
