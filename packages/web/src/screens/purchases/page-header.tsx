import type { ReactElement, ReactNode } from 'react';
import { Link } from 'react-router-dom';

import { useCan } from '../../auth/use-can';
import { PageHeader, Pill } from '../../components';
import { cx } from '../../lib/cx';
import { useBillCaptures } from '../bill-captures/queries';
import { usePendingPayments } from '../pay-bills/queries';

/**
 * The Bills page's title and tabs. Bills, captured bills, vendor credits and payments are one
 * job done in order, so they are one page and one menu entry (D-UX-16); each tab renders this
 * header with its own action in it, because the primary action follows the tab (DS-A2).
 *
 * The tabs are links, not buttons: each is a place with its own URL and filters, and a link
 * is what makes opening one in a new window work. Switching drops the other tab's filters.
 */
export type BillsTab = 'bills' | 'capture' | 'credits' | 'payments';

export function billsTabPath(tab: BillsTab): string {
  return tab === 'bills' ? '/purchases' : `/purchases?tab=${tab}`;
}

export function BillsPageHeader({
  tab,
  actions,
}: {
  readonly tab: BillsTab;
  readonly actions?: ReactNode;
}): ReactElement {
  const can = useCan();
  const seesBills = can('bills.read');
  const seesQueue = can('pending_payments.read');
  const captures = useBillCaptures('extracted', seesBills);
  const waiting = usePendingPayments('open', seesQueue);

  const toReview = captures.items.length;
  const toIssue = waiting.data?.length ?? 0;

  const tabs: readonly { key: BillsTab; label: string; note?: string; shown: boolean }[] = [
    { key: 'bills', label: 'Bills', shown: seesBills },
    {
      key: 'capture',
      label: 'Bill capture',
      shown: seesBills,
      ...(toReview > 0
        ? { note: `${String(toReview)}${captures.truncated ? '+' : ''} to review` }
        : {}),
    },
    { key: 'credits', label: 'Vendor credits', shown: can('vendor_credits.read') },
    {
      key: 'payments',
      label: 'Payments',
      shown: seesQueue || can('payments_made.read'),
      ...(toIssue > 0 ? { note: `${String(toIssue)} to issue` } : {}),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Bills"
        subtitle="What you owe your vendors, and what you’ve paid them."
        {...(actions === undefined ? {} : { actions })}
      />
      <nav
        aria-label="Bills"
        className="flex gap-6 overflow-x-auto border-b border-border whitespace-nowrap"
      >
        {tabs
          .filter((entry) => entry.shown || entry.key === tab)
          .map((entry) => (
            <Link
              key={entry.key}
              to={billsTabPath(entry.key)}
              aria-current={entry.key === tab ? 'page' : undefined}
              className={cx(
                'inline-flex min-h-[44px] items-center gap-2 border-b-2 px-1 text-base font-medium md:min-h-9',
                entry.key === tab
                  ? 'border-text text-text'
                  : 'border-transparent text-text-muted hover:text-text',
              )}
            >
              {entry.label}
              {entry.note !== undefined && <Pill tone="accent">{entry.note}</Pill>}
            </Link>
          ))}
      </nav>
    </div>
  );
}
