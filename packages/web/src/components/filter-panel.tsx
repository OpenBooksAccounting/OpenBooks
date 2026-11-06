import { useId, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';

import { useIsCompact } from '../lib/use-viewport';
import { Button } from './button';

export interface FilterPanelProps {
  readonly children: ReactNode;
  readonly activeCount?: number;
}

/**
 * DS-P2. Inline at >=md; behind a "Filters (n)" toggle on compact. JS-gated via
 * `useIsCompact` (Initiative R) so the controls mount once, never twice, and a test sees one
 * tree. The count lives in the button label so it is announced, not just shown.
 */
export function FilterPanel({ children, activeCount = 0 }: FilterPanelProps): ReactElement {
  const compact = useIsCompact();
  const [open, setOpen] = useState(false);
  const panelId = useId();

  if (!compact) {
    return (
      <div role="group" aria-label="Filters" className="flex flex-wrap items-end gap-3">
        {children}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <div>
        <Button aria-expanded={open} aria-controls={panelId} onClick={() => setOpen((o) => !o)}>
          {activeCount > 0 ? `Filters (${activeCount})` : 'Filters'}
        </Button>
      </div>
      {open && (
        <div id={panelId} role="group" aria-label="Filters" className="flex flex-col gap-3">
          {children}
        </div>
      )}
    </div>
  );
}
