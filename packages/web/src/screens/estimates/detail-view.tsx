import type { ReactElement, ReactNode } from 'react';
import { useState } from 'react';
import { Link } from 'react-router-dom';

import { ActionMenu, Button, ResponsiveTable, formatMoney } from '../../components';
import { daysBetween, formatDate, todayLocal } from '../../lib/dates';
import { documentRoute } from '../../lib/routes';
import { useIsCompact } from '../../lib/use-viewport';
import { ConvertEstimateDialog } from './convert-dialog';
import { EstimateHeader } from './estimate-header';
import { isExpired } from './estimate-presentation';
import { MobileLineList, MobileTotals } from './mobile-document-view';
import type { Estimate, EstimateReferenceData, Invoice } from './queries';
import { SendEstimateDialog } from './send-dialog';

/**
 * A read-only estimate: what it says, and the things left to do with it once it can no
 * longer be edited (D-M6). The AR mirror of `sales/document-view.tsx` without a payment
 * history — an estimate settles nothing. Correcting an approved estimate is letting it
 * lapse; there is no void (D-M3).
 *
 * ## One primary action by state (DS-A2)
 *
 * Approved → **Send** is primary and Convert is secondary: the server records no "sent"
 * state (D-UX-14 defers it), so the view cannot know a send already happened and must keep
 * both reachable. Converted → the link to the invoice. Print lives in the More menu.
 *
 * Convert is the only irreversible step and goes through `ConfirmDialog`; convert-once is
 * enforced by the server (`estimate_already_converted`).
 */
export interface EstimateDetailViewProps {
  readonly estimate: Estimate;
  readonly reference: EstimateReferenceData;
  readonly onConverted: (invoice: Invoice) => void;
  readonly onChanged: () => void;
}

const LINK_BUTTON_CLASSES =
  'inline-flex h-9 items-center justify-center gap-2 rounded-md border border-control bg-surface px-3 text-base font-medium text-text transition-colors hover:bg-surface-hover';

/** "Expires in N days" / "Expires today" / "Expired" for the expiry card. */
function expirySubline(estimate: Estimate, asOf: string): string | null {
  if (estimate.expiryDate === null) return null;
  if (isExpired(estimate, asOf)) return 'Expired';
  const days = daysBetween(asOf, estimate.expiryDate);
  if (days === 0) return 'Expires today';
  return `Expires in ${String(days)} day${days === 1 ? '' : 's'}`;
}

export function EstimateDetailView({
  estimate,
  reference,
  onConverted,
  onChanged,
}: EstimateDetailViewProps): ReactElement {
  const asOf = todayLocal();
  const isCompact = useIsCompact();

  const [converting, setConverting] = useState(false);
  const [sending, setSending] = useState(false);

  const contact = reference.contactsById.get(estimate.contactId);
  const expired = isExpired(estimate, asOf);

  const actions: ReactNode = (
    <>
      {estimate.status === 'approved' && (
        <>
          <Button variant="secondary" onClick={() => setConverting(true)}>
            Convert to invoice
          </Button>
          <Button variant="primary" onClick={() => setSending(true)}>
            Send
          </Button>
        </>
      )}

      {estimate.status === 'converted' && estimate.convertedInvoiceId !== null && (
        <Link
          to={documentRoute('invoice', estimate.convertedInvoiceId)}
          className={LINK_BUTTON_CLASSES}
        >
          View invoice
        </Link>
      )}

      <ActionMenu
        items={[
          {
            label: 'Print',
            onSelect: () => {
              window.print();
            },
          },
        ]}
      />
    </>
  );

  const addressLines = [
    contact?.addressLine1,
    contact?.addressLine2,
    contact?.city,
    contact?.region,
    contact?.postalCode,
    contact?.country,
  ].filter((line): line is string => line != null && line !== '');

  const subline = expirySubline(estimate, asOf);

  return (
    <section
      className="flex flex-col gap-4"
      aria-label={`Estimate ${estimate.documentNumber ?? ''}`}
    >
      <EstimateHeader
        document={estimate}
        asOf={asOf}
        customerName={contact?.displayName ?? 'Unknown contact'}
        actions={actions}
      />

      <div className="flex flex-wrap items-start justify-between gap-6 rounded-lg border border-border bg-surface p-4">
        <div>
          <p className="text-sm font-medium text-text-muted">Customer</p>
          <p className="mt-0.5 text-base font-medium text-text">
            {contact?.displayName ?? 'Unknown contact'}
          </p>
          {addressLines.map((line) => (
            <p key={line} className="text-sm text-text-muted">
              {line}
            </p>
          ))}
        </div>

        <div className="flex flex-wrap gap-8">
          <div className="text-right">
            <p className="text-sm font-medium text-text-muted">Reference</p>
            <p className="mt-0.5 text-sm tabular-nums text-text">{estimate.reference ?? '—'}</p>
          </div>

          <div className="text-right">
            <p className="text-sm font-medium text-text-muted">Issue date</p>
            <p className="mt-0.5 text-sm tabular-nums text-text">
              {formatDate(estimate.issueDate)}
            </p>
          </div>

          <div className="text-right">
            <p className="text-sm font-medium text-text-muted">Expiry date</p>
            <p className="mt-0.5 text-sm tabular-nums text-text">
              {formatDate(estimate.expiryDate)}
            </p>
            {subline !== null && (
              <p
                className={
                  expired ? 'text-sm font-medium text-danger-text' : 'text-sm text-text-muted'
                }
              >
                {subline}
              </p>
            )}
          </div>
        </div>
      </div>

      {isCompact ? (
        <>
          <MobileLineList estimate={estimate} reference={reference} />
          <MobileTotals estimate={estimate} />
        </>
      ) : (
        <ResponsiveTable aria-label="Estimate lines">
          <table className="w-full border-collapse text-sm">
            <caption className="sr-only">Estimate lines</caption>
            <thead>
              <tr className="text-left text-xs text-text-subtle">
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
              {estimate.lines.map((line) => (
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
      )}

      {estimate.memo !== null && estimate.memo !== '' && (
        <div className="flex flex-col gap-1 rounded-lg border border-border bg-surface p-4">
          <p className="text-sm font-medium text-text-muted">Notes and terms</p>
          <p className="max-w-prose whitespace-pre-wrap text-sm text-text">{estimate.memo}</p>
        </div>
      )}

      <ConvertEstimateDialog
        estimate={estimate}
        reference={reference}
        open={converting}
        onOpenChange={setConverting}
        onConverted={(invoice) => {
          onChanged();
          onConverted(invoice);
        }}
      />
      <SendEstimateDialog
        estimate={sending ? estimate : null}
        reference={reference}
        onOpenChange={setSending}
      />
    </section>
  );
}
