import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { UseQueryResult } from '@tanstack/react-query';

import { api, unwrap } from '../../api';
import type { components, paths } from '../../api';
import type { CalendarDate } from '../../lib/dates';

export type VendorPayment = components['schemas']['VendorPayment'];
export type VendorPaymentPage = components['schemas']['VendorPaymentPage'];
export type VendorPaymentQuery = NonNullable<
  paths['/v1/vendor-payments']['get']['parameters']['query']
>;

/**
 * Both views' URL state in one object, so switching view can reset all of it in one write.
 * Two writes in a row would not compose: each starts from the URL as it was last rendered.
 * An empty `sort` means the view's own default order.
 */
export const PAYMENT_FILTER_DEFAULTS = {
  view: 'waiting',
  q: '',
  rail: '',
  due: '',
  dates: '',
  status: '',
  sort: '',
  order: '',
};

/** The calendar date `days` before `from`, in UTC arithmetic so a DST change cannot shift it. */
export function daysBefore(from: CalendarDate, days: number): CalendarDate {
  const [year = 0, month = 1, day = 1] = from.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day - days)).toISOString().slice(0, 10);
}

export function useVendorPayments(
  query: VendorPaymentQuery,
): UseQueryResult<VendorPaymentPage, Error> {
  return useQuery({
    // The prefix is what every write on the Bills page invalidates.
    queryKey: ['pay-bills', 'vendor-payments', query],
    queryFn: async (): Promise<VendorPaymentPage> =>
      unwrap(await api.GET('/v1/vendor-payments', { params: { query } })),
    placeholderData: keepPreviousData,
  });
}
