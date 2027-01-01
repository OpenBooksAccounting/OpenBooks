import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { UseQueryResult } from '@tanstack/react-query';

import { api, unwrap } from '../../api';
import type { components, paths } from '../../api';

export type InvoiceRegisterRow = components['schemas']['InvoiceRegisterRow'];
export type InvoiceRegisterPage = components['schemas']['InvoiceRegisterPage'];
export type InvoiceRegisterState = InvoiceRegisterRow['state'];
export type InvoiceRegisterQuery = NonNullable<
  paths['/v1/invoice-register']['get']['parameters']['query']
>;
/** `priority`, the page's own order, is the absence of a sort. */
export type InvoiceRegisterSort = 'customer' | 'due' | 'state' | 'owed';

/** One page of the invoice register. The last page stays up while the next one loads. */
export function useInvoiceRegister(
  query: InvoiceRegisterQuery,
  enabled = true,
): UseQueryResult<InvoiceRegisterPage, Error> {
  return useQuery({
    queryKey: ['sales', 'register', query],
    queryFn: async () => unwrap(await api.GET('/v1/invoice-register', { params: { query } })),
    placeholderData: keepPreviousData,
    enabled,
  });
}
