import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import {
  Button,
  EmptyState,
  ErrorBanner,
  Field,
  FieldLabel,
  FilterPanel,
  Pill,
  ResponsiveTable,
  ROW_LINK_ROW_CLASSES,
  RowLink,
  TextInput,
} from '../../components';
import { formatDate, formatTimestamp } from '../../lib/dates';
import { documentRoute } from '../../lib/routes';
import { useUrlFilters } from '../../lib/use-url-filters';
import { enumLabel } from '../../lib/vocab';
import { useIsCompact } from '../../lib/use-viewport';
import { formatMoney } from '../../money/format';
import { useJournalsList } from './queries';
import type { JournalSummary, JournalsFilters } from './queries';

/**
 * The posted-journals list (OB-236). `document-list.tsx`'s shape: a `<ResponsiveTable>`
 * desktop table that collapses to a stack of cards below `md` (D-123), with each row or
 * card opening the journal it names.
 *
 * Newest first, paged on demand with "Load more" (OB-259, B-1: the first version fetched
 * one page oldest-first and ignored `nextCursor`, so recent entries were unreachable).
 * Filters are an entry-date range and a memo/reference search — the ways a person looks
 * for a specific entry. They live in the URL (`useUrlFilters`) so a filtered view survives
 * a reload and can be linked. There is still no summary card: the trial balance and the
 * audit report cover the aggregate view.
 *
 * `source` is a free string on the wire; the labels below cover every source the server
 * writes today, and anything else reads "Unknown" rather than a raw code (DS-D5).
 */
const KNOWN_SOURCE_LABELS: Readonly<Record<string, string>> = {
  manual: 'Manual',
  reversal: 'Reversal',
  recurring: 'Recurring',
  invoice: 'Invoice',
  bill: 'Bill',
  expense: 'Expense',
  credit_note: 'Credit note',
  vendor_credit: 'Vendor credit',
  payment: 'Payment',
  clearing: 'Payment matching',
  inventory: 'Inventory',
  depreciation: 'Depreciation',
  disposal: 'Asset disposal',
  opening: 'Opening balance',
};

/** An unrecognised source reads "Unknown" rather than a raw code (DS-D5). */
function sourceLabel(source: string): string {
  return enumLabel(KNOWN_SOURCE_LABELS, source);
}

/**
 * Whether this entry has since been reversed (OB-236) — the "Reversed" status badge, or
 * nothing. The other direction, "is a reversal", is carried by the source column's pill
 * (accented) rather than repeated here, so a reversing entry and a superseded one read as
 * two distinct signals instead of one word meaning both.
 */
function ReversedBadge({ journal }: { readonly journal: JournalSummary }): ReactElement | null {
  return journal.reversedByJournalId ? <Pill tone="negative">Reversed</Pill> : null;
}

/** A plain object type, which `useUrlFilters` requires (an interface has no index signature). */
const URL_FILTER_DEFAULTS = { from: '', to: '', q: '' };

/** Search is applied after typing pauses, so each keystroke is not a request. */
const SEARCH_DEBOUNCE_MS = 300;

export function JournalsList(): ReactElement {
  const navigate = useNavigate();
  const [filterValues, setFilters, clearUrlFilters] = useUrlFilters(URL_FILTER_DEFAULTS);
  const { from, to, q } = filterValues;
  const [search, setSearch] = useState(q);
  useEffect(() => {
    const timer = setTimeout(() => setFilters({ q: search.trim() }), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [search, setFilters]);

  const filters: JournalsFilters = { from, to, q };
  const activeCount = [from, to, q].filter((value) => value !== '').length;
  const filtered = activeCount > 0;

  const list = useJournalsList(filters);
  const isCompact = useIsCompact();

  function clearFilters(): void {
    setSearch('');
    clearUrlFilters();
  }

  const controls = (
    <FilterPanel activeCount={activeCount}>
      <Field className="w-full md:w-64">
        <FieldLabel>Search memo or reference</FieldLabel>
        <TextInput type="search" value={search} onChange={(e) => setSearch(e.target.value)} />
      </Field>
      <Field className="w-full md:w-40">
        <FieldLabel>From</FieldLabel>
        <TextInput
          type="date"
          value={from}
          onChange={(e) => setFilters({ from: e.target.value })}
        />
      </Field>
      <Field className="w-full md:w-40">
        <FieldLabel>To</FieldLabel>
        <TextInput type="date" value={to} onChange={(e) => setFilters({ to: e.target.value })} />
      </Field>
    </FilterPanel>
  );

  if (list.error != null) {
    return <ErrorBanner error={list.error} onRetry={list.refetch} />;
  }

  let body: ReactElement;
  if (list.isPending) {
    body = <p className="text-text-subtle">Loading journals…</p>;
  } else if (list.items.length === 0) {
    body = filtered ? (
      <EmptyState title="No journals match" filtered={{ onClear: clearFilters }} />
    ) : (
      <EmptyState
        title="No journals have been posted yet."
        body="Journals are the entries behind every invoice, bill and bank match. You can also create a manual entry."
        action={
          <Button variant="primary" onClick={() => void navigate('/journal-entry')}>
            New journal entry
          </Button>
        }
      />
    );
  } else {
    body = (
      <>
        <JournalRows items={list.items} isCompact={isCompact} />
        {list.hasMore && (
          <div>
            <Button onClick={list.loadMore} loading={list.isFetchingMore}>
              Load more
            </Button>
          </div>
        )}
      </>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {controls}
      {body}
    </div>
  );
}

function JournalRows({
  items,
  isCompact,
}: {
  readonly items: readonly JournalSummary[];
  readonly isCompact: boolean;
}): ReactElement {
  return isCompact ? (
    <ul className="flex flex-col gap-3" aria-label="Posted journals">
      {items.map((journal) => (
        <JournalCard key={journal.journalId} journal={journal} />
      ))}
    </ul>
  ) : (
    <ResponsiveTable>
      <table className="w-full border-collapse text-sm">
        <caption className="sr-only">Posted journals</caption>
        <thead>
          <tr className="text-left text-xs text-text-subtle">
            <th scope="col" className="p-2 font-medium">
              Entry #
            </th>
            <th scope="col" className="p-2 font-medium">
              Date
            </th>
            <th scope="col" className="p-2 font-medium">
              Memo
            </th>
            <th scope="col" className="p-2 font-medium">
              Source
            </th>
            <th scope="col" className="p-2 font-medium">
              Status
            </th>
            <th scope="col" className="p-2 text-right font-medium">
              Amount
            </th>
            <th scope="col" className="p-2 font-medium">
              Posted
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((journal) => (
            <tr
              key={journal.journalId}
              className={`border-t border-border ${ROW_LINK_ROW_CLASSES}`}
            >
              <td className="p-2 tabular-nums">
                <RowLink to={documentRoute('journal', journal.journalId)}>
                  {journal.sequenceNumber}
                </RowLink>
              </td>
              <td className="p-2 tabular-nums text-text-muted">{formatDate(journal.date)}</td>
              <td className="min-w-0 max-w-form truncate p-2 text-text">{journal.memo ?? '—'}</td>
              <td className="p-2">
                <Pill tone={journal.reversesJournalId ? 'accent' : 'neutral'}>
                  {sourceLabel(journal.source)}
                </Pill>
              </td>
              <td className="p-2">
                <ReversedBadge journal={journal} />
              </td>
              <td className="p-2 text-right font-mono tabular-nums text-text">
                {formatMoney(journal.totalMinor)}
              </td>
              <td className="p-2 tabular-nums text-text-muted">
                {formatTimestamp(journal.postedAt)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </ResponsiveTable>
  );
}

function JournalCard({ journal }: { readonly journal: JournalSummary }): ReactElement {
  return (
    <li>
      <Link
        to={documentRoute('journal', journal.journalId)}
        className="flex w-full flex-col gap-3 rounded-lg border border-border bg-surface p-4 text-left hover:bg-surface-hover"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-lg font-semibold text-text">{journal.memo ?? 'Untitled'}</p>
            <p className="truncate text-sm tabular-nums text-text-subtle">
              #{journal.sequenceNumber}
            </p>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1">
            <Pill tone={journal.reversesJournalId ? 'accent' : 'neutral'}>
              {sourceLabel(journal.source)}
            </Pill>
            <ReversedBadge journal={journal} />
          </div>
        </div>

        <div className="flex items-end justify-between gap-3 border-t border-border pt-3">
          <div>
            <p className="text-sm font-medium text-text-muted">Date</p>
            <p className="mt-0.5 text-sm tabular-nums text-text">{formatDate(journal.date)}</p>
          </div>
          <div className="text-right">
            <p className="text-sm font-medium text-text-muted">Amount</p>
            <p className="mt-0.5 font-mono tabular-nums text-sm text-text">
              {formatMoney(journal.totalMinor)}
            </p>
          </div>
        </div>
      </Link>
    </li>
  );
}
