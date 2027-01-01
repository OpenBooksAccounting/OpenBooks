import { z } from 'zod';

import { calendarDateSchema, minorUnitsSchema } from '../wire';

import { reportBasisSchema } from './profit-and-loss';

/**
 * The profit and loss totals, month by month: what the Home page's income against
 * expenses chart reads in one call.
 *
 * Totals only. A month here is `profitAndLossSchema.totals` for that range, so the
 * sign convention is the one stated there; a reader who wants the accounts behind a
 * bar runs the P&L over the same `from` and `to`.
 */
export const MONTHLY_PROFIT_AND_LOSS_MONTHS_DEFAULT = 6;
export const MONTHLY_PROFIT_AND_LOSS_MONTHS_MAX = 12;

export const monthlyProfitAndLossQuerySchema = z.strictObject({
  // Required, as the balance sheet's is: a default of today would make the same
  // request return different months on either side of a month end.
  asOf: calendarDateSchema,
  months: z.int().min(1).max(MONTHLY_PROFIT_AND_LOSS_MONTHS_MAX).optional(),
});

export type MonthlyProfitAndLossQueryParams = z.infer<typeof monthlyProfitAndLossQuerySchema>;

export const monthlyProfitAndLossMonthSchema = z
  .strictObject({
    from: calendarDateSchema,
    to: calendarDateSchema,
    revenue: minorUnitsSchema,
    expenses: minorUnitsSchema,
    netIncome: minorUnitsSchema,
  })
  .meta({
    id: 'MonthlyProfitAndLossMonth',
    description:
      'One calendar month’s profit and loss totals, both bounds inclusive. `to` is the month’s ' +
      'last day, except in the final entry, where it is `asOf`.',
  });

export const monthlyProfitAndLossSchema = z
  .strictObject({
    asOf: calendarDateSchema,
    basis: reportBasisSchema,
    months: z.array(monthlyProfitAndLossMonthSchema),
  })
  .meta({
    id: 'MonthlyProfitAndLoss',
    description:
      'Revenue, expenses and net income per calendar month, oldest first, ending with the month ' +
      'containing `asOf`. Amounts are signed as the profit and loss `totals` are, and a month ' +
      'with no postings is present at zero.',
  });

export type MonthlyProfitAndLoss = z.infer<typeof monthlyProfitAndLossSchema>;
export type MonthlyProfitAndLossMonth = z.infer<typeof monthlyProfitAndLossMonthSchema>;
