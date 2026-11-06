import type { ReactElement, ReactNode } from 'react';

import { Button } from './button';

export interface EmptyStateProps {
  readonly title: string;
  readonly body?: ReactNode;
  readonly action?: ReactNode;
  readonly filtered?: { readonly onClear: () => void };
}

/**
 * DS-P5. The `filtered` variant exists because "nothing here yet" and "your filters hide
 * everything" need different next steps; the latter's only useful action is clearing them,
 * so it replaces `title` and `action` rather than adding to them.
 */
export function EmptyState({ title, body, action, filtered }: EmptyStateProps): ReactElement {
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
      <h2 className="text-md font-semibold text-text">
        {filtered ? 'No matches for these filters' : title}
      </h2>
      {body != null && <div className="max-w-prose text-base text-text-muted">{body}</div>}
      {filtered ? (
        <div className="mt-2">
          <Button onClick={filtered.onClear}>Clear filters</Button>
        </div>
      ) : (
        action != null && <div className="mt-2">{action}</div>
      )}
    </div>
  );
}
