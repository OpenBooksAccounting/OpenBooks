import type { InvoiceRegisterPage, ListInvoiceRegisterQuery } from '@openbooks/shared-types';
import { listInvoiceRegisterQuerySchema } from '@openbooks/shared-types';

import { getContext } from '../../context';
import type { RequestContext } from '../../context';
import { bufferToUuid, resolvePageLimit, tryUuidToBuffer } from '../../db';
import { parseInput } from '../../errors';
import { requirePermission } from '../permissions';

import { orgScope } from './ar-documents.repository';
import { selectInvoiceRegisterPage } from './register.repository';

/**
 * The invoice list as the Invoices page shows it: searched, sorted and paged here, for
 * the reason `bills/register.service.ts` gives. `asOf` is the caller's own today, because
 * "overdue" turns on it (DS-D1).
 */
export async function listInvoiceRegister(
  query: ListInvoiceRegisterQuery = {},
  ctx: RequestContext = getContext('listInvoiceRegister()'),
): Promise<InvoiceRegisterPage> {
  await requirePermission(ctx, 'invoices.read');
  const request = parseInput(listInvoiceRegisterQuerySchema, query);
  const sort = request.sort ?? 'priority';

  const page = await selectInvoiceRegisterPage(
    orgScope(ctx),
    {
      asOf: request.asOf ?? new Date().toISOString().slice(0, 10),
      ...(request.q === undefined ? {} : { q: request.q }),
      ...(request.contactId === undefined ? {} : { contactId: tryUuidToBuffer(request.contactId) }),
      ...(request.state === undefined ? {} : { state: request.state }),
    },
    {
      sort,
      direction: sort === 'priority' ? 'asc' : (request.order ?? 'asc'),
      limit: resolvePageLimit(request.limit),
      cursor: request.cursor,
    },
  );

  return {
    items: page.rows.map((row) => {
      const owes = row.state !== 'draft' && row.state !== 'void';
      const outstanding = owes ? row.gross - row.allocated : 0n;
      return {
        id: bufferToUuid(row.id),
        documentNumber: row.sequence_number === null ? null : row.sequence_number.toString(),
        reference: row.reference,
        contactId: bufferToUuid(row.contact_id),
        customerName: row.customer_name,
        customerEmail: row.customer_email,
        issueDate: row.issue_date,
        dueDate: row.due_date,
        state: row.state,
        gross: row.gross.toString(),
        outstanding: outstanding.toString(),
        lastRemindedAt: outstanding > 0n ? (row.last_reminded_at?.toISOString() ?? null) : null,
      };
    }),
    nextCursor: page.nextCursor,
    total: page.total,
  };
}
