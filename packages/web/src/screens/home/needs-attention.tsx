import type { ReactElement } from 'react';

import {
  useCapturesToReview,
  useOpenPendingPayments,
  useStatementLinesSummary,
  useUnpostedEntries,
} from './queries';
import type { PageCount } from './queries';
import { CardLink, LOADING, LOAD_FAILED } from './shared';

interface Item {
  readonly key: string;
  readonly title: string;
  readonly detail: string;
  readonly to: string;
  readonly linkLabel: string;
  readonly count: PageCount | undefined;
  readonly failed: boolean;
}

/**
 * Work that no figure above already leads to (D-UX-15). Overdue invoices, bills to pay and bank
 * lines are on the cards they belong to; listing them here as well put each on the page twice.
 * Only what is actually waiting is listed.
 */
export function NeedsAttention({
  can,
}: {
  readonly can: ReadonlySet<string>;
}): ReactElement | null {
  const canPayments = can.has('pending_payments.read');
  const canCaptures = can.has('bills.read');
  const canEntries = can.has('journals.read');
  // The cash card carries this count, and needs `reports.read`; without it the count is here.
  const canLines = can.has('banking.read') && !can.has('reports.read');

  const payments = useOpenPendingPayments(canPayments);
  const captures = useCapturesToReview(canCaptures);
  const entries = useUnpostedEntries(canEntries);
  const lines = useStatementLinesSummary(canLines);

  const items: Item[] = [];
  if (canPayments) {
    items.push({
      key: 'payments',
      title: 'Payments waiting to be issued',
      detail: 'Built and ready for someone to issue.',
      to: '/purchases?tab=payments',
      linkLabel: 'Open payments',
      count: payments.data === undefined ? undefined : { count: payments.data, more: false },
      failed: payments.isError,
    });
  }
  if (canLines) {
    const unmatched = lines.data?.unmatchedCount;
    items.push({
      key: 'lines',
      title: 'Bank lines to match',
      detail: 'Imported from your bank and not matched yet.',
      to: '/banking/match',
      linkLabel: 'Match transactions',
      count: unmatched === undefined ? undefined : { count: unmatched, more: false },
      failed: lines.isError,
    });
  }
  if (canCaptures) {
    items.push({
      key: 'captures',
      title: 'Scanned bills to check',
      detail: 'Read from a file or email, waiting for you to confirm the details.',
      to: '/purchases?tab=capture',
      linkLabel: 'Check scanned bills',
      count: captures.data,
      failed: captures.isError,
    });
  }
  if (canEntries) {
    const reviews = can.has('agents.review');
    items.push({
      key: 'entries',
      title: 'Journal entries not posted',
      detail: reviews
        ? 'Drafts from people and agents, waiting for a decision.'
        : 'Drafts that do not count in any report until they are posted.',
      to: reviews ? '/agent-proposals' : '/journal-entry',
      linkLabel: reviews ? 'Review entries' : 'Open drafts',
      count: entries.data,
      failed: entries.isError,
    });
  }

  if (items.length === 0) return null;

  const loading = items.some((item) => item.count === undefined && !item.failed);
  const waiting = items.filter((item) => item.failed || (item.count?.count ?? 0) > 0);

  return (
    <section
      aria-labelledby="needs-attention"
      className="flex min-w-0 flex-col gap-3 rounded-lg border border-border bg-surface p-4"
    >
      <h2 id="needs-attention" className="text-lg font-semibold text-text">
        Needs attention
      </h2>
      {waiting.length === 0 ? (
        <p className="text-base text-text-muted">
          {loading ? LOADING : 'Nothing else is waiting.'}
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {waiting.map((item) => (
            <li key={item.key} className="flex gap-4 py-3 first:pt-0 last:pb-0">
              <p className="w-12 shrink-0 text-2xl font-semibold text-text tabular-nums">
                {item.count === undefined
                  ? '—'
                  : `${String(item.count.count)}${item.count.more ? '+' : ''}`}
              </p>
              <div className="flex min-w-0 flex-col">
                <h3 className="text-base font-medium text-text">{item.title}</h3>
                <p className="text-sm text-text-muted">{item.failed ? LOAD_FAILED : item.detail}</p>
                <CardLink to={item.to}>{item.linkLabel}</CardLink>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
