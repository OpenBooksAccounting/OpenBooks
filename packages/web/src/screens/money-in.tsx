import type { ReactElement } from 'react';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import { Button, PageHeader } from '../components';
import { AgingView } from './money-in/aging';
import { ViewSwitch } from './money-in/controls';
import { PaymentsView } from './money-in/payments';
import { RecordPaymentDialog } from './money-in/record-payment-dialog';

/**
 * Money in and money out (OB-070; ROADMAP D-13, D-21, D-34, D-37, D-39, D-40).
 *
 * Recording payments in both directions, applying them, un-applying them, voiding them —
 * and the aging report the same rows are aggregated into.
 *
 * ## D-37 is the decision this screen exists to make legible
 *
 * **A payment is an amount of money that moved. An allocation is a separate fact about
 * what it settles.** Nothing requires the two to be equal, and an unallocated remainder is
 * a credit balance on the contact, applicable later.
 *
 * Three consequences shape everything below, and each of them is a thing a user can see:
 *
 * 1. **Recording a payment never requires an invoice.** The apply section is open and
 *    pre-filled oldest-first (D-UX-11), but the user can untick everything; a deposit
 *    arriving before anyone has decided what it settles is a normal entry.
 * 2. **The remainder is presented as an asset the user can spend.** "Unapplied" is a column
 *    in the list and the first thing in the detail dialog, in the accent role rather than the
 *    warning one, worded as credit kept for the contact.
 * 3. **The asymmetry is stated rather than discovered.** Over-allocating a *document* is
 *    refused (C3) and over-*paying* is fine. When the server refuses, the refusal offers the
 *    repair: reduce to what the document owes and leave the difference as credit.
 *
 * ## What this screen never computes
 *
 * Outstanding, and status. Both are derived on the server from the documents and the
 * allocations, on read, and stored nowhere (D-34, D-38) — so the figure this screen shows
 * is the figure the API returned, and re-deriving one from the allocation rows a panel
 * happens to hold would be the second definition of outstanding that D-34 exists to
 * prevent. Amounts are cents-only strings throughout (D-13); the one place arithmetic
 * happens is `money-in/amounts.tsx`, in `bigint`, and it says why.
 *
 * ## Why aging lives here and not on the reports screen
 *
 * Every report on `/reports` is an aggregation over journal lines. Aging is an aggregation
 * over documents and allocations, which is what makes C8 — the buckets tie to the control
 * account — worth asserting at all. It is also the report the person applying a payment is
 * reading while they do it: the credit this screen creates is a row on that report the
 * moment it exists, and the two being one screen is what makes that visible.
 */

type View = 'payments' | 'aging';

const VIEWS: readonly { readonly id: View; readonly label: string }[] = [
  { id: 'payments', label: 'Payments' },
  { id: 'aging', label: 'Aging' },
];

/**
 * The title follows the Direction filter (kept in the URL), so the page is called "Payments
 * received" when it shows only those and plain "Payments" when it shows both directions.
 */
function titleFor(view: View, direction: string): string {
  if (view === 'aging') return 'Aging';
  if (direction === 'any') return 'Payments';
  return direction === 'made' ? 'Payments made' : 'Payments received';
}

export function MoneyInScreen(): ReactElement {
  const [recording, setRecording] = useState(false);
  const [params, setParams] = useSearchParams();
  // In the URL so Home can link straight to aging, and a refresh stays on it.
  const view: View = params.get('view') === 'aging' ? 'aging' : 'payments';
  const setView = (next: View): void => {
    setParams(
      (previous) => {
        const query = new URLSearchParams(previous);
        if (next === 'aging') query.set('view', 'aging');
        else query.delete('view');
        return query;
      },
      { replace: true },
    );
  };
  const direction = params.get('direction') ?? 'received';

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={titleFor(view, direction)}
        subtitle={
          view === 'payments'
            ? 'Money that came in or went out, and what each payment was applied to.'
            : 'Who owes you, or whom you owe, grouped by how overdue it is.'
        }
        actions={
          view === 'payments' ? (
            <Button
              variant="primary"
              onClick={() => {
                setRecording(true);
              }}
            >
              Record payment
            </Button>
          ) : undefined
        }
      />

      <ViewSwitch label="View" value={view} options={VIEWS} onChange={setView} />

      {/* Unmounted rather than hidden: the two hold their own state and share only the cache,
          so a payment recorded on the first tab is already on the second's report. */}
      {view === 'payments' ? (
        <PaymentsView
          onRecord={() => {
            setRecording(true);
          }}
        />
      ) : (
        <AgingView />
      )}

      <RecordPaymentDialog
        open={recording}
        onOpenChange={setRecording}
        initial={{ direction: direction === 'made' ? 'made' : 'received' }}
        onRecorded={(paymentId) => {
          // Opened rather than merely listed: the dialog states the credit the receipt just
          // created, which is the fact the person who recorded it needs.
          setParams(
            (previous) => {
              const next = new URLSearchParams(previous);
              next.set('payment', paymentId);
              return next;
            },
            { replace: true },
          );
        }}
      />
    </div>
  );
}
