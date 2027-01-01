import type { CustomerPaymentPage, ListCustomerPaymentsQuery } from '@openbooks/shared-types';
import { listCustomerPaymentsQuerySchema } from '@openbooks/shared-types';

import { getContext } from '../../context';
import type { RequestContext } from '../../context';
import { bufferToUuid, resolvePageLimit, tryUuidToBuffer } from '../../db';
import { parseInput } from '../../errors';
import { requirePermission } from '../permissions';

import { selectAppliedInvoices, selectCustomerPaymentsPage } from './customer-payments.repository';
import { orgScope } from './payments.repository';

/**
 * Every payment received, for the Invoices page's Payments tab: the AR mirror of
 * `listVendorPayments`. Newest first by default.
 */
export async function listCustomerPayments(
  query: ListCustomerPaymentsQuery = {},
  ctx: RequestContext = getContext('listCustomerPayments()'),
): Promise<CustomerPaymentPage> {
  await requirePermission(ctx, 'payments_received.read');
  const request = parseInput(listCustomerPaymentsQuerySchema, query);
  const db = orgScope(ctx);

  const page = await selectCustomerPaymentsPage(
    db,
    {
      ...(request.q === undefined ? {} : { q: request.q }),
      ...(request.contactId === undefined ? {} : { contactId: tryUuidToBuffer(request.contactId) }),
      ...(request.state === undefined ? {} : { state: request.state }),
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
  const invoicesByPayment = await selectAppliedInvoices(
    db,
    page.rows.map((row) => row.id),
  );

  return {
    items: page.rows.map((row) => ({
      id: bufferToUuid(row.id),
      contactId: bufferToUuid(row.contact_id),
      customerName: row.customer_name,
      date: row.payment_date,
      reference: row.reference,
      amount: row.amount_minor.toString(),
      unapplied: row.unapplied.toString(),
      state: row.state,
      invoices: (invoicesByPayment.get(row.id.toString('hex')) ?? []).map((invoice) => ({
        invoiceId: bufferToUuid(invoice.invoice_id),
        documentNumber: invoice.sequence_number.toString(),
      })),
    })),
    nextCursor: page.nextCursor,
    total: page.total,
    totalAmount: page.totalAmount.toString(),
    hasVoided: page.voided > 0,
  };
}
