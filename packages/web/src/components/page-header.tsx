import type { ReactElement, ReactNode } from 'react';

export interface PageHeaderProps {
  readonly title: ReactNode;
  readonly subtitle?: ReactNode;
  readonly actions?: ReactNode;
  readonly breadcrumb?: ReactNode;
  readonly aside?: ReactNode;
}

/**
 * The one page-level header (DS-L, DS-P1). Pure CSS responsive: actions sit right of the title
 * at >=md and drop below it on compact via flex-col -> md:flex-row, so no JS branch is needed
 * (Initiative R reserves `useIsCompact` for structurally different markup).
 *
 * `text-wrap: balance` keeps a long title from leaving a one-word last line (DS-T).
 */
export function PageHeader({
  title,
  subtitle,
  actions,
  breadcrumb,
  aside,
}: PageHeaderProps): ReactElement {
  return (
    <header className="flex flex-col gap-3">
      {breadcrumb != null && (
        <div className="text-xs text-text-subtle [&_a]:text-accent-text [&_a]:hover:underline">
          {breadcrumb}
        </div>
      )}
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-2xl font-semibold text-text [text-wrap:balance]">{title}</h1>
          {subtitle != null && <p className="max-w-prose text-base text-text-muted">{subtitle}</p>}
        </div>
        {actions != null && (
          <div className="no-print flex shrink-0 flex-wrap items-center gap-2 md:max-w-2/3 md:justify-end">
            {actions}
          </div>
        )}
      </div>
      {aside != null && <div>{aside}</div>}
    </header>
  );
}
