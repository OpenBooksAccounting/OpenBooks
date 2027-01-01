import type { ReactElement } from 'react';

import { Button } from './button';
import { Select } from './select';

export const PAGE_SIZES = [25, 50, 100] as const;

export interface PagerProps {
  /** Zero-based. */
  readonly page: number;
  readonly pageSize: number;
  /** How many rows are on this page, which is fewer than `pageSize` on the last one. */
  readonly count: number;
  readonly total: number;
  readonly hasNext: boolean;
  /** While another page is on its way. */
  readonly busy?: boolean;
  readonly onPrevious: () => void;
  readonly onNext: () => void;
  readonly onPageSize: (size: number) => void;
}

/** Where you are in a long list, and the way to the rest of it. */
export function Pager({
  page,
  pageSize,
  count,
  total,
  hasNext,
  busy = false,
  onPrevious,
  onNext,
  onPageSize,
}: PagerProps): ReactElement | null {
  if (total === 0) return null;
  const first = page * pageSize + 1;

  return (
    <nav aria-label="Pages" className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm tabular-nums text-text-muted" role="status">
        {first}–{first + count - 1} of {total}
      </p>
      {total > PAGE_SIZES[0] && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-text-muted" aria-hidden>
            Rows
          </span>
          <div className="w-20">
            <Select
              aria-label="Rows per page"
              value={String(pageSize)}
              options={PAGE_SIZES.map((size) => ({ value: String(size), label: String(size) }))}
              onValueChange={(value) => {
                onPageSize(Number(value));
              }}
            />
          </div>
          <Button disabled={page === 0 || busy} onClick={onPrevious}>
            Previous
          </Button>
          <Button disabled={!hasNext || busy} onClick={onNext}>
            Next
          </Button>
        </div>
      )}
    </nav>
  );
}
