import type { ReactElement, ReactNode } from 'react';
import { Link } from 'react-router-dom';

/** Put on the `<tr>`/row container: `relative` anchors the link's `::after` overlay. */
export const ROW_LINK_ROW_CLASSES =
  'relative cursor-pointer hover:bg-surface-hover focus-within:bg-surface-hover';

/**
 * DS-P2 stretched link. The anchor's `::after` covers the whole row (the row carries
 * `relative`, see `ROW_LINK_ROW_CLASSES`), so a click anywhere navigates and the row is
 * keyboard-reachable through this one real link — no `onClick` on a `<tr>`, no duplicate tab
 * stops.
 *
 * Any OTHER interactive element in the row (a checkbox, a menu button, a second link) must
 * be `relative z-10`, or the overlay sits above it and swallows its clicks.
 */
export function RowLink(props: {
  readonly to: string;
  readonly children: ReactNode;
  readonly 'aria-label'?: string;
}): ReactElement {
  const label = props['aria-label'];
  return (
    <Link
      to={props.to}
      {...(label !== undefined ? { 'aria-label': label } : {})}
      className="text-accent-text hover:underline after:absolute after:inset-0 after:content-['']"
    >
      {props.children}
    </Link>
  );
}
