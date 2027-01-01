import type { ListVendorPaymentsQuery, VendorPaymentPage } from '@openbooks/shared-types';
import { listVendorPaymentsQuerySchema } from '@openbooks/shared-types';

import { getContext } from '../../context';
import type { RequestContext } from '../../context';
import { bufferToUuid, resolvePageLimit } from '../../db';
import { parseInput } from '../../errors';
import { requirePermission } from '../permissions';

import { orgScope } from './queue.repository';
import { selectPaidBills, selectVendorPaymentsPage } from './vendor-payments.repository';

/**
 * Every payment made, for the Bills page's Payments tab — issued from the queue or
 * recorded by hand, because someone looking for a payment does not know which it was.
 *
 * `payments_made.read` and not `pending_payments.read`: these are posted payments, and
 * it is the code `listPayments` asks for on the same rows. Newest first by default.
 */
export async function listVendorPayments(
  query: ListVendorPaymentsQuery = {},
  ctx: RequestContext = getContext('listVendorPayments()'),
): Promise<VendorPaymentPage> {
  await requirePermission(ctx, 'payments_made.read');
  const request = parseInput(listVendorPaymentsQuerySchema, query);
  const db = orgScope(ctx);

  const page = await selectVendorPaymentsPage(
    db,
    {
      ...(request.q === undefined ? {} : { q: request.q }),
      ...(request.rail === undefined ? {} : { rail: request.rail }),
      ...(request.status === undefined ? {} : { status: request.status }),
      ...(request.from === undefined ? {} : { from: request.from }),
      ...(request.to === undefined ? {} : { to: request.to }),
    },
    {
      sort: request.sort ?? 'date',
      direction: request.order ?? 'desc',
      limit: resolvePageLimit(request.limit),
      cursor: request.cursor,
    },
  );
  const billsByPayment = await selectPaidBills(
    db,
    page.rows.map((row) => row.id),
  );

  return {
    items: page.rows.map((row) => ({
      id: bufferToUuid(row.id),
      contactId: bufferToUuid(row.contact_id),
      payeeName: row.payee_name,
      date: row.payment_date,
      amount: row.amount_minor.toString(),
      rail: row.rail,
      reference: row.reference,
      status: row.void_journal_id === null ? ('recorded' as const) : ('void' as const),
      bills: (billsByPayment.get(row.id.toString('hex')) ?? []).map((bill) => ({
        billId: bufferToUuid(bill.bill_id),
        reference: bill.reference,
        documentNumber: bill.sequence_number === null ? null : bill.sequence_number.toString(),
      })),
    })),
    nextCursor: page.nextCursor,
    total: page.total,
    totalAmount: page.totalAmount.toString(),
    hasVoided: page.voided > 0,
  };
}
