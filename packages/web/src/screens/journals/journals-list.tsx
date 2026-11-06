import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';

import {
  Button,
  EmptyState,
  ErrorBanner,
  Field,
  FieldLabel,
  FilterPanel,
  Pill,
  ResponsiveTable,
  TextInput,
} from '../../components';
import { formatDate } from '../../lib/dates';
import { useIsCompact } from '../../lib/use-viewport';
import { formatMoney } from '../../money/format';
import { NO_JOURNAL_FILTERS, useJournalsList } from './queries';
import type { JournalSummary, JournalsFilters } from './queries';

/**
 * The posted-journals list (OB-236). `document-list.tsx`'s shape: a `<ResponsiveTable>`
 * desktop table that collapses to a stack of cards below `md` (D-123), with each row or
 * card opening the journal it names.
 *
 * Newest first, paged on demand with "Load more" (OB-259, B-1: the first version fetched
 * one page oldest-first and ignored `nextCursor`, so recent entries were unreachable).
 * Filters are an entry-date range and a memo/reference search — the ways a person looks
 * for a specific entry. There is still no summary card: the trial balance and the audit
 * report cover the aggregate view. Filter state is local rather than in the URL so the
 * list renders without a router (its isolated test), at the cost of not being linkable.
 *
 * `source` is read back verbatim rather than being a closed set the client re-labels
 * beyond "Manual"/"Reversal" — `journals.ts`'s route documents only that it is a string,
 * so an unrecognised value (a future source the server adds) is shown as-is rather than
 * hidden behind a label this file does not know.
 */
export interface JournalsListProps {
  readonly onOpen: (journalId: string) => void;
}

const KNOWN_SOURCE_LABELS: Readonly<Record<string, string>> = {
  manual: 'Manual',
  reversal: 'Reversal',
};

function sourceLabel(source: string): string {
  return KNOWN_SOURCE_LABELS[source] ?? source;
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

/** A local, browser-formatted rendering of the posted instant. Not a report figure —
 * `postedAt` is when the write happened, shown for orientation, not for arithmetic. */
function formatPostedAt(iso: string): string {
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? iso : parsed.toLocaleString();
}

/** Search is applied after typing pauses, so each keystroke is not a request. */
const SEARCH_DEBOUNCE_MS = 300;

export function JournalsList({ onOpen }: JournalsListProps): ReactElement {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setQ(search.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [search]);

  const filters: JournalsFilters = { from, to, q };
  const activeCount = [from, to, q].filter((value) => value !== '').length;
  const filtered = activeCount > 0;

  const list = useJournalsList(filters);
  const isCompact = useIsCompact();

  function clearFilters(): void {
    setFrom(NO_JOURNAL_FILTERS.from);
    setTo(NO_JOURNAL_FILTERS.to);
    setSearch(NO_JOURNAL_FILTERS.q);
    setQ(NO_JOURNAL_FILTERS.q);
  }

  const controls = (
    <FilterPanel activeCount={activeCount}>
      <Field className="w-full md:w-64">
        <FieldLabel>Search memo or reference</FieldLabel>
        <TextInput type="search" value={search} onChange={(e) => setSearch(e.target.value)} />
      </Field>
      <Field className="w-full md:w-40">
        <FieldLabel>From</FieldLabel>
        <TextInput type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
      </Field>
      <Field className="w-full md:w-40">
        <FieldLabel>To</FieldLabel>
        <TextInput type="date" value={to} onChange={(e) => setTo(e.target.value)} />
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
      <EmptyState title="No journals have been posted yet." />
    );
  } else {
    body = (
      <>
        <JournalRows items={list.items} isCompact={isCompact} onOpen={onOpen} />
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
  onOpen,
}: {
  readonly items: readonly JournalSummary[];
  readonly isCompact: boolean;
  readonly onOpen: (journalId: string) => void;
}): ReactElement {
  return isCompact ? (
    <ul className="flex flex-col gap-3" aria-label="Posted journals">
      {items.map((journal) => (
        <JournalCard key={journal.journalId} journal={journal} onOpen={onOpen} />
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
            <tr key={journal.journalId} className="border-t border-border hover:bg-surface-hover">
              <td className="p-2">
                <button
                  type="button"
                  onClick={() => onOpen(journal.journalId)}
                  className="rounded-sm text-text tabular-nums underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
                >
                  {journal.sequenceNumber}
                </button>
              </td>
              <td className="p-2 tabular-nums text-text-muted">{formatDate(journal.date)}</td>
              <td className="min-w-0 max-w-xs truncate p-2 text-text">{journal.memo ?? '—'}</td>
              <td className="p-2">
                <Pill tone={journal.reversesJournalId ? 'accent' : 'neutral'}>
                  {sourceLabel(journal.source)}
                </Pill>
              </td>
              <td className="p-2">
                <ReversedBadge journal={journal} />
              </td>
              <td className="p-2 text-right font-mono text-text">
                {formatMoney(journal.totalMinor)}
              </td>
              <td className="p-2 tabular-nums text-text-muted">
                {formatPostedAt(journal.postedAt)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </ResponsiveTable>
  );
}

function JournalCard({
  journal,
  onOpen,
}: {
  readonly journal: JournalSummary;
  readonly onOpen: (journalId: string) => void;
}): ReactElement {
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(journal.journalId)}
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
            <p className="text-xs font-medium uppercase tracking-wide text-text-subtle">Date</p>
            <p className="mt-0.5 text-sm tabular-nums text-text">{formatDate(journal.date)}</p>
          </div>
          <div className="text-right">
            <p className="text-xs font-medium uppercase tracking-wide text-text-subtle">Amount</p>
            <p className="mt-0.5 font-mono text-sm text-text">{formatMoney(journal.totalMinor)}</p>
          </div>
        </div>
      </button>
    </li>
  );
}
