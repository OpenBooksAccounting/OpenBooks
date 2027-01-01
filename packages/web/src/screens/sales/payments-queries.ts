import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { UseQueryResult } from '@tanstack/react-query';

import { api, unwrap } from '../../api';
import type { components, paths } from '../../api';

export type CustomerPayment = components['schemas']['CustomerPayment'];
export type CustomerPaymentPage = components['schemas']['CustomerPaymentPage'];
export type CustomerPaymentQuery = NonNullable<
  paths['/v1/customer-payments']['get']['parameters']['query']
>;

export function useCustomerPayments(
  query: CustomerPaymentQuery,
  enabled = true,
): UseQueryResult<CustomerPaymentPage, Error> {
  return useQuery({
    queryKey: ['sales', 'customer-payments', query],
    queryFn: async () => unwrap(await api.GET('/v1/customer-payments', { params: { query } })),
    placeholderData: keepPreviousData,
    enabled,
  });
}
