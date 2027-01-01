import type { BillRegisterPage, ListBillRegisterQuery } from '@openbooks/shared-types';
import { listBillRegisterQuerySchema } from '@openbooks/shared-types';

import { getContext } from '../../context';
import type { RequestContext } from '../../context';
import { bufferToUuid, resolvePageLimit, tryUuidToBuffer } from '../../db';
import { parseInput } from '../../errors';
import { requirePermission } from '../permissions';

import { orgScope } from './ap-documents.repository';
import { selectBillRegisterPage } from './register.repository';

/**
 * The bills list as the Bills page shows it: searched, sorted and paged here rather
 * than in the browser, which only ever held the first page.
 *
 * `asOf` is the caller's own today, because "overdue" turns on it and the server's UTC
 * date is already tomorrow for an evening user in the Americas (DS-D1). It defaults to
 * the server's for a caller that has no opinion.
 */
export async function listBillRegister(
  query: ListBillRegisterQuery = {},
  ctx: RequestContext = getContext('listBillRegister()'),
): Promise<BillRegisterPage> {
  await requirePermission(ctx, 'bills.read');
  const request = parseInput(listBillRegisterQuerySchema, query);
  const sort = request.sort ?? 'priority';

  const page = await selectBillRegisterPage(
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
      const available = outstanding - row.committed;
      return {
        id: bufferToUuid(row.id),
        documentNumber: row.sequence_number === null ? null : row.sequence_number.toString(),
        reference: row.reference,
        contactId: bufferToUuid(row.contact_id),
        payeeName: row.payee_name,
        isExpense: row.is_employee === 1,
        issueDate: row.issue_date,
        dueDate: row.due_date,
        state: row.state,
        gross: row.gross.toString(),
        outstanding: outstanding.toString(),
        committed: row.committed.toString(),
        availableToPay: (available > 0n ? available : 0n).toString(),
      };
    }),
    nextCursor: page.nextCursor,
    total: page.total,
  };
}
