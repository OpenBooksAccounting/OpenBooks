import type {
  CustomerAccount,
  CustomerAccountPage,
  CustomersSummary,
  CustomersSummaryQuery,
  ListCustomersQuery,
} from '@openbooks/shared-types';
import {
  AGING_BUCKETS,
  customersSummaryQuerySchema,
  listCustomersQuerySchema,
} from '@openbooks/shared-types';

import { getContext } from '../../context';
import type { RequestContext } from '../../context';
import { bufferToUuid, orgScope, resolvePageLimit, tenantDb } from '../../db';
import { assertFound, parseInput } from '../../errors';
import { CONTACT_RESOURCE, contactIdBytes } from '../contacts/contacts.repository';
import { requirePermission } from '../permissions';

import { selectCustomerPage, selectOpenInvoiceBuckets } from './customers.repository';
import type { CustomerRow } from './customers.repository';

/**
 * The customer list as the Customers page shows it. Reads only: contacts stay
 * `modules/contacts`'s. Both permissions, because a row is a contact and what its
 * invoices add up to.
 *
 * `asOf` defaults to the server's UTC date for `bills/register.service.ts`'s reason.
 */
export async function listCustomers(
  query: ListCustomersQuery = {},
  ctx: RequestContext = getContext('listCustomers()'),
): Promise<CustomerAccountPage> {
  await requirePermission(ctx, 'contacts.read');
  await requirePermission(ctx, 'invoices.read');
  const request = parseInput(listCustomersQuerySchema, query);
  const sort = request.sort ?? 'overdue';

  const page = await selectCustomerPage(
    tenantDb(orgScope(ctx.orgId)),
    {
      asOf: request.asOf ?? todayCalendarDate(),
      show: request.show ?? 'active',
      ...(request.q === undefined ? {} : { q: request.q }),
      ...(request.age === undefined ? {} : { age: request.age }),
    },
    {
      sort,
      direction: request.order ?? (sort === 'name' ? 'asc' : 'desc'),
      limit: resolvePageLimit(request.limit),
      cursor: request.cursor,
    },
  );

  return { items: page.rows.map(toAccount), nextCursor: page.nextCursor, total: page.total };
}

export async function customersSummary(
  query: CustomersSummaryQuery = {},
  ctx: RequestContext = getContext('customersSummary()'),
): Promise<CustomersSummary> {
  await requirePermission(ctx, 'contacts.read');
  await requirePermission(ctx, 'invoices.read');
  const asOf = parseInput(customersSummaryQuerySchema, query).asOf ?? todayCalendarDate();

  const open = await selectOpenInvoiceBuckets(tenantDb(orgScope(ctx.orgId)), asOf);

  return {
    asOf,
    buckets: AGING_BUCKETS.map((bucket) => {
      const rows = open.filter((row) => row.bucket === bucket);
      return {
        bucket,
        amount: rows.reduce((sum, row) => sum + row.outstanding, 0n).toString(),
        customers: new Set(rows.map((row) => row.contact_id.toString('hex'))).size,
      };
    }),
  };
}

export async function getCustomer(
  contactId: string,
  query: CustomersSummaryQuery = {},
  ctx: RequestContext = getContext('getCustomer()'),
): Promise<CustomerAccount> {
  await requirePermission(ctx, 'contacts.read');
  await requirePermission(ctx, 'invoices.read');
  const asOf = parseInput(customersSummaryQuerySchema, query).asOf ?? todayCalendarDate();
  const id = assertFound(contactIdBytes(contactId), CONTACT_RESOURCE);

  const page = await selectCustomerPage(
    tenantDb(orgScope(ctx.orgId)),
    { asOf, contactId: id },
    { sort: 'name', direction: 'asc', limit: 1, cursor: undefined },
  );

  return toAccount(assertFound(page.rows[0], CONTACT_RESOURCE));
}

function toAccount(row: CustomerRow): CustomerAccount {
  return {
    id: bufferToUuid(row.id),
    name: row.display_name,
    email: row.email,
    phone: row.phone,
    isActive: row.is_active === 1,
    owed: row.owed.toString(),
    overdue: row.overdue.toString(),
    creditAvailable: row.credit.toString(),
    lastPaymentDate: row.last_payment_date,
  };
}

function todayCalendarDate(): string {
  return new Date().toISOString().slice(0, 10);
}
