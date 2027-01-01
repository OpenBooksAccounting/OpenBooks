import type { ReactElement, ReactNode } from 'react';
import { Link } from 'react-router-dom';

import { useCan } from '../../auth/use-can';
import { PageHeader, Pill } from '../../components';
import { cx } from '../../lib/cx';
import { useCustomerPayments } from './payments-queries';

/**
 * The Invoices page's title and tabs (D-UX-17), the receivables mirror of
 * `purchases/page-header.tsx`: invoices, the schedules that make them, credit notes and the
 * money received are one job, so they are one page and one menu entry. The tabs are links
 * because each is a place with its own URL and filters.
 */
export type InvoicesTab = 'invoices' | 'recurring' | 'credits' | 'payments';

export function invoicesTabPath(tab: InvoicesTab): string {
  return tab === 'invoices' ? '/sales' : `/sales?tab=${tab}`;
}

export function InvoicesPageHeader({
  tab,
  actions,
}: {
  readonly tab: InvoicesTab;
  readonly actions?: ReactNode;
}): ReactElement {
  const can = useCan();
  const seesInvoices = can('invoices.read');
  const seesPayments = can('payments_received.read');
  const toApply = useCustomerPayments({ state: 'to_apply', limit: 1 }, seesPayments).data?.total;

  const tabs: readonly { key: InvoicesTab; label: string; note?: string; shown: boolean }[] = [
    { key: 'invoices', label: 'Invoices', shown: seesInvoices },
    { key: 'recurring', label: 'Recurring', shown: seesInvoices },
    { key: 'credits', label: 'Credit notes', shown: can('credit_notes.read') },
    {
      key: 'payments',
      label: 'Payments',
      shown: seesPayments,
      ...(toApply === undefined || toApply === 0 ? {} : { note: `${String(toApply)} to apply` }),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Invoices"
        subtitle="What customers owe you, and what they’ve paid."
        {...(actions === undefined ? {} : { actions })}
      />
      <nav
        aria-label="Invoices"
        className="flex gap-6 overflow-x-auto border-b border-border whitespace-nowrap"
      >
        {tabs
          .filter((entry) => entry.shown || entry.key === tab)
          .map((entry) => (
            <Link
              key={entry.key}
              to={invoicesTabPath(entry.key)}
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
