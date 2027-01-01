import type { ReactElement } from 'react';
import { Link } from 'react-router-dom';

import {
  useBankAccountPresent,
  useChartPresent,
  useCompanyDetailsDone,
  useFiscalPeriodsPresent,
} from './queries';

interface ChecklistItem {
  readonly key: string;
  readonly label: string;
  readonly hint: string;
  readonly to: string;
  /** `undefined` while loading; an item that never resolves does not block the card. */
  readonly done: boolean | undefined;
  /** An optional step is offered but never keeps the checklist on screen. */
  readonly optional?: boolean;
}

/**
 * The first-run checklist (G-21). State is read from the lists the screens already use, so it
 * cannot disagree with them, and it disappears by itself once the required steps are done —
 * there is no "dismiss" to remember. A step the caller cannot read is left out rather than
 * shown as undone, since they could not complete it anyway.
 */
export function SetupChecklist({
  can,
}: {
  readonly can: ReadonlySet<string>;
}): ReactElement | null {
  const company = useCompanyDetailsDone(can.has('branding.read'));
  const chart = useChartPresent(can.has('accounts.read'));
  const periods = useFiscalPeriodsPresent(can.has('periods.read'));
  const bank = useBankAccountPresent(can.has('banking.read'));

  const items: ChecklistItem[] = [];
  if (can.has('branding.read')) {
    items.push({
      key: 'company',
      label: 'Add your company details',
      hint: 'The name and address printed at the top of your invoices.',
      to: '/settings',
      done: company.data,
    });
  }
  if (can.has('accounts.read')) {
    items.push({
      key: 'chart',
      label: 'Set up your chart of accounts',
      hint: 'The accounts every entry is recorded against.',
      to: '/accounts',
      done: chart.data,
    });
  }
  if (can.has('periods.read')) {
    items.push({
      key: 'periods',
      label: 'Create your fiscal periods',
      hint: 'Entries can only be posted into a period that exists.',
      to: '/settings#fiscal-periods',
      done: periods.data,
    });
  }
  if (can.has('banking.read')) {
    items.push({
      key: 'bank',
      label: 'Add a bank account',
      hint: 'So you can import statements and match transactions.',
      to: '/banking/accounts',
      done: bank.data,
    });
  }
  if (can.has('accounts.write')) {
    items.push({
      key: 'quickbooks',
      label: 'Bring your books over from QuickBooks',
      hint: 'Already using QuickBooks? Import your accounts, contacts and opening balances.',
      to: '/quickbooks-import',
      done: undefined,
      optional: true,
    });
  }

  const required = items.filter((item) => item.optional !== true);
  // Hold the card back until the answers are in, so a finished organization never sees it flash.
  if (required.length === 0 || required.some((item) => item.done === undefined)) return null;
  if (required.every((item) => item.done === true)) return null;

  const doneCount = required.filter((item) => item.done === true).length;

  return (
    <section
      aria-labelledby="setup-checklist"
      className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4"
    >
      <div>
        <h2 id="setup-checklist" className="text-lg font-semibold text-text">
          Finish setting up
        </h2>
        <p className="text-base text-text-muted">
          {doneCount} of {required.length} steps done.
        </p>
      </div>
      <ul className="flex flex-col gap-2">
        {items.map((item) => (
          <li key={item.key} className="flex items-start gap-3">
            <span
              aria-hidden
              className={
                item.done === true
                  ? 'mt-0.5 w-4 text-text-muted'
                  : 'mt-3 w-4 text-text-muted md:mt-0.5'
              }
            >
              {item.done === true ? '✓' : '○'}
            </span>
            <div className="min-w-0">
              {item.done === true ? (
                <span className="text-base text-text-muted line-through">{item.label}</span>
              ) : (
                <Link
                  to={item.to}
                  className="inline-flex min-h-11 items-center text-base font-medium text-accent-text hover:underline md:min-h-6"
                >
                  {item.label}
                </Link>
              )}
              {item.done !== true && <p className="text-base text-text-muted">{item.hint}</p>}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
