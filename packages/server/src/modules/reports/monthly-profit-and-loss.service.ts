import type {
  MonthlyProfitAndLoss,
  MonthlyProfitAndLossMonth,
  MonthlyProfitAndLossQueryParams,
  ReportBasis,
} from '@openbooks/shared-types';
import {
  MONTHLY_PROFIT_AND_LOSS_MONTHS_DEFAULT,
  monthlyProfitAndLossQuerySchema,
} from '@openbooks/shared-types';

import { getContext } from '../../context';
import type { RequestContext } from '../../context';
import { parseInput } from '../../errors';
import { addMonths, monthEndDate, monthStartDate } from '../periods';
import type { CalendarMonth } from '../periods';
import { requirePermission } from '../permissions';

import { getProfitAndLoss } from './profit-and-loss.service';

/**
 * Profit and loss totals per calendar month, for the Home page's chart.
 *
 * `getProfitAndLoss` run once per month, and deliberately not one query grouped by
 * month: `profit-and-loss.service.ts` states why there is one aggregation over
 * `journal_lines`, and a second one would also have to restate the cash-basis
 * transform. A bar on the chart is therefore the figure the report shows for the
 * same dates by construction. The cost is bounded by the schema at twelve runs.
 *
 * `basis` is not passed, so each run resolves the org's default (D-87).
 */
export async function getMonthlyProfitAndLoss(
  query: MonthlyProfitAndLossQueryParams,
  ctx: RequestContext = getContext('getMonthlyProfitAndLoss()'),
): Promise<MonthlyProfitAndLoss> {
  await requirePermission(ctx, 'reports.read');
  const { asOf, months: count = MONTHLY_PROFIT_AND_LOSS_MONTHS_DEFAULT } = parseInput(
    monthlyProfitAndLossQuerySchema,
    query,
  );

  // Sliced out of the validated string rather than read off a `Date`, for the reason
  // `periods/calendar.ts` gives.
  const last: CalendarMonth = { year: Number(asOf.slice(0, 4)), month: Number(asOf.slice(5, 7)) };

  const months: MonthlyProfitAndLossMonth[] = [];
  let basis: ReportBasis = 'accrual';

  // Sequential, so that one chart does not take a dozen pool connections at once.
  for (let back = count - 1; back >= 0; back -= 1) {
    const month = addMonths(last, -back);
    const from = monthStartDate(month);
    const to = back === 0 ? asOf : monthEndDate(month);

    const report = await getProfitAndLoss({ from, to }, ctx);
    basis = report.basis;
    months.push({ from, to, ...report.totals });
  }

  return { asOf, basis, months };
}
