import type { ReactElement, ReactNode } from 'react';

import { useIsCompact } from '../lib/use-viewport';

export interface DocumentHeaderProps {
  readonly breadcrumb?: ReactNode;
  readonly title: ReactNode;
  readonly status?: ReactNode;
  readonly meta?: ReactNode;
  readonly balance?: {
    readonly label: string;
    readonly amount: ReactNode;
    readonly detail?: ReactNode;
  };
  readonly actions?: ReactNode;
}

/**
 * DS-P3 document header: title, ONE status, meta line, balance block, actions.
 *
 * On compact the actions move to a fixed bottom bar, matching the invoice/bill receipt views'
 * existing bar (`fixed inset-x-0 bottom-0 z-10 … border-t bg-surface`), plus a safe-area
 * bottom inset so the home indicator never covers a button. The bar is JS-gated (not
 * `md:hidden`) per Initiative R, so the actions render exactly once; a spacer reserves the
 * bar's height so the page's last content is not hidden beneath it.
 */
export function DocumentHeader({
  breadcrumb,
  title,
  status,
  meta,
  balance,
  actions,
}: DocumentHeaderProps): ReactElement {
  const compact = useIsCompact();
  return (
    <header className="flex flex-col gap-3">
      {breadcrumb != null && (
        <div className="text-xs text-text-subtle [&_a]:text-accent-text [&_a]:hover:underline">
          {breadcrumb}
        </div>
      )}
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-xl font-semibold text-text [text-wrap:balance]">{title}</h1>
            {status}
          </div>
          {meta != null && <p className="text-sm text-text-muted">{meta}</p>}
        </div>
        {balance != null && (
          <div className="flex flex-col md:items-end" data-testid="document-balance">
            <span className="text-sm text-text-muted">{balance.label}</span>
            <span className="font-mono text-2xl tabular-nums text-text">{balance.amount}</span>
            {balance.detail != null && (
              <span className="text-sm text-text-muted">{balance.detail}</span>
            )}
          </div>
        )}
        {actions != null && !compact && (
          <div className="no-print flex flex-wrap items-center gap-2">{actions}</div>
        )}
      </div>
      {actions != null && compact && (
        <>
          <div aria-hidden className="no-print h-16" />
          <div
            data-testid="document-actions-bar"
            className="no-print fixed inset-x-0 bottom-0 z-10 flex items-center justify-end gap-2 border-t border-border bg-surface p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
          >
            {actions}
          </div>
        </>
      )}
    </header>
  );
}
