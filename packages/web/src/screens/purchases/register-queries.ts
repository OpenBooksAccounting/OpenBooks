import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { UseQueryResult } from '@tanstack/react-query';

import { api, unwrap } from '../../api';
import type { components } from '../../api';

export type BillRegisterRow = components['schemas']['BillRegisterRow'];
export type BillRegisterPage = components['schemas']['BillRegisterPage'];
export type BillRegisterState = BillRegisterRow['state'];
export type BillRegisterSort = 'payee' | 'due' | 'state' | 'owed';

export interface RegisterRequest {
  readonly q: string;
  readonly contactId: string | null;
  readonly state: BillRegisterState | 'open' | null;
  readonly asOf: string;
  /** `null` is the page's own order: what can be paid now first. */
  readonly sort: BillRegisterSort | null;
  readonly order: 'asc' | 'desc';
  readonly limit: number;
  readonly cursor: string | undefined;
}

/**
 * One page of the bill register. The previous page stays up while the next one loads, so
 * sorting or paging a long list does not blank it.
 */
export function useBillRegister(request: RegisterRequest): UseQueryResult<BillRegisterPage, Error> {
  return useQuery({
    queryKey: ['purchases', 'register', request],
    queryFn: async () =>
      unwrap(
        await api.GET('/v1/bill-register', {
          params: {
            query: {
              asOf: request.asOf,
              limit: request.limit,
              ...(request.q === '' ? {} : { q: request.q }),
              ...(request.contactId === null ? {} : { contactId: request.contactId }),
              ...(request.state === null ? {} : { state: request.state }),
              ...(request.sort === null ? {} : { sort: request.sort, order: request.order }),
              ...(request.cursor === undefined ? {} : { cursor: request.cursor }),
            },
          },
        }),
      ),
    placeholderData: keepPreviousData,
  });
}
