import type { ReactElement } from 'react';

import { cx } from '../../lib/cx';
import { formatMoney } from '../../money/format';

export interface BarListRow {
  readonly label: string;
  /** Wire minor units. A credit (below zero) keeps its figure and draws no bar. */
  readonly amount: string;
  /** Overdue money, the one status a chart paints (DS-G2). The label must say so too. */
  readonly late?: boolean;
}

export interface BarListProps {
  readonly label: string;
  readonly rows: readonly BarListRow[];
}

/** Amounts across a few named buckets: a list first, with a bar under each for comparison. */
export function BarList({ label, rows }: BarListProps): ReactElement {
  const amounts = rows.map((row) => BigInt(row.amount));
  const largest = amounts.reduce((max, amount) => (amount > max ? amount : max), 0n);

  return (
    <ul aria-label={label} className="flex flex-col gap-2.5">
      {rows.map((row, index) => {
        const amount = amounts[index] ?? 0n;
        // Tenths of a percent, in bigint; a real but tiny amount still shows a sliver.
        const share =
          largest === 0n || amount <= 0n ? 0 : Math.max(1, Number((amount * 1000n) / largest) / 10);
        return (
          <li key={row.label} className="flex flex-col gap-1">
            <div className="flex justify-between gap-3 text-sm">
              <span className="text-text-muted">{row.label}</span>
              <span className="font-mono text-text tabular-nums">{formatMoney(row.amount)}</span>
            </div>
            <div aria-hidden className="h-2 rounded-sm bg-surface-sunken">
              <div
                className={cx(
                  'h-2 rounded-r-sm',
                  row.late === true ? 'bg-chart-late' : 'bg-chart-1',
                )}
                style={{ width: `${String(share)}%` }}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
