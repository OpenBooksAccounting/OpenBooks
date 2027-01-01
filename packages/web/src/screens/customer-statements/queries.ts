import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { UseMutationResult, UseQueryResult } from '@tanstack/react-query';

import { api, idempotencyHeader, unwrap } from '../../api';
import type { IdempotentVariables, components, paths } from '../../api';

/**
 * Everything this screen asks of `/v1/customer-statements` (OB-220 part 1).
 *
 * A statement is the aging report scoped to one customer, rendered to a PDF the customer
 * can be handed or emailed. Rendering it is a write — it stores an artifact and records a
 * row — so `create` carries an `Idempotency-Key` exactly as `statement-packages/queries.ts`'s
 * `useCreateStatementPackage` does, and a replayed request returns the same statement
 * rather than rendering a second one.
 */

export type CustomerStatement = components['schemas']['CustomerStatement'];
export type CustomerStatementList = components['schemas']['CustomerStatementList'];
export type CreateCustomerStatementRequest =
  components['schemas']['CreateCustomerStatementRequestInput'];

const CUSTOMER_STATEMENTS_QUERY_KEY = ['customer-statements', 'list'] as const;

export type CustomerStatementsQuery = NonNullable<
  paths['/v1/customer-statements']['get']['parameters']['query']
>;

/**
 * One page of statements, newest first. Each `downloadUrl` is a freshly signed URL minted on
 * this read, which is why a create refetches the list rather than merely revalidating it.
 */
export function useCustomerStatements(
  query: CustomerStatementsQuery = {},
): UseQueryResult<CustomerStatementList, Error> {
  return useQuery({
    queryKey: [...CUSTOMER_STATEMENTS_QUERY_KEY, query],
    queryFn: async () => unwrap(await api.GET('/v1/customer-statements', { params: { query } })),
    placeholderData: keepPreviousData,
  });
}

export function useCreateCustomerStatement(): UseMutationResult<
  CustomerStatement,
  Error,
  IdempotentVariables<CreateCustomerStatementRequest>
> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      idempotencyKey,
      ...body
    }: IdempotentVariables<CreateCustomerStatementRequest>) =>
      unwrap(
        await api.POST('/v1/customer-statements', {
          body,
          params: { header: idempotencyHeader(idempotencyKey) },
        }),
      ),
    // Not awaited: several are sent at once, and none should wait on the list reloading.
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: CUSTOMER_STATEMENTS_QUERY_KEY });
    },
  });
}
