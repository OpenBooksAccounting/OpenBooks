import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import type { UseMutationResult, UseQueryResult } from '@tanstack/react-query';

import { api, idempotencyHeader, unwrap } from '../../api';
import type { IdempotentVariables, components } from '../../api';
import { invalidateInvoicesPage } from '../sales/invalidate';
import type { CreditOffer } from './plan';

export type RecordReceiptsRequest = components['schemas']['RecordCustomerReceiptsRequestInput'];
export type CustomerReceipts = components['schemas']['CustomerReceipts'];

const PAGE_LIMIT = 100;

export interface CustomerOption {
  readonly id: string;
  readonly name: string;
}

export const customerOptionsKey = ['sales', 'customer-options'] as const;

/** Every customer, including those who owe nothing: money can arrive before an invoice does. */
export function useCustomerOptions(activeOnly: boolean): readonly CustomerOption[] {
  const query = useQuery({
    queryKey: [...customerOptionsKey, activeOnly],
    queryFn: async (): Promise<readonly CustomerOption[]> => {
      const options: CustomerOption[] = [];
      let cursor: string | undefined;
      for (;;) {
        const page = unwrap(
          await api.GET('/v1/contacts', {
            params: {
              query: {
                isCustomer: 'true',
                limit: PAGE_LIMIT,
                ...(activeOnly ? { isActive: 'true' } : {}),
                ...(cursor === undefined ? {} : { cursor }),
              },
            },
          }),
        );
        for (const contact of page.items) {
          options.push({ id: contact.id, name: contact.displayName });
        }
        if (page.nextCursor === null) break;
        cursor = page.nextCursor;
      }
      return options.sort((a, b) => a.name.localeCompare(b.name));
    },
  });

  return query.data ?? [];
}

export interface CreditOffers {
  readonly byContact: ReadonlyMap<string, readonly CreditOffer[]>;
  readonly isPending: boolean;
  readonly error: Error | null;
  readonly retry: () => void;
}

/**
 * What each customer has left on approved credit notes. Asked without a status, because a
 * part-used note is `part_paid` and is still credit.
 */
export function useCreditOffers(contactIds: readonly string[], enabled: boolean): CreditOffers {
  const results: UseQueryResult<readonly CreditOffer[], Error>[] = useQueries({
    queries: contactIds.map((contactId) => ({
      // Under `sales/list` so that any write to the Invoices page reads it again.
      queryKey: ['sales', 'list', 'credit-offers', contactId],
      enabled,
      queryFn: async (): Promise<readonly CreditOffer[]> => {
        const offers: CreditOffer[] = [];
        let cursor: string | undefined;
        for (;;) {
          const page = unwrap(
            await api.GET('/v1/credit-notes', {
              params: {
                query: {
                  contactId,
                  unappliedOnly: 'true',
                  limit: PAGE_LIMIT,
                  ...(cursor === undefined ? {} : { cursor }),
                },
              },
            }),
          );
          for (const note of page.items) {
            if (note.status === 'draft' || note.status === 'void') continue;
            offers.push({
              creditNoteId: note.id,
              issueDate: note.issueDate,
              outstanding: note.settlement.outstanding,
            });
          }
          if (page.nextCursor === null) return offers;
          cursor = page.nextCursor;
        }
      },
    })),
  });

  return {
    byContact: new Map(contactIds.map((id, index) => [id, results[index]?.data ?? []])),
    isPending: enabled && results.some((result) => result.isPending),
    error: results.find((result) => result.error !== null)?.error ?? null,
    retry: () => {
      for (const result of results) if (result.isError) void result.refetch();
    },
  };
}

export function useRecordReceipts(): UseMutationResult<
  CustomerReceipts,
  Error,
  IdempotentVariables<RecordReceiptsRequest>
> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ idempotencyKey, ...body }: IdempotentVariables<RecordReceiptsRequest>) =>
      unwrap(
        await api.POST('/v1/customer-receipts', {
          body,
          params: { header: idempotencyHeader(idempotencyKey) },
        }),
      ),
    onSuccess: () => {
      void invalidateInvoicesPage(queryClient);
    },
  });
}
