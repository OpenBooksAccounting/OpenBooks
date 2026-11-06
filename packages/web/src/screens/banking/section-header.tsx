import type { ReactElement, ReactNode } from 'react';

/**
 * A banking tab's heading (DS-P1). The `/banking` shell owns the page's one `<h1>`
 * ("Banking"), so each tab introduces itself with a section heading and its own primary
 * action rather than a second page title.
 */
export function SectionHeader({
  title,
  description,
  actions,
}: {
  readonly title: string;
  readonly description?: ReactNode;
  readonly actions?: ReactNode;
}): ReactElement {
  return (
    <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
      <div className="flex min-w-0 flex-col gap-1">
        <h2 className="text-lg font-semibold text-text">{title}</h2>
        {description != null && (
          <p className="max-w-prose text-base text-text-muted">{description}</p>
        )}
      </div>
      {actions != null && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
