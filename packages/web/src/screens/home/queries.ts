import { useQuery } from '@tanstack/react-query';
import type { UseQueryResult } from '@tanstack/react-query';

import { api, unwrap } from '../../api';
import type { components } from '../../api';
import { todayLocal } from '../../lib/dates';

/**
 * One small query per thing Home shows (D-UX-15). Each hook takes `enabled` so a card the
 * caller cannot read never issues a request that would only answer 403 — the permission filter
 * here is advisory like the nav's (D-25); the service still refuses.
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

/** The current month and the five before it: enough to see a trend, few enough for a phone. */
const MONTHS_SHOWN = 6;

export function useMonthlyProfitAndLoss(
  enabled: boolean,
): UseQueryResult<Schemas['MonthlyProfitAndLoss']> {
  const asOf = todayLocal();
  return useQuery({
    queryKey: [...HOME, 'monthly-profit-and-loss', asOf],
    enabled,
    queryFn: async () =>
      unwrap(
        await api.GET('/v1/reports/profit-and-loss/monthly', {
          params: { query: { asOf, months: MONTHS_SHOWN } },
        }),
      ),
  });
}

/** Past eight weeks almost nothing open today is still due, so a longer line is only flat. */
const WEEKS_AHEAD = 8;

export function useCashProjection(enabled: boolean): UseQueryResult<Schemas['CashFlowProjection']> {
  const asOf = todayLocal();
  return useQuery({
    queryKey: [...HOME, 'cash-projection', asOf],
    enabled,
    queryFn: async () =>
      unwrap(
        await api.GET('/v1/reports/cash-flow-projection', {
          params: { query: { asOf, granularity: 'weekly', horizon: WEEKS_AHEAD } },
        }),
      ),
  });
}

export function useReceivablesByAge(enabled: boolean): UseQueryResult<Schemas['Aging']['totals']> {
  const asOf = todayLocal();
  return useQuery({
    queryKey: [...HOME, 'receivables-by-age', asOf],
    enabled,
    queryFn: async () =>
      unwrap(
        await api.GET('/v1/reports/aging', { params: { query: { asOf, ledger: 'receivable' } } }),
      ).totals,
  });
}

const COUNT_LIMIT = 50;

/** One page is enough to count with: past the limit the figure is "50+", not exact. */
export interface PageCount {
  readonly count: number;
  readonly more: boolean;
}

function countOf(page: {
  readonly items: readonly unknown[];
  readonly nextCursor: string | null;
}): PageCount {
  return { count: page.items.length, more: page.nextCursor !== null };
}

/**
 * Journal entries nobody has posted yet. One query, not one for drafts and one for agent
 * proposals: `GET /v1/agent-proposals` returns every draft in the organization, so showing both
 * would count each entry twice.
 */
export function useUnpostedEntries(enabled: boolean): UseQueryResult<PageCount> {
  return useQuery({
    queryKey: [...HOME, 'unposted-entries'],
    enabled,
    queryFn: async () =>
      countOf(
        unwrap(await api.GET('/v1/journal-drafts', { params: { query: { limit: COUNT_LIMIT } } })),
      ),
  });
}

/** Scanned bills that have been read and are waiting for a person to check them. */
export function useCapturesToReview(enabled: boolean): UseQueryResult<PageCount> {
  return useQuery({
    queryKey: [...HOME, 'captures-to-review'],
    enabled,
    queryFn: async () =>
      countOf(
        unwrap(
          await api.GET('/v1/bills/captures', {
            params: { query: { status: 'extracted', limit: COUNT_LIMIT } },
          }),
        ),
      ),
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
