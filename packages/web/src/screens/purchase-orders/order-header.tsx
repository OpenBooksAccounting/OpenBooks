import type { ReactElement, ReactNode } from 'react';
import { Link } from 'react-router-dom';

import { DocumentHeader, Pill, formatMoney } from '../../components';
import { formatDate } from '../../lib/dates';
import { statusPresentation } from './order-presentation';
import type { PurchaseOrder } from './queries';
import { PLURAL, SINGULAR } from './vocabulary';

/**
 * The breadcrumb + title + status + total + actions block shared by the editor and the
 * read-only detail view — a `DocumentHeader` (DS-P3) with the one status pill the order has.
 * On compact the header moves `actions` into its own fixed bottom bar, so neither screen
 * renders a second copy.
 *
 * `document` is null for an order that has not been saved yet (the `/purchase-orders/new`
 * route, P-3): there is nothing to read a status off, so it reads as a plain "Draft".
 *
 * There is no "Expired" state: a purchase order does not lapse (`expectedDate` is an
 * informational delivery date), so the pill is the stored `status` (D-UX-10 keeps the presale
 * vocabulary — never "Unpaid").
 */
export interface OrderHeaderProps {
  readonly document: PurchaseOrder | null;
  readonly vendorName?: string | undefined;
  readonly actions: ReactNode;
}

export function OrderHeader({ document, vendorName, actions }: OrderHeaderProps): ReactElement {
  const title =
    document?.documentNumber != null
      ? `${SINGULAR} #${document.documentNumber}`
      : `New ${SINGULAR.toLowerCase()}`;
  const presentation = document
    ? statusPresentation(document)
    : { label: 'Draft', tone: 'muted' as const };

  const metaParts = [
    vendorName,
    document?.expectedDate != null ? `Expected ${formatDate(document.expectedDate)}` : undefined,
  ].filter((part): part is string => part !== undefined && part !== '');

  return (
    <DocumentHeader
      breadcrumb={<Link to="/purchase-orders">{PLURAL}</Link>}
      title={title}
      status={<Pill tone={presentation.tone}>{presentation.label}</Pill>}
      {...(metaParts.length > 0 ? { meta: metaParts.join(' · ') } : {})}
      {...(document !== null
        ? { balance: { label: 'Total', amount: formatMoney(document.totals.gross) } }
        : {})}
      actions={actions}
    />
  );
}
