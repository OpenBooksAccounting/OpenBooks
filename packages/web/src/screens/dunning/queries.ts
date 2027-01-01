import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { QueryClient, UseMutationResult, UseQueryResult } from '@tanstack/react-query';

import { api, idempotencyHeader, unwrap } from '../../api';
import type { IdempotentVariables, components } from '../../api';

/**
 * Everything the dunning screen reads and writes (OB-132; ROADMAP D-13; the OB-129/130
 * dunning engine this screen is the front end for).
 *
 * ## `DunningStage` is not a schema
 *
 * `openapi.json` has no named `DunningStage` component — a stage is an inline array
 * element on `DunningPolicy`, `CreateDunningPolicyRequest` and `UpdateDunningPolicyRequest`
 * alike, so `DunningStage` here is a type *alias* for that element rather than a mirror of
 * a contract that does not exist. If a named schema is added later, this alias starts
 * pointing at it and no call site changes.
 *
 * ## Why there is no `isActive` filter on the list query
 *
 * `GET /v1/dunning-policies` takes no `isActive` parameter, so this hook — unlike
 * `settings/dimensions.tsx`'s axis list, which filters client-side for the same reason —
 * has nothing to filter: the server always returns every policy, active and paused alike,
 * and the screen tells them apart with a `Pill`.
 */

export type DunningPolicy = components['schemas']['DunningPolicy'];
export type DunningStage = DunningPolicy['stages'][number];

export interface CreateDunningPolicyBody {
  readonly name: string;
  readonly stages: readonly DunningStage[];
}

/** Policies top out in the tens for any real org, so one page is every page (the same
 * bound `settings/dimensions.tsx` states for axes, which are smaller still but the same
 * shape of list). */
const PAGE_LIMIT = 200;

export const dunningKeys = {
  policies: ['dunning', 'policies'] as const,
};

export function useDunningPolicies(): UseQueryResult<
  { items: readonly DunningPolicy[]; nextCursor: string | null },
  Error
> {
  return useQuery({
    queryKey: dunningKeys.policies,
    queryFn: async () =>
      unwrap(await api.GET('/v1/dunning-policies', { params: { query: { limit: PAGE_LIMIT } } })),
  });
}

async function invalidatePolicies(queryClient: QueryClient): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: dunningKeys.policies });
}

export function useCreateDunningPolicy(): UseMutationResult<
  DunningPolicy,
  Error,
  IdempotentVariables<CreateDunningPolicyBody>
> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      idempotencyKey,
      name,
      stages,
    }: IdempotentVariables<CreateDunningPolicyBody>) =>
      unwrap(
        await api.POST('/v1/dunning-policies', {
          body: { name, stages: [...stages] },
          params: { header: idempotencyHeader(idempotencyKey) },
        }),
      ),
    onSuccess: async () => {
      await invalidatePolicies(queryClient);
    },
  });
}

export interface UpdatePolicyVariables {
  readonly policyId: string;
  readonly name?: string;
  readonly isActive?: boolean;
  readonly stages?: readonly DunningStage[];
}

/**
 * The full-form edit: name and the whole ladder, replaced together. Kept separate from
 * `useSetDunningPolicyActive` below even though both are a `PATCH` to the same route,
 * because they are different user intents with different idempotency keys — the same
 * reason `dimensions.tsx` keeps `rename` and `setArchived` as two mutations rather than one
 * generic patch.
 */
export function useUpdateDunningPolicy(): UseMutationResult<
  DunningPolicy,
  Error,
  IdempotentVariables<UpdatePolicyVariables>
> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      idempotencyKey,
      policyId,
      name,
      isActive,
      stages,
    }: IdempotentVariables<UpdatePolicyVariables>) =>
      unwrap(
        await api.PATCH('/v1/dunning-policies/{policyId}', {
          // An absent field is left alone by the server, and `stages` may not be empty.
          body: {
            ...(name === undefined ? {} : { name }),
            ...(isActive === undefined ? {} : { isActive }),
            ...(stages === undefined ? {} : { stages: [...stages] }),
          },
          params: { path: { policyId }, header: idempotencyHeader(idempotencyKey) },
        }),
      ),
    onSuccess: async () => {
      await invalidatePolicies(queryClient);
    },
  });
}
