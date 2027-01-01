import type { ReactElement, ReactNode } from 'react';
import { Link } from 'react-router-dom';

import { useCan } from '../../auth/use-can';
import { PageHeader } from '../../components';
import { cx } from '../../lib/cx';

export type CustomersPageTab = 'customers' | 'statements';

/** The Customers page's title and tabs, which are links because each has its own URL. */
export function CustomersPageHeader({
  tab,
  actions,
}: {
  readonly tab: CustomersPageTab;
  readonly actions?: ReactNode;
}): ReactElement {
  const can = useCan();
  const tabs: readonly { key: CustomersPageTab; label: string; to: string; shown: boolean }[] = [
    { key: 'customers', label: 'Customers', to: '/customers', shown: true },
    {
      key: 'statements',
      label: 'Statements',
      to: '/customers?tab=statements',
      shown: can('reports.read'),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Customers"
        subtitle="Who you sell to, what they owe, and the statements you’ve sent them."
        {...(actions === undefined ? {} : { actions })}
      />
      <nav
        aria-label="Customers"
        className="flex gap-6 overflow-x-auto border-b border-border whitespace-nowrap"
      >
        {tabs
          .filter((entry) => entry.shown)
          .map((entry) => (
            <Link
              key={entry.key}
              to={entry.to}
              aria-current={entry.key === tab ? 'page' : undefined}
              className={cx(
                'inline-flex min-h-[44px] items-center border-b-2 px-1 text-base font-medium md:min-h-9',
                entry.key === tab
                  ? 'border-text text-text'
                  : 'border-transparent text-text-muted hover:text-text',
              )}
            >
              {entry.label}
            </Link>
          ))}
      </nav>
    </div>
  );
}
