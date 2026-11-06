import type { ReactElement, ReactNode } from 'react';
import { Link } from 'react-router-dom';

import { DocumentHeader, Pill, formatMoney } from '../../components';
import { formatDate } from '../../lib/dates';
import { isExpired, statusPresentation } from './estimate-presentation';
import type { Estimate } from './queries';
import { PLURAL, SINGULAR } from './vocabulary';

/**
 * The header shared by the read-only detail view and the draft editor: a `DocumentHeader`
 * (DS-P3) with ONE status pill, the customer and dates as the meta line, the total in the
 * balance block, and whatever actions the caller built for the document's state (DS-A2).
 *
 * "Expired" is already the pill's label once an approved estimate lapses
 * (`statusPresentation`), so there is no second "Expired" flag beside it.
 *
 * `document` is null only before the first save, where the pill falls back to "Draft".
 */
export interface EstimateHeaderProps {
  readonly document: Estimate | null;
  readonly asOf: string;
  readonly customerName?: string | undefined;
  readonly actions: ReactNode;
}

export function EstimateHeader({
  document,
  asOf,
  customerName,
  actions,
}: EstimateHeaderProps): ReactElement {
  const title =
    document?.documentNumber != null
      ? `${SINGULAR} #${document.documentNumber}`
      : `New ${SINGULAR.toLowerCase()}`;
  const presentation = document
    ? statusPresentation(document, asOf)
    : { label: 'Draft', tone: 'muted' as const };
  const expired = document !== null && isExpired(document, asOf);

  const metaParts: string[] = [];
  if (customerName !== undefined) metaParts.push(customerName);
  if (document !== null) {
    metaParts.push(`Issued ${formatDate(document.issueDate)}`);
    if (document.expiryDate !== null) {
      metaParts.push(`${expired ? 'Expired' : 'Expires'} ${formatDate(document.expiryDate)}`);
    }
  }

  return (
    <DocumentHeader
      breadcrumb={
        <nav aria-label="Breadcrumb">
          <Link to="/estimates">{PLURAL}</Link>
          <span aria-hidden> › </span>
          <span aria-current="page">{title}</span>
        </nav>
      }
      title={title}
      status={<Pill tone={presentation.tone}>{presentation.label}</Pill>}
      meta={metaParts.length > 0 ? metaParts.join(' · ') : undefined}
      {...(document === null
        ? {}
        : { balance: { label: 'Total', amount: formatMoney(document.totals.gross) } })}
      actions={actions}
    />
  );
}
