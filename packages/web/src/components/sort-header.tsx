import type { ReactElement, ReactNode } from 'react';

import { cx } from '../lib/cx';

export type SortOrder = 'asc' | 'desc';

export interface SortHeaderProps<Key extends string> {
  readonly sortKey: Key;
  /** What the table is sorted by now; `null` when it is in an order no heading names. */
  readonly active: Key | null;
  readonly order: SortOrder;
  /** Called with the order this heading should apply next. */
  readonly onSort: (key: Key, order: SortOrder) => void;
  /** Where a first click starts. Dates and amounts usually want the newest or largest. */
  readonly firstOrder?: SortOrder;
  readonly align?: 'left' | 'right';
  readonly className?: string;
  readonly children: ReactNode;
}

/**
 * A column heading that sorts. The heading is a real button and the `th` carries
 * `aria-sort`, so the order is announced and not only drawn. Every sortable heading shows a
 * faint arrow, because a heading that only reveals it sorts once clicked never gets clicked.
 */
export function SortHeader<Key extends string>({
  sortKey,
  active,
  order,
  onSort,
  firstOrder = 'asc',
  align = 'left',
  className,
  children,
}: SortHeaderProps<Key>): ReactElement {
  const on = active === sortKey;
  const flipped = order === 'asc' ? 'desc' : 'asc';
  return (
    <th
      scope="col"
      aria-sort={on ? (order === 'asc' ? 'ascending' : 'descending') : 'none'}
      className={cx(className, align === 'right' && 'text-right')}
    >
      <button
        type="button"
        className="inline-flex min-h-6 items-center gap-1 rounded-sm font-medium whitespace-nowrap hover:text-text"
        onClick={() => {
          onSort(sortKey, on ? flipped : firstOrder);
        }}
      >
        {children}
        <span aria-hidden className={on ? 'text-text' : 'text-text-subtle'}>
          {on ? (order === 'asc' ? '↑' : '↓') : '↕'}
        </span>
      </button>
    </th>
  );
}
