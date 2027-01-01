import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { UseQueryResult } from '@tanstack/react-query';

import { api, unwrap } from '../../api';
import type { components, paths } from '../../api';

export type CustomerAccount = components['schemas']['CustomerAccount'];
export type CustomerAccountPage = components['schemas']['CustomerAccountPage'];
export type CustomersSummary = components['schemas']['CustomersSummary'];
export type CustomersQuery = NonNullable<paths['/v1/customers']['get']['parameters']['query']>;

/** The prefix `sales/invalidate.ts` refreshes after any receipt, invoice or credit. */
const ROOT = 'customers';

export function useCustomers(query: CustomersQuery): UseQueryResult<CustomerAccountPage, Error> {
  return useQuery({
    queryKey: [ROOT, 'list', query],
    queryFn: async () => unwrap(await api.GET('/v1/customers', { params: { query } })),
    placeholderData: keepPreviousData,
  });
}

export function useCustomersSummary(asOf: string): UseQueryResult<CustomersSummary, Error> {
  return useQuery({
    queryKey: [ROOT, 'summary', asOf],
    queryFn: async () =>
      unwrap(await api.GET('/v1/customers/summary', { params: { query: { asOf } } })),
  });
}

export function useCustomer(
  contactId: string,
  asOf: string,
): UseQueryResult<CustomerAccount, Error> {
  return useQuery({
    queryKey: [ROOT, 'one', contactId, asOf],
    queryFn: async () =>
      unwrap(
        await api.GET('/v1/customers/{contactId}', {
          params: { path: { contactId }, query: { asOf } },
        }),
      ),
  });
}

/**
 * The whole contact, for what an account row leaves out: the address, the notes and what the
 * edit form writes. Keyed under `contacts` so that form's own writes refresh it.
 */
export function useContact(
  contactId: string,
): UseQueryResult<components['schemas']['Contact'], Error> {
  return useQuery({
    queryKey: ['contacts', 'detail', contactId],
    queryFn: async () =>
      unwrap(await api.GET('/v1/contacts/{contactId}', { params: { path: { contactId } } })),
  });
}
