import { useQuery } from '@tanstack/react-query';
import type { UseQueryResult } from '@tanstack/react-query';

import { api, unwrap } from '../../api';
import type { components } from '../../api';

/**
 * Home reads only endpoints that already exist, one small query per card (D-UX-9). Each hook
 * takes `enabled` so a card the caller cannot read never issues a request that would only
 * answer 403 — the permission filter here is advisory like the nav's (D-25); the service
 * still refuses.
 */
type Schemas = components['schemas'];

const HOME = ['home'] as const;

export function useInvoicesSummary(enabled: boolean): UseQueryResult<Schemas['InvoicesSummary']> {
  return useQuery({
    queryKey: [...HOME, 'invoices-summary'],
    enabled,
    queryFn: async () => unwrap(await api.GET('/v1/invoices/summary', { params: { query: {} } })),
  });
}

export function useBillsSummary(enabled: boolean): UseQueryResult<Schemas['BillsSummary']> {
  return useQuery({
    queryKey: [...HOME, 'bills-summary'],
    enabled,
    queryFn: async () => unwrap(await api.GET('/v1/bills/summary', { params: { query: {} } })),
  });
}

/** Payments built but not yet released: the queue a second person still has to issue. */
export function useOpenPendingPayments(enabled: boolean): UseQueryResult<number> {
  return useQuery({
    queryKey: [...HOME, 'pending-payments-open'],
    enabled,
    queryFn: async () =>
      unwrap(await api.GET('/v1/pending-payments', { params: { query: { status: 'open' } } }))
        .pendingPayments.length,
  });
}

export function useStatementLinesSummary(
  enabled: boolean,
): UseQueryResult<Schemas['BankStatementLinesSummary']> {
  return useQuery({
    queryKey: [...HOME, 'statement-lines-summary'],
    enabled,
    queryFn: async () => unwrap(await api.GET('/v1/statement-lines/summary')),
  });
}

const PROPOSAL_COUNT_LIMIT = 50;

/** One page is enough: past the limit the card says "50+", not an exact figure. */
export function useProposalsToReview(
  enabled: boolean,
): UseQueryResult<{ readonly count: number; readonly more: boolean }> {
  return useQuery({
    queryKey: [...HOME, 'proposals'],
    enabled,
    queryFn: async () => {
      const page = unwrap(
        await api.GET('/v1/agent-proposals', {
          params: { query: { limit: PROPOSAL_COUNT_LIMIT } },
        }),
      );
      return { count: page.items.length, more: page.nextCursor !== null };
    },
  });
}

/** First-run state: whether each thing exists, from the same list endpoints the screens use. */
export function useCompanyDetailsDone(enabled: boolean): UseQueryResult<boolean> {
  return useQuery({
    queryKey: [...HOME, 'branding'],
    enabled,
    queryFn: async () => {
      const branding = unwrap(await api.GET('/v1/branding'));
      return branding.addressLine1 !== null || branding.email !== null;
    },
  });
}

export function useChartPresent(enabled: boolean): UseQueryResult<boolean> {
  return useQuery({
    queryKey: [...HOME, 'chart'],
    enabled,
    queryFn: async () =>
      unwrap(await api.GET('/v1/accounts', { params: { query: { limit: 1 } } })).items.length > 0,
  });
}

export function useFiscalPeriodsPresent(enabled: boolean): UseQueryResult<boolean> {
  return useQuery({
    queryKey: [...HOME, 'periods'],
    enabled,
    queryFn: async () => unwrap(await api.GET('/v1/fiscal-periods')).periods.length > 0,
  });
}

export function useBankAccountPresent(enabled: boolean): UseQueryResult<boolean> {
  return useQuery({
    queryKey: [...HOME, 'bank-accounts'],
    enabled,
    queryFn: async () =>
      unwrap(
        await api.GET('/v1/bank-accounts', { params: { query: { isActive: 'true', limit: 1 } } }),
      ).items.length > 0,
  });
}
