import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';

import { todayLocal } from '../../lib/dates';
import type { AxisFilterState, DatePreset, ReportFilterState } from './filters';
import { DEFAULT_PRESET, initialFilterState, isDatePreset, presetRange } from './filters';
import type { ReportView } from './views';
import { DEFAULT_VIEW, isReportView } from './views';

/**
 * Which report is open and how it is filtered, kept in the URL (B-14) so a refresh, a
 * bookmark or a pasted link lands on the same view, and Back returns to the previous report.
 *
 * Presets are stored by name, not by the dates they resolve to: a link to "This month"
 * should still mean this month next week. Only `custom` writes `from`/`to`. Params equal to
 * their default are omitted so the default view has exactly one spelling, the convention
 * `lib/use-url-filters.ts` sets for list screens. Not built on `useUrlFilters` itself
 * because the dimension axes are structured (JSON) and a report change should push history
 * while a filter tweak replaces it.
 */

export interface ReportParams {
  readonly view: ReportView;
  readonly filters: ReportFilterState;
  readonly preset: DatePreset;
  readonly ledgerAccountId: string | null;
  readonly setView: (view: ReportView) => void;
  readonly setFilters: (next: ReportFilterState) => void;
  readonly setPreset: (preset: DatePreset) => void;
  readonly setLedgerAccountId: (accountId: string | null) => void;
  /** One history entry that switches to the ledger for `accountId` with `filters` applied. */
  readonly drillToLedger: (accountId: string, filters: ReportFilterState) => void;
}

function parseAxes(raw: string | null): readonly AxisFilterState[] {
  if (raw === null || raw === '') return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const axes: AxisFilterState[] = [];
    for (const item of parsed as unknown[]) {
      if (typeof item !== 'object' || item === null) continue;
      const record = item as Record<string, unknown>;
      const dimensionId = record['dimensionId'];
      const valueIds = record['valueIds'];
      if (typeof dimensionId !== 'string' || !Array.isArray(valueIds)) continue;
      axes.push({
        dimensionId,
        valueIds: (valueIds as unknown[]).filter((id): id is string => typeof id === 'string'),
        includeUnassigned: record['includeUnassigned'] === true,
      });
    }
    return axes;
  } catch {
    return [];
  }
}

function writeFilters(
  next: URLSearchParams,
  filters: ReportFilterState,
  current: { readonly from: string; readonly to: string; readonly preset: DatePreset },
): void {
  if (filters.from !== current.from || filters.to !== current.to) {
    next.set('preset', 'custom');
    next.set('from', filters.from);
    next.set('to', filters.to);
  }
  if (filters.basis === 'cash') next.set('basis', 'cash');
  else next.delete('basis');
  if (filters.groupBy === null) next.delete('groupBy');
  else next.set('groupBy', filters.groupBy);
  const active = filters.axes.filter((axis) => axis.valueIds.length > 0 || axis.includeUnassigned);
  if (active.length === 0) next.delete('dims');
  else next.set('dims', JSON.stringify(active));
  if (filters.hideZeroRows) next.delete('showZero');
  else next.set('showZero', '1');
}

export function useReportParams(): ReportParams {
  const [params, setParams] = useSearchParams();
  const serialized = params.toString();

  const state = useMemo(() => {
    const search = new URLSearchParams(serialized);
    const reportParam = search.get('report');
    const view = reportParam !== null && isReportView(reportParam) ? reportParam : DEFAULT_VIEW;
    const presetParam = search.get('preset');
    const preset = presetParam !== null && isDatePreset(presetParam) ? presetParam : DEFAULT_PRESET;
    const today = todayLocal();
    const range =
      preset === 'custom'
        ? { from: search.get('from') ?? '', to: search.get('to') ?? '' }
        : presetRange(preset, today);
    const base = initialFilterState(today);
    const filters: ReportFilterState = {
      ...base,
      ...range,
      basis: search.get('basis') === 'cash' ? 'cash' : 'accrual',
      groupBy: search.get('groupBy'),
      axes: parseAxes(search.get('dims')),
      hideZeroRows: search.get('showZero') !== '1',
    };
    return { view, preset, filters, ledgerAccountId: search.get('account') };
  }, [serialized]);

  const range = useMemo(
    () => ({ from: state.filters.from, to: state.filters.to, preset: state.preset }),
    [state],
  );

  const setView = useCallback(
    (view: ReportView) => {
      setParams((prev) => {
        const next = new URLSearchParams(prev);
        if (view === DEFAULT_VIEW) next.delete('report');
        else next.set('report', view);
        return next;
      });
    },
    [setParams],
  );

  const setFilters = useCallback(
    (filters: ReportFilterState) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          writeFilters(next, filters, range);
          return next;
        },
        { replace: true },
      );
    },
    [setParams, range],
  );

  const setPreset = useCallback(
    (preset: DatePreset) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (preset === 'custom') {
            next.set('preset', 'custom');
            next.set('from', range.from);
            next.set('to', range.to);
          } else {
            if (preset === DEFAULT_PRESET) next.delete('preset');
            else next.set('preset', preset);
            next.delete('from');
            next.delete('to');
          }
          return next;
        },
        { replace: true },
      );
    },
    [setParams, range],
  );

  const setLedgerAccountId = useCallback(
    (accountId: string | null) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (accountId === null) next.delete('account');
          else next.set('account', accountId);
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  const drillToLedger = useCallback(
    (accountId: string, filters: ReportFilterState) => {
      setParams((prev) => {
        const next = new URLSearchParams(prev);
        writeFilters(next, filters, range);
        next.set('report', 'general-ledger');
        next.set('account', accountId);
        return next;
      });
    },
    [setParams, range],
  );

  return {
    view: state.view,
    filters: state.filters,
    preset: state.preset,
    ledgerAccountId: state.ledgerAccountId,
    setView,
    setFilters,
    setPreset,
    setLedgerAccountId,
    drillToLedger,
  };
}
