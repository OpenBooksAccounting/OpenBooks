import type { ReactElement } from 'react';
import { useState } from 'react';

import { useCan } from '../../auth/use-can';
import { Button } from '../../components';
import { useUrlFilters } from '../../lib/use-url-filters';
import { RecordPaymentDialog } from '../money-in/record-payment-dialog';
import { usePendingPayments } from '../pay-bills/queries';
import { BillsPageHeader } from './page-header';
import { PaymentsMade } from './payments-made';
import { PAYMENT_FILTER_DEFAULTS } from './payments-queries';
import { WaitingPayments } from './waiting-payments';

type View = 'waiting' | 'made';

/**
 * The Payments tab of the Bills page: what is queued to be sent, and what has been.
 * Someone who may see only one of the two gets it without a switch to a refusal.
 */
export function PaymentsTab(): ReactElement {
  const can = useCan();
  const seesWaiting = can('pending_payments.read');
  const seesMade = can('payments_made.read');
  const [filters, setFilters] = useUrlFilters(PAYMENT_FILTER_DEFAULTS);
  const waiting = usePendingPayments('open', seesWaiting);
  const [recording, setRecording] = useState(false);

  const view: View = !seesWaiting
    ? 'made'
    : seesMade && filters.view === 'made'
      ? 'made'
      : 'waiting';

  const count = waiting.data === undefined ? '' : ` (${String(waiting.data.length)})`;
  const choices: readonly { readonly value: View; readonly label: string }[] = [
    { value: 'waiting', label: `Waiting to be issued${count}` },
    { value: 'made', label: 'Payments made' },
  ];

  return (
    <div className="flex flex-col gap-4">
      <BillsPageHeader
        tab="payments"
        {...(view === 'made' && can('payments_made.write')
          ? {
              actions: (
                <Button
                  onClick={() => {
                    setRecording(true);
                  }}
                >
                  Record a payment
                </Button>
              ),
            }
          : {})}
      />

      {seesWaiting && seesMade && (
        <div role="group" aria-label="Payment view" className="flex flex-wrap gap-1">
          {choices.map((choice) => (
            <Button
              key={choice.value}
              variant={view === choice.value ? 'secondary' : 'ghost'}
              aria-pressed={view === choice.value}
              className="min-h-[44px] md:min-h-0"
              onClick={() => {
                if (view === choice.value) return;
                setFilters({ ...PAYMENT_FILTER_DEFAULTS, view: choice.value });
              }}
            >
              {choice.label}
            </Button>
          ))}
        </div>
      )}

      {view === 'waiting' ? <WaitingPayments /> : <PaymentsMade />}

      {/* Money that went out with no bill behind it, like a deposit: nothing to queue. */}
      <RecordPaymentDialog
        open={recording}
        onOpenChange={setRecording}
        initial={{ direction: 'made' }}
        onRecorded={() => undefined}
      />
    </div>
  );
}
