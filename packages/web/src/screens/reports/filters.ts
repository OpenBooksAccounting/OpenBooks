import type { components } from '../../api';
import { todayLocal } from '../../lib/dates';

/**
 * The state behind the shared report controls, and the encoding that turns it into
 * querystring parameters (OB-052).
 *
 * One state object for all four viewers rather than one per report. A bookkeeper reads
 * a period, not a report: the P&L for March and the balance sheet at 31 March are the
 * same enquiry, and controls that reset between tabs would make the reader re-enter the
 * period to check one figure against another — which is exactly the cross-check D-20's
 * measurement note describes ("checking each line against the trial balance at both ends
 * of the year").
 *
 * The four endpoints take different subsets of it, so the parts each report cannot use
 * are reported to the reader rather than silently dropped. See `unusedFilterNotice`.
 */

export type ReportGroupKey = components['schemas']['ReportGroupKey'];

/**
 * One axis's restriction, in the form the checkbox panel holds it.
 *
 * `includeUnassigned` sits beside the value ids rather than being one of them because it
 * is not a value: it selects the lines carrying *nothing* on this axis, which no list of
 * ids can express (`shared-types/reports/balances.ts`). It is also the drill-through from
 * a grouped report's unassigned bucket, which is why it exists on the wire at all.
 */
export interface AxisFilterState {
  readonly dimensionId: string;
  readonly valueIds: readonly string[];
  readonly includeUnassigned: boolean;
}

export interface ReportFilterState {
  /** Inclusive lower bound. `''` is the ledger's beginning, which the reports report back. */
  readonly from: string;
  /** Inclusive upper bound, and the "as of" date of the two point-in-time reports. */
  readonly to: string;
  /** The dimension axis to slice by, or `null` for one undivided report. */
  readonly groupBy: string | null;
  readonly axes: readonly AxisFilterState[];
  /** The recognition basis for reports that offer the choice (K1, D-87). */
  readonly basis: 'accrual' | 'cash';
  /**
   * Zero rows are sent by the server on purpose, so an empty account is still one click
   * away; the screen hides them by default because most charts are mostly empty accounts.
   */
  readonly hideZeroRows: boolean;
}

/** The date presets the range controls offer. `custom` means `from`/`to` were typed. */
export type DatePreset =
  'this-month' | 'last-month' | 'this-quarter' | 'year-to-date' | 'last-year' | 'custom';

export const DATE_PRESETS: readonly { readonly id: DatePreset; readonly label: string }[] = [
  { id: 'this-month', label: 'This month' },
  { id: 'last-month', label: 'Last month' },
  { id: 'this-quarter', label: 'This quarter' },
  { id: 'year-to-date', label: 'Year to date' },
  { id: 'last-year', label: 'Last year' },
  { id: 'custom', label: 'Custom' },
];

export const DEFAULT_PRESET: DatePreset = 'this-month';

export function isDatePreset(value: string): value is DatePreset {
  return DATE_PRESETS.some((preset) => preset.id === value);
}

function pad(n: number, width = 2): string {
  return String(n).padStart(width, '0');
}

function ymd(year: number, month: number, day: number): string {
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
}

/** Last day of `month` (1-12), by UTC arithmetic so no zone can move it. */
function lastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * The calendar range a preset names, relative to `today`.
 *
 * Current-period presets stop at today rather than at period end: a report "for this month"
 * read on the 5th is month-to-date, and an as-of report (balance sheet) should show the
 * position now, not a future date. "Year to date" is the calendar year because the fiscal
 * year start is a per-org setting this screen has not read (D-17). Date parts are read from
 * the string, never via `new Date('YYYY-MM-DD')` (DS-D1).
 */
export function presetRange(
  preset: Exclude<DatePreset, 'custom'>,
  today: string,
): { readonly from: string; readonly to: string } {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  switch (preset) {
    case 'this-month':
      return { from: ymd(year, month, 1), to: today };
    case 'last-month': {
      const lastYear = month === 1 ? year - 1 : year;
      const lastMonth = month === 1 ? 12 : month - 1;
      return {
        from: ymd(lastYear, lastMonth, 1),
        to: ymd(lastYear, lastMonth, lastDayOfMonth(lastYear, lastMonth)),
      };
    }
    case 'this-quarter':
      return { from: ymd(year, Math.floor((month - 1) / 3) * 3 + 1, 1), to: today };
    case 'year-to-date':
      return { from: ymd(year, 1, 1), to: today };
    case 'last-year':
      return { from: ymd(year - 1, 1, 1), to: ymd(year - 1, 12, 31) };
  }
}

export function initialFilterState(today: string = todayLocal()): ReportFilterState {
  /**
   * Opens on this month, not the ledger's beginning: an unbounded P&L is a lifetime total
   * that reads like a month (B-14). The server still reports the bounds it applied, so what
   * the reader sees is what was run.
   */
  return {
    ...presetRange('this-month', today),
    groupBy: null,
    axes: [],
    basis: 'accrual',
    hideZeroRows: true,
  };
}

/**
 * The `basis` a basis-aware report sends. Always sent, so the badge on the response
 * reflects the toggle rather than the org default drifting out of step with it — the
 * server treats it as the per-report override K1 describes.
 */
export function basisQuery(state: ReportFilterState): { basis: 'accrual' | 'cash' } {
  return { basis: state.basis };
}

export function isAxisFilterActive(axis: AxisFilterState): boolean {
  return axis.valueIds.length > 0 || axis.includeUnassigned;
}

export function activeAxisFilters(state: ReportFilterState): readonly AxisFilterState[] {
  return state.axes.filter(isAxisFilterActive);
}

export function axisFilterFor(
  state: ReportFilterState,
  dimensionId: string,
): AxisFilterState | undefined {
  return state.axes.find((axis) => axis.dimensionId === dimensionId);
}

/**
 * Replaces one axis's restriction, keeping at most one entry per axis.
 *
 * The uniqueness is the point rather than tidiness: two filters naming the same axis is
 * refused by the server, because a line carries at most one value per axis and conjoining
 * two such filters matches nothing. Holding the state this way makes the refused request
 * unrepresentable instead of reporting it after the round trip.
 */
export function withAxisFilter(state: ReportFilterState, axis: AxisFilterState): ReportFilterState {
  const others = state.axes.filter((existing) => existing.dimensionId !== axis.dimensionId);
  return { ...state, axes: isAxisFilterActive(axis) ? [...others, axis] : others };
}

/** The bucket a drilled-through figure came from. `key` of `null` is the unassigned bucket. */
export interface DrillGroup {
  readonly dimensionId: string;
  readonly key: ReportGroupKey | null;
}

export interface DrillTarget {
  readonly accountId: string;
  /** Absent when the report was not sliced. */
  readonly group: DrillGroup | null;
}

/**
 * Narrows the filters to the one bucket a figure came from, so the ledger behind a sliced
 * line is the same lines that produced it.
 *
 * The unassigned bucket becomes `includeUnassigned`, which is the case that would
 * otherwise be undrillable: its lines are defined by carrying no value on the axis, and
 * `valueIds` cannot say that (D-18, and the note on `generalLedgerQuerySchema`).
 */
export function pinGroupFilter(state: ReportFilterState, group: DrillGroup): ReportFilterState {
  return withAxisFilter(state, {
    dimensionId: group.dimensionId,
    valueIds: group.key === null ? [] : [group.key.dimensionValueId],
    includeUnassigned: group.key === null,
  });
}

/** The wire form of one filter: `valueIds` and `includeUnassigned` are both optional. */
interface DimensionFilterWire {
  dimensionId: string;
  valueIds?: string[];
  includeUnassigned?: boolean;
}

/**
 * The `dimensions` parameter: a JSON array in one querystring value.
 *
 * The routes argue the encoding at length (`transport/routes/reports.ts`) — a structured
 * argument has to cross a `GET`, and JSON in one parameter is the option that keeps every
 * report cacheable and linkable and keeps the parser out of the transport layer. This
 * function is the client half of it, and it emits neither an empty `valueIds` nor an
 * `includeUnassigned: false`, because a filter naming neither is refused rather than
 * silently matching nothing.
 */
export function encodeDimensionFilters(state: ReportFilterState): string | undefined {
  const active = activeAxisFilters(state);
  if (active.length === 0) return undefined;

  return JSON.stringify(
    active.map((axis): DimensionFilterWire => {
      const filter: DimensionFilterWire = { dimensionId: axis.dimensionId };
      if (axis.valueIds.length > 0) filter.valueIds = [...axis.valueIds];
      if (axis.includeUnassigned) filter.includeUnassigned = true;
      return filter;
    }),
  );
}

/**
 * The optional slice parameters the three M2 reports share, spread into a query object.
 *
 * Spread rather than assigned because `exactOptionalPropertyTypes` makes an absent
 * property and one explicitly set to `undefined` different types, and the generated
 * parameter types do not admit the second.
 */
export function sliceQuery(state: ReportFilterState): {
  dimensions?: string;
  groupBy?: string;
} {
  const dimensions = encodeDimensionFilters(state);
  return {
    ...(dimensions === undefined ? {} : { dimensions }),
    ...(state.groupBy === null ? {} : { groupBy: state.groupBy }),
  };
}

export function rangeQuery(state: ReportFilterState): { from?: string; to?: string } {
  return {
    ...(state.from === '' ? {} : { from: state.from }),
    ...(state.to === '' ? {} : { to: state.to }),
  };
}
