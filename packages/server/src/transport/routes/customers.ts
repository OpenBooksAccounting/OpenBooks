import {
  agingBucketSchema,
  calendarDateSchema,
  customerAccountPageSchema,
  customerAccountSchema,
  customerShowSchema,
  customerSortSchema,
  customersSummarySchema,
  pageCursorSchema,
  sortOrderSchema,
} from '@openbooks/shared-types';
import type {
  CustomerAccount,
  CustomerAccountPage,
  CustomersSummary,
} from '@openbooks/shared-types';
import { z } from 'zod';

import { getContext } from '../../context';
import { customersSummary, getCustomer, listCustomers } from '../../modules/customers';
import type { App } from '../types';
import { ERROR_RESPONSES, pageLimitQuery, requireOrgScope } from './support';

/**
 * `/v1/customers` — contacts who buy, with what each one owes.
 *
 * Reads only, and every one needs `contacts.read` and `invoices.read`: a balance is a fact
 * about invoices. Creating and editing a customer is `/v1/contacts`, which needs neither.
 */
const TAG = 'customers';

const customerParamsSchema = z.strictObject({ contactId: z.uuid() });

const asOfQuery = calendarDateSchema.optional().meta({
  description: 'The caller’s today, which is what "overdue" is measured against.',
});

const listCustomersWireQuerySchema = z.strictObject({
  q: z.string().min(1).max(200).optional().meta({
    description: 'Matches the name, email or phone number.',
  }),
  show: customerShowSchema.optional().meta({
    description: 'Defaults to `active`. `owes` is anyone with an open invoice, active or not.',
  }),
  age: agingBucketSchema.optional().meta({
    description: 'Only customers with an open invoice in this bucket.',
  }),
  asOf: asOfQuery,
  sort: customerSortSchema.optional().meta({ description: 'Defaults to `overdue`.' }),
  order: sortOrderSchema.optional(),
  limit: pageLimitQuery('customers'),
  cursor: pageCursorSchema.optional(),
});

const asOfWireQuerySchema = z.strictObject({ asOf: asOfQuery });

export function registerCustomerRoutes(app: App): void {
  app.get(
    '/v1/customers',
    {
      onRequest: requireOrgScope,
      schema: {
        operationId: 'listCustomers',
        summary: 'Customers and what they owe, searched, sorted and paged',
        description:
          'The Customers page’s list. A client that must see every contact exactly once reads ' +
          '`GET /v1/contacts`.',
        tags: [TAG],
        querystring: listCustomersWireQuerySchema,
        response: { 200: customerAccountPageSchema, ...ERROR_RESPONSES },
      },
    },
    async (request): Promise<CustomerAccountPage> => listCustomers(request.query, getContext()),
  );

  app.get(
    '/v1/customers/summary',
    {
      onRequest: requireOrgScope,
      schema: {
        operationId: 'customersSummary',
        summary: 'What customers owe, by how late it is',
        description:
          'Open invoices by age, with how many customers are in each. Live figures that total to ' +
          'the invoice list; the aging report is the reproducible one, and nets off credit.',
        tags: [TAG],
        querystring: asOfWireQuerySchema,
        response: { 200: customersSummarySchema, ...ERROR_RESPONSES },
      },
    },
    async (request): Promise<CustomersSummary> => customersSummary(request.query, getContext()),
  );

  app.get(
    '/v1/customers/:contactId',
    {
      onRequest: requireOrgScope,
      schema: {
        operationId: 'getCustomer',
        summary: 'One customer and where they stand',
        description: 'The same figures as the list, for one contact.',
        tags: [TAG],
        params: customerParamsSchema,
        querystring: asOfWireQuerySchema,
        response: { 200: customerAccountSchema, ...ERROR_RESPONSES },
      },
    },
    async (request): Promise<CustomerAccount> =>
      getCustomer(request.params.contactId, request.query, getContext()),
  );
}
