import { useInfiniteQuery, useQuery } from '@tanstack/react-query';

import { api, unwrap } from '../../api';
import type { components } from '../../api';

/**
 * Everything the journals list-and-detail screen reads, and the keys it reads it under
 * (OB-236).
 *
 * Local and namespaced under `journals` rather than folded into `journal-entry`'s
 * `journalEntryKeys`, for `sales/queries.ts`'s reason: a shared key module makes one
 * screen's invalidation another screen's problem, and the org switch already clears the
 * cache wholesale (`src/query/client.ts`), so nothing depends on two screens agreeing
 * about a key. Reference data (accounts, contacts, dimensions) is genuinely shared with
 * the journal-entry screen's own posted view, so that stays `journal-entry/queries.ts`'s
 * `useReferenceData` rather than a duplicate fetched under a different key.
 */
export type JournalSummary = components['schemas']['JournalSummary'];
export type JournalPage = components['schemas']['JournalPage'];
export type PostedJournal = components['schemas']['PostedJournal'];

export const journalsKeys = {
  list: ['journals', 'list'] as const,
  detail: (journalId: string) => ['journals', 'detail', journalId] as const,
};

/** `PAGE_SIZE_MAX` on the server; over it is refused rather than clamped. A smaller page
 * than the max because the list now pages on demand ("Load more") instead of in one go. */
const PAGE_LIMIT = 50;

export interface JournalsFilters {
  /** Entry-date range, inclusive; `''` means unbounded. */
  readonly from: string;
  readonly to: string;
  /** Memo/reference contains-text; `''` means no search. */
  readonly q: string;
}

export const NO_JOURNAL_FILTERS: JournalsFilters = { from: '', to: '', q: '' };

export interface JournalsListResult {
  readonly items: readonly JournalSummary[];
  readonly isPending: boolean;
  readonly error: unknown;
  readonly hasMore: boolean;
  readonly isFetchingMore: boolean;
  readonly loadMore: () => void;
  readonly refetch: () => void;
}

/**
 * Posted journals, newest first, paged by the server's own cursor (OB-259, B-1).
 *
 * The server's default is oldest first (the ledger, the general ledger and a running
 * balance all read that way, and MCP/change-feed callers rely on it), so this screen
 * asks for `order=desc` explicitly. The previous version fetched one page and ignored
 * `nextCursor`, which made recent journals unreachable once an org passed a page.
 */
export function useJournalsList(filters: JournalsFilters = NO_JOURNAL_FILTERS): JournalsListResult {
  const query = useInfiniteQuery({
    queryKey: [...journalsKeys.list, filters] as const,
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam }) =>
      unwrap(
        await api.GET('/v1/journals', {
          params: {
            query: {
              limit: PAGE_LIMIT,
              order: 'desc',
              ...(pageParam === null ? {} : { cursor: pageParam }),
              ...(filters.from === '' ? {} : { from: filters.from }),
              ...(filters.to === '' ? {} : { to: filters.to }),
              ...(filters.q === '' ? {} : { q: filters.q }),
            },
          },
        }),
      ),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

  return {
    items: query.data?.pages.flatMap((page) => page.items) ?? [],
    isPending: query.isPending,
    error: query.error,
    hasMore: query.hasNextPage,
    isFetchingMore: query.isFetchingNextPage,
    loadMore: () => {
      void query.fetchNextPage();
    },
    refetch: () => {
      void query.refetch();
    },
  };
}

export interface JournalResult {
  readonly journal: PostedJournal | null;
  readonly error: unknown;
  readonly refetch: () => void;
}

/**
 * One posted journal, by id — what the detail route deep-links to.
 *
 * `GET /v1/journals/{journalId}` is the other half of OB-236, built in parallel on the
 * server and not yet in `schema.d.ts`. This call is authored against the contract the
 * orchestrator pinned (`PostedJournal`, the same shape `journal-entry/posted-entry.tsx`
 * already renders) and does not typecheck until the client is regenerated at
 * integration — expected, not a defect in this file.
 */
export function useJournal(journalId: string | null): JournalResult {
  const query = useQuery({
    queryKey: journalsKeys.detail(journalId ?? ''),
    queryFn: async () =>
      unwrap(
        await api.GET('/v1/journals/{journalId}', {
          params: { path: { journalId: journalId ?? '' } },
        }),
      ),
    enabled: journalId !== null,
  });

  return {
    journal: query.data ?? null,
    error: query.error,
    refetch: () => {
      void query.refetch();
    },
  };
}
