import type { ReactElement } from 'react';

import {
  ErrorBanner,
  formatMoney,
  ResponsiveTable,
  ROW_LINK_ROW_CLASSES,
  RowLink,
} from '../../components';
import { cx } from '../../lib/cx';
import { formatDate, todayLocal } from '../../lib/dates';
import { documentRoute } from '../../lib/routes';
import {
  EmptyRow,
  SettingsSection,
  TABLE_CLASSES,
  TD_CLASSES,
  TH_CLASSES,
} from '../settings/section';
import { useOverdueInvoices } from './queries';

/**
 * What the policies above are chasing right now — secondary to the policy CRUD, which is why
 * it is its own card below the list rather than a tab or a column next to it. Each invoice
 * opens its own page; there is no "send now" because the API publishes none (D-UX-14), so
 * the copy says reminders go out on the schedule instead.
 *
 * There is no dunning-specific "what's overdue" endpoint (`queries.ts`'s
 * `useOverdueInvoices` explains why this reads the AR aging report, `GET
 * /v1/reports/aging`, and flattens it). This panel does not let the date move — unlike
 * `money-in/aging.tsx`'s full report, which makes `asOf` a control because D-40 requires a
 * reproducible historical statement, this is "what needs chasing today", and there is
 * nothing to reproduce about today.
 */
const DISPLAY_LIMIT = 10;

export function OverduePanel(): ReactElement {
  const asOf = todayLocal();
  const overdue = useOverdueInvoices(asOf);
  const items = overdue.data ?? [];
  const shown = items.slice(0, DISPLAY_LIMIT);

  return (
    <SettingsSection
      title="Overdue invoices"
      description="Invoices that are past due today. Reminders go out automatically on the schedules above."
    >
      {overdue.isError && (
        <ErrorBanner
          error={overdue.error}
          onRetry={() => {
            void overdue.refetch();
          }}
        />
      )}

      <ResponsiveTable>
        <table className={TABLE_CLASSES}>
          <caption className="sr-only">Overdue invoices, most overdue first</caption>
          <thead>
            <tr>
              <th scope="col" className={TH_CLASSES}>
                Customer
              </th>
              <th scope="col" className={TH_CLASSES}>
                Invoice
              </th>
              <th scope="col" className={TH_CLASSES}>
                Due
              </th>
              <th scope="col" className={cx(TH_CLASSES, 'text-right')}>
                Days overdue
              </th>
              <th scope="col" className={cx(TH_CLASSES, 'text-right')}>
                Outstanding
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 && (
              <EmptyRow columns={5}>
                {overdue.isPending ? 'Loading…' : `Nothing is overdue as of ${formatDate(asOf)}.`}
              </EmptyRow>
            )}
            {shown.map((entry) => (
              <tr key={entry.documentId} className={ROW_LINK_ROW_CLASSES}>
                <td className={TD_CLASSES}>{entry.contactName}</td>
                <td className={TD_CLASSES}>
                  <RowLink
                    to={documentRoute('invoice', entry.documentId)}
                    aria-label={`Open invoice ${entry.documentNumber}`}
                  >
                    {entry.documentNumber}
                  </RowLink>
                </td>
                <td className={cx(TD_CLASSES, 'tabular-nums')}>{formatDate(entry.dueDate)}</td>
                <td className={cx(TD_CLASSES, 'text-right tabular-nums')}>{entry.daysPastDue}</td>
                <td className={cx(TD_CLASSES, 'text-right font-mono tabular-nums')}>
                  {formatMoney(entry.outstanding)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ResponsiveTable>

      {items.length > DISPLAY_LIMIT && (
        <p className="text-sm text-text-subtle">
          Showing the {DISPLAY_LIMIT} most overdue of {items.length}. The full list is in the
          receivables aging report.
        </p>
      )}
    </SettingsSection>
  );
}
