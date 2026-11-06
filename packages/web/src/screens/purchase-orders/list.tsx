import type { ReactElement } from 'react';
import { Link } from 'react-router-dom';

import {
  EmptyState,
  Pill,
  ROW_LINK_ROW_CLASSES,
  ResponsiveTable,
  RowLink,
  formatMoney,
} from '../../components';
import { cx } from '../../lib/cx';
import { formatDate } from '../../lib/dates';
import { useIsCompact } from '../../lib/use-viewport';
import { statusPresentation } from './order-presentation';
import type { PurchaseOrderReferenceData, PurchaseOrderSummary } from './queries';
import { PLURAL } from './vocabulary';

/**
 * A page of purchase orders — the AP-side mirror of `estimates/list.tsx`, adapted to a
 * non-posting document: no settlement column (nothing is ever paid against a purchase order)
 * and no date that reddens (a purchase order does not lapse).
 *
 * A row does exactly one thing — open the order (DS-P2, `RowLink`) — and every action lives on
 * the page it routes to. There is no row-number column: a position in a sorted, filtered page
 * is not an identifier anyone uses.
 */
export interface PurchaseOrderListProps {
  readonly orders: readonly PurchaseOrderSummary[];
  readonly reference: PurchaseOrderReferenceData;
  readonly truncated: boolean;
  /** Present only while a filter is active, so the empty state offers "Clear filters" (DS-P5). */
  readonly onClearFilters?: (() => void) | undefined;
  /** The org has no vendors at all, so the useful next step is adding one (P-4). */
  readonly noVendors: boolean;
}

const LINK_BUTTON_CLASSES =
  'inline-flex h-9 items-center justify-center gap-2 rounded-md border border-control bg-surface px-3 text-base font-medium text-text transition-colors hover:bg-surface-hover';

export function PurchaseOrderList({
  orders,
  reference,
  truncated,
  onClearFilters,
  noVendors,
}: PurchaseOrderListProps): ReactElement {
  const isCompact = useIsCompact();

  if (orders.length === 0) {
    if (onClearFilters !== undefined) {
      return <EmptyState title="No purchase orders" filtered={{ onClear: onClearFilters }} />;
    }
    if (noVendors) {
      return (
        <EmptyState
          title="No purchase orders yet"
          body="A purchase order is addressed to a vendor. Add a vendor to get started."
          action={
            <Link to="/vendors" className={LINK_BUTTON_CLASSES}>
              Add a vendor
            </Link>
          }
        />
      );
    }
    return (
      <EmptyState
        title="No purchase orders yet"
        body="A new purchase order starts as a draft. Nothing is sent or converted until you say so."
      />
    );
  }

  function vendorName(order: PurchaseOrderSummary): string {
    return reference.vendorsById.get(order.contactId)?.displayName ?? 'Unknown vendor';
  }

  return (
    <div className="flex flex-col gap-2">
      {isCompact ? (
        <ul className="flex flex-col gap-3" aria-label={PLURAL}>
          {orders.map((order) => (
            <PurchaseOrderCard key={order.id} order={order} vendorName={vendorName(order)} />
          ))}
        </ul>
      ) : (
        <ResponsiveTable>
          <table className="w-full border-collapse text-sm">
            <caption className="sr-only">{PLURAL}</caption>
            <thead>
              <tr className="text-left text-sm text-text-muted">
                <th scope="col" className="p-2 font-medium">
                  Number
                </th>
                <th scope="col" className="p-2 font-medium">
                  Vendor
                </th>
                <th scope="col" className="p-2 font-medium">
                  Issued
                </th>
                <th scope="col" className="p-2 font-medium">
                  Expected
                </th>
                <th scope="col" className="p-2 font-medium">
                  Status
                </th>
                <th scope="col" className="p-2 text-right font-medium">
                  Total
                </th>
              </tr>
            </thead>
            <tbody>
              {orders.map((order) => {
                const status = statusPresentation(order);
                return (
                  <tr key={order.id} className={cx('border-t border-border', ROW_LINK_ROW_CLASSES)}>
                    <td className="p-2 tabular-nums">
                      <RowLink to={`/purchase-orders/${order.id}`}>
                        {order.documentNumber ?? 'Draft'}
                      </RowLink>
                    </td>
                    <td className="p-2 text-text">{vendorName(order)}</td>
                    <td className="p-2 tabular-nums text-text-muted">
                      {formatDate(order.issueDate)}
                    </td>
                    <td className="p-2 tabular-nums text-text-muted">
                      {formatDate(order.expectedDate)}
                    </td>
                    <td className="p-2">
                      <Pill tone={status.tone}>{status.label}</Pill>
                    </td>
                    <td className="p-2 text-right font-mono tabular-nums text-text">
                      {formatMoney(order.totals.gross)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </ResponsiveTable>
      )}

      {truncated && (
        <p className="text-sm text-text-subtle">
          Showing the first page. Narrow the filter — by vendor, by status, or by number — to reach
          the rest.
        </p>
      )}
    </div>
  );
}

/** One purchase order as a card for the compact tier; the vendor name is the stretched link. */
function PurchaseOrderCard({
  order,
  vendorName,
}: {
  readonly order: PurchaseOrderSummary;
  readonly vendorName: string;
}): ReactElement {
  const status = statusPresentation(order);
  const subline = order.documentNumber === null ? 'Draft' : `#${order.documentNumber}`;

  return (
    <li
      className={cx(
        'flex flex-col gap-3 rounded-lg border border-border bg-surface p-4',
        ROW_LINK_ROW_CLASSES,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-lg font-semibold">
            <RowLink to={`/purchase-orders/${order.id}`}>{vendorName}</RowLink>
          </p>
          <p className="truncate text-sm tabular-nums text-text-subtle">{subline}</p>
        </div>
        <Pill tone={status.tone}>{status.label}</Pill>
      </div>

      <div className="flex items-end justify-between gap-3 border-t border-border pt-3">
        <div>
          <p className="text-sm font-medium text-text-muted">Expected</p>
          <p className="mt-0.5 text-sm tabular-nums text-text">{formatDate(order.expectedDate)}</p>
        </div>
        <div className="text-right">
          <p className="text-sm font-medium text-text-muted">Total</p>
          <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-text">
            {formatMoney(order.totals.gross)}
          </p>
        </div>
      </div>
    </li>
  );
}
