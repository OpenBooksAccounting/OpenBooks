import type { ReactElement } from 'react';

import { ConfirmDialog, formatMoney, useToast } from '../../components';
import type { Estimate, EstimateReferenceData, Invoice } from './queries';
import { useConvertEstimateToInvoice, useIntentKey } from './queries';

/**
 * Converting an approved estimate into a draft invoice (D-M4) — the one form of customer
 * acceptance this v1 models. Convert-once is enforced by the server's row-locked read
 * (`estimate_already_converted` on a second attempt); this dialog only avoids offering the
 * action again once the detail view sees `converted`.
 *
 * A `ConfirmDialog` (DS-F3): the failure stays inside it (DS-F4), and the success is a toast
 * (DS-F1) plus the caller's navigation to the invoice the server actually produced.
 */
export interface ConvertEstimateDialogProps {
  readonly estimate: Estimate;
  readonly reference: EstimateReferenceData;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onConverted: (invoice: Invoice) => void;
}

export function ConvertEstimateDialog({
  estimate,
  reference,
  open,
  onOpenChange,
  onConverted,
}: ConvertEstimateDialogProps): ReactElement {
  const convert = useConvertEstimateToInvoice();
  const intentKey = useIntentKey();
  const toast = useToast();

  const customerName =
    reference.contactsById.get(estimate.contactId)?.displayName ?? 'this customer';

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Convert to invoice?"
      consequence={`Every line of this ${formatMoney(estimate.totals.gross)} estimate for ${customerName} is copied to a new draft invoice dated today. An estimate can be converted once.`}
      confirmLabel="Convert to invoice"
      onConfirm={async () => {
        const invoice = await convert.mutateAsync({
          estimateId: estimate.id,
          idempotencyKey: intentKey(`convert:${estimate.id}`),
        });
        toast.success('Estimate converted to a draft invoice');
        onConverted(invoice);
      }}
    />
  );
}
