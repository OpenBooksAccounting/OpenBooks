import type { ReactElement, ReactNode } from 'react';
import { useState } from 'react';
import { Link } from 'react-router-dom';

import { Button, ResponsiveTable, formatMoney } from '../../components';
import { formatDate } from '../../lib/dates';
import { documentRoute } from '../../lib/routes';
import { useIsCompact } from '../../lib/use-viewport';
import { formatAddress } from './address';
import { ConvertOrderDialog } from './convert-dialog';
import { MobileDocumentView } from './mobile-document-view';
import { OrderHeader } from './order-header';
import type { Bill, PurchaseOrder, PurchaseOrderReferenceData } from './queries';
import { SendOrderDialog } from './send-dialog';

/**
 * A read-only purchase order: what it says, and what is left to do with it once it can no
 * longer be edited (D-M6). The AP mirror of `estimates/detail-view.tsx`, with the payment
 * history absent — a purchase order posts no journal and settles nothing (D-M3).
 *
 * ## Primary action by state (DS-A2)
 *
 * Approved → **Send** is the primary, **Convert to bill** beside it; converted → **View bill**.
 * Approving no longer opens Send on arrival: sending is its own step, and the header says what
 * can be done next.
 *
 * ## Cancelling an approved order
 *
 * There is no server capability to cancel or close an approved purchase order yet (OB-293), so
 * there is deliberately no button; the page says so rather than promising a correction the UI
 * cannot perform (P-13).
 *
 * ## Convert is the only irreversible step
 *
 * `ConvertOrderDialog` is a `ConfirmDialog`: convert-once is enforced by the server's
 * row-locked read (`purchase_order_already_converted`), and this view stops offering the
 * button once `status` says `converted` (D-M4).
 */
export interface PurchaseOrderDetailViewProps {
  readonly order: PurchaseOrder;
  readonly reference: PurchaseOrderReferenceData;
  readonly onConverted: (bill: Bill) => void;
  readonly onChanged: () => void;
}

export function PurchaseOrderDetailView({
  order,
  reference,
  onConverted,
  onChanged,
}: PurchaseOrderDetailViewProps): ReactElement {
  const [converting, setConverting] = useState(false);
  const [sending, setSending] = useState(false);

  const isCompact = useIsCompact();
  const vendor = reference.vendorsById.get(order.contactId);

  /**
   * Built once and handed to `OrderHeader`, which places it in the header on desktop and in the
   * fixed bottom bar on compact. `draft` offers nothing here because a draft is edited, not
   * viewed (`order-editor.tsx` owns that state).
   */
  const actions: ReactNode = (
    <>
      {order.status === 'approved' && (
        <>
          <Button variant="primary" onClick={() => setSending(true)}>
            Send
          </Button>
          <Button onClick={() => setConverting(true)}>Convert to bill</Button>
        </>
      )}

      {order.status === 'converted' && order.convertedBillId !== null && (
        <Link to={documentRoute('bill', order.convertedBillId)} className={PRIMARY_LINK_CLASSES}>
          View bill
        </Link>
      )}

      <Button
        onClick={() => {
          window.print();
        }}
      >
        Print
      </Button>
    </>
  );

  const convertDialog = (
    <ConvertOrderDialog
      order={converting ? order : null}
      reference={reference}
      onOpenChange={setConverting}
      onConverted={(bill) => {
        onChanged();
        onConverted(bill);
      }}
    />
  );

  const sendDialog = (
    <SendOrderDialog
      order={sending ? order : null}
      reference={reference}
      onOpenChange={setSending}
    />
  );

  const header = (
    <OrderHeader document={order} vendorName={vendor?.displayName} actions={actions} />
  );

  const approvedNote = order.status === 'approved' && (
    <p className="max-w-prose text-sm text-text-muted">
      This purchase order is numbered and can’t be edited. Send it to the vendor, or convert it to a
      bill when the goods arrive. Cancelling an approved purchase order isn’t available yet.
    </p>
  );

  if (isCompact) {
    return (
      <section
        className="flex flex-col gap-4"
        aria-label={`Purchase order ${order.documentNumber ?? ''}`}
      >
        {header}
        {approvedNote}
        <MobileDocumentView order={order} reference={reference} />

        {convertDialog}
        {sendDialog}
      </section>
    );
  }

  const addressLines = formatAddress(vendor);

  return (
    <section
      className="flex flex-col gap-4"
      aria-label={`Purchase order ${order.documentNumber ?? ''}`}
    >
      {header}
      {approvedNote}

      <div className="flex flex-wrap items-start justify-between gap-6 rounded-lg border border-border bg-surface p-4">
        <div>
          <p className="text-sm font-medium text-text-muted">Vendor</p>
          <p className="mt-0.5 text-base font-medium text-text">
            {vendor?.displayName ?? 'Unknown contact'}
          </p>
          {addressLines.map((line) => (
            <p key={line} className="text-sm text-text-subtle">
              {line}
            </p>
          ))}
        </div>

        <div className="flex gap-8">
          <div className="text-right">
            <p className="text-sm font-medium text-text-muted">Reference</p>
            <p className="mt-0.5 text-sm text-text">{order.reference ?? '—'}</p>
          </div>

          <div className="text-right">
            <p className="text-sm font-medium text-text-muted">Issue date</p>
            <p className="mt-0.5 text-sm tabular-nums text-text">{formatDate(order.issueDate)}</p>
          </div>

          <div className="text-right">
            <p className="text-sm font-medium text-text-muted">Expected date</p>
            <p className="mt-0.5 text-sm tabular-nums text-text">
              {formatDate(order.expectedDate)}
            </p>
          </div>
        </div>
      </div>

      <ResponsiveTable aria-label="Purchase order lines">
        <table className="w-full border-collapse text-sm">
          <caption className="sr-only">Purchase order lines</caption>
          <thead>
            <tr className="text-left text-sm text-text-muted">
              <th scope="col" className="p-1 font-medium">
                Description
              </th>
              <th scope="col" className="p-1 text-right font-medium">
                Quantity
              </th>
              <th scope="col" className="p-1 font-medium">
                Account
              </th>
              <th scope="col" className="p-1 text-right font-medium">
                Unit price
              </th>
              <th scope="col" className="p-1 text-right font-medium">
                Line total
              </th>
            </tr>
          </thead>
          <tbody>
            {order.lines.map((line) => (
              <tr key={line.lineId} className="border-t border-border">
                <td className="p-1 text-text">{line.description}</td>
                <td className="p-1 text-right tabular-nums text-text-muted">{line.quantity}</td>
                <td className="p-1 text-text-muted">
                  {reference.accountsById.get(line.accountId)?.name ?? '—'}
                </td>
                <td className="p-1 text-right font-mono tabular-nums text-text">
                  {formatMoney(line.unitAmount)}
                </td>
                <td className="p-1 text-right font-mono tabular-nums text-text">
                  {formatMoney(line.grossAmount)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ResponsiveTable>

      {order.memo !== null && (
        <div className="flex flex-col gap-1 rounded-lg border border-border bg-surface p-4">
          <p className="text-sm font-medium text-text-muted">Notes</p>
          <p className="max-w-prose whitespace-pre-wrap text-sm text-text">{order.memo}</p>
        </div>
      )}

      {convertDialog}
      {sendDialog}
    </section>
  );
}

const PRIMARY_LINK_CLASSES =
  'inline-flex h-9 items-center justify-center gap-2 rounded-md border border-transparent bg-accent px-3 text-base font-medium text-accent-on transition-colors hover:bg-accent-hover';
