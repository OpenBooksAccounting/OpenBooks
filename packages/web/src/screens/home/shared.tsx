import type { ReactElement, ReactNode } from 'react';
import { Link } from 'react-router-dom';

export const LOADING = 'Loading…';
export const LOAD_FAILED = 'Could not load this right now.';

export function plural(n: number, one: string, many: string): string {
  return `${String(n)} ${n === 1 ? one : many}`;
}

/** The link that ends a card. Full touch height on a phone, text height beside a pointer. */
export function CardLink({
  to,
  children,
}: {
  readonly to: string;
  readonly children: ReactNode;
}): ReactElement {
  return (
    <Link
      to={to}
      className="inline-flex min-h-11 items-center self-start text-base text-accent-text hover:underline md:min-h-6"
    >
      {children}
    </Link>
  );
}

/** The reports screen opens on accrual; a cash-basis figure has to link to the cash report. */
export function basisParam(basis: 'accrual' | 'cash' | undefined): string {
  return basis === 'cash' ? '&basis=cash' : '';
}
