import type { ReactElement } from 'react';
import { useMemo } from 'react';

import { Button, EmptyState, ErrorBanner, Pill, formatMoney } from '../../components';
import { cx } from '../../lib/cx';
import { formatDate, formatDateRange } from '../../lib/dates';
import type { ReconciliationSessionSummary, SessionFilters } from './queries';
import { useSessionList } from './queries';

/**
 * The sessions for the chosen bank account, newest by end date (OB-087).
 *
 * Each row carries enough to answer "which reconciliation is this and did it balance"
 * without opening it: the window it covers, whether it is open or finalised, and its
 * difference — because a list that could not show whether each one balanced would be
 * unusable (the `ReconciliationSessionSummary` note in the schema). The balances are the
 * server's, computed on read (D-46); nothing here recomputes them.
 */

function isZeroDifference(summary: ReconciliationSessionSummary): boolean {
  return summary.balances.difference === '0' || summary.balances.difference === '-0';
}

export function SessionList({
  filters,
  selectedId,
  onSelect,
  onOpenReconciliation,
}: {
  readonly filters: SessionFilters;
  readonly selectedId: string | null;
  readonly onSelect: (sessionId: string) => void;
  readonly onOpenReconciliation: () => void;
}): ReactElement {
  const list = useSessionList(filters);
  const rows = useMemo(() => list.data?.pages.flatMap((page) => page.items) ?? [], [list.data]);

  if (filters.bankAccountId === null) {
    return (
      <EmptyState title="Choose a bank account" body="Pick one above to see its reconciliations." />
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {list.isPending && <p className="text-text-muted">Loading reconciliations…</p>}

      {list.isError && (
        <ErrorBanner
          error={list.error}
          onRetry={() => {
            void list.refetch();
          }}
        />
      )}

      {list.isSuccess && rows.length === 0 && (
        <EmptyState
          title="No reconciliations yet"
          body="Open one with your bank statement to check this account against your books."
          action={
            <Button variant="primary" onClick={onOpenReconciliation}>
              Open reconciliation
            </Button>
          }
        />
      )}

      {rows.length > 0 && (
        <ul className="flex flex-col gap-2">
          {rows.map((session) => (
            <SessionRow
              key={session.id}
              session={session}
              selected={session.id === selectedId}
              onOpen={() => {
                onSelect(session.id);
              }}
            />
          ))}
        </ul>
      )}

      {list.hasNextPage && (
        <div>
          <Button
            loading={list.isFetchingNextPage}
            onClick={() => {
              void list.fetchNextPage();
            }}
          >
            Load more
          </Button>
        </div>
      )}
    </div>
  );
}

function SessionRow({
  session,
  selected,
  onOpen,
}: {
  readonly session: ReconciliationSessionSummary;
  readonly selected: boolean;
  readonly onOpen: () => void;
}): ReactElement {
  const finalised = session.state === 'finalised';
  const balanced = isZeroDifference(session);

  return (
    <li>
      <button
        type="button"
        aria-label={`Open the reconciliation to ${formatDate(session.endDate)}`}
        aria-pressed={selected}
        onClick={onOpen}
        className={cx(
          'flex w-full flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-left transition-colors',
          selected
            ? 'border-border-strong bg-surface-selected'
            : 'border-border bg-surface hover:bg-surface-hover',
        )}
      >
        <div className="flex flex-col">
          <span className="font-medium text-text">To {formatDate(session.endDate)}</span>
          <span className="text-sm text-text-muted">
            {formatDateRange(session.startDate, session.endDate)}
            {session.unclearedLineCount > 0
              ? ` · ${String(session.unclearedLineCount)} uncleared`
              : ''}
          </span>
        </div>
        <div className="flex items-center gap-3">
          <span className={cx('text-sm', balanced ? 'text-success-text' : 'text-warning-text')}>
            {balanced ? (
              'Balanced'
            ) : (
              <>
                Off by{' '}
                <span className="font-mono tabular-nums">
                  {formatMoney(session.balances.difference)}
                </span>
              </>
            )}
          </span>
          <Pill tone={finalised ? 'positive' : 'muted'}>{finalised ? 'Finalized' : 'Open'}</Pill>
        </div>
      </button>
    </li>
  );
}
