import type { ReactElement } from 'react';

import { ConfirmDialog, formatMoney, useToast } from '../../components';
import { useCancelPendingPayment, useIntentKey } from './queries';
import type { PendingPayment } from './queries';

/**
 * Cancelling an open payment (D-64, D-68). No ledger correction, because none was ever
 * posted — a queued payment is pencil, and this frees every bill it named back to the
 * Payments tab. A plain `ConfirmDialog` (DS-F3): `cancelPendingPayment` is refused only
 * once the payment is no longer `open`, and this is reached exclusively from a row that is,
 * so a refusal simply renders inside the dialog (DS-F4).
 */
export interface CancelDialogProps {
  readonly payment: PendingPayment | null;
  readonly onOpenChange: (open: boolean) => void;
}

export function CancelDialog({ payment, onOpenChange }: CancelDialogProps): ReactElement {
  const cancel = useCancelPendingPayment();
  const intentKey = useIntentKey();
  const toast = useToast();

  return (
    <ConfirmDialog
      open={payment !== null}
      onOpenChange={onOpenChange}
      tone="danger"
      title="Cancel this payment?"
      consequence={
        payment === null
          ? ''
          : `Cancel the ${formatMoney(payment.totalAmount)} payment to ${payment.vendorName}? The bills go back to your bills to pay. Nothing has been paid.`
      }
      confirmLabel="Cancel payment"
      onConfirm={async () => {
        if (payment === null) return;
        await cancel.mutateAsync({
          pendingPaymentId: payment.id,
          idempotencyKey: intentKey(`cancel:${payment.id}`),
        });
        toast.success('Payment cancelled');
      }}
    />
  );
}
