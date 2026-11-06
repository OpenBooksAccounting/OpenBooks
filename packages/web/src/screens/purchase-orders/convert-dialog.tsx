import type { ReactElement } from 'react';

import { ConfirmDialog, formatMoney, useToast } from '../../components';
import type { Bill, PurchaseOrderReferenceData, PurchaseOrderSummary } from './queries';
import { useConvertPurchaseOrderToBill, useIntentKey } from './queries';

/**
 * Converting an approved purchase order into a draft bill (D-M4) — the AP mirror of
 * `estimates/convert-dialog.tsx`, a `ConfirmDialog` (DS-F3) because it is a one-shot step.
 * Convert-once is enforced by the server's row-locked read (`purchase_order_already_converted`
 * on a second attempt); the detail view's status gate only avoids offering it twice.
 *
 * The bill carries every line across but is dated the day of conversion, not the purchase
 * order's own `issueDate` — a PO can sit approved for a while. `onConverted` hands the caller
 * the bill the server actually created.
 */
export interface ConvertOrderDialogProps {
  readonly order: PurchaseOrderSummary | null;
  readonly reference: PurchaseOrderReferenceData;
  readonly onOpenChange: (open: boolean) => void;
  readonly onConverted: (bill: Bill) => void;
}

export function ConvertOrderDialog({
  order,
  reference,
  onOpenChange,
  onConverted,
}: ConvertOrderDialogProps): ReactElement {
  const convert = useConvertPurchaseOrderToBill();
  const intentKey = useIntentKey();
  const toast = useToast();

  const vendorName =
    order === null
      ? ''
      : (reference.vendorsById.get(order.contactId)?.displayName ?? 'this vendor');

  return (
    <ConfirmDialog
      open={order !== null}
      onOpenChange={onOpenChange}
      title="Convert to a bill?"
      consequence={
        order === null
          ? ''
          : `Creates a draft bill for ${vendorName} (${formatMoney(order.totals.gross)}) with the same lines, dated today. Review and approve it under Bills. A purchase order can be converted once.`
      }
      confirmLabel="Convert"
      onConfirm={async () => {
        if (order === null) return;
        const bill = await convert.mutateAsync({
          purchaseOrderId: order.id,
          idempotencyKey: intentKey(`convert:${order.id}`),
        });
        toast.success('Draft bill created');
        onConverted(bill);
      }}
    />
  );
}
