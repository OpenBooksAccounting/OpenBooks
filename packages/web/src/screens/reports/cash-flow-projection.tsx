import { useQuery } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { useState } from 'react';

import { api, unwrap } from '../../api';
import type { components } from '../../api';
import { CONTROL_CLASSES, ErrorBanner, ResponsiveTable, Select } from '../../components';
import type { SelectOption } from '../../components';
import { cx } from '../../lib/cx';
import { formatDate, formatDateRange, todayLocal } from '../../lib/dates';
import { AmountCell } from './cells';
import { ReportPending, ReportTitle } from './layout';

/**
 * The forward cash-flow projection (OB-158; ROADMAP D-88, K6).
 *
 * The odd one out among these viewers, and deliberately so: every other report in
 * this directory shares `ReportFilterState` and `ReportControls` (`reports.tsx`),
 * because a P&L, a balance sheet and a general ledger all answer "what happened,
 * or what stands, over this range" and take the same range/slice arguments. This
 * report answers a different question — "what will happen" — and its controls
 * are its own: `asOf` is where the forecast starts rather than a range bound,
 * there is no dimension slice (D-88 scopes K6 to AR/AP due dates only), and
 * `horizon`/`granularity` have no equivalent on any other endpoint here. Bolting
 * it onto the shared toolbar would mean either widening every other report's
 * capabilities for a control none of them use, or a `ReportCapabilities` variant
 * that hides everything and shows nothing — this file's own small toolbar is
 * plainer than either.
 */

type CashFlowProjection = components['schemas']['CashFlowProjection'];
type CashFlowProjectionBucket = components['schemas']['CashFlowProjectionBucket'];
type CashFlowGranularity = CashFlowProjection['granularity'];

const GRANULARITY_OPTIONS: readonly SelectOption[] = [
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
];

/**
 * The wire enum is a closed, two-member union; `Select`'s `onValueChange` hands
 * back the plain `string` any generic select must — this is the one place that
 * narrows it back, and it can only ever see one of the two values `Select` was
 * given.
 */
function isGranularity(value: string): value is CashFlowGranularity {
  return value === 'weekly' || value === 'monthly';
}

const HORIZON_MIN = 1;
const HORIZON_MAX = 52;
const HORIZON_DEFAULT = 12;

export function CashFlowProjectionView(): ReactElement {
  const [asOf, setAsOf] = useState(todayLocal());
  const [granularity, setGranularity] = useState<CashFlowGranularity>('monthly');
  const [horizon, setHorizon] = useState(HORIZON_DEFAULT);

  const query = { asOf, granularity, horizon };
  const report = useQuery({
    queryKey: ['reports', 'cash-flow-projection', query],
    queryFn: async (): Promise<CashFlowProjection> =>
      unwrap(await api.GET('/v1/reports/cash-flow-projection', { params: { query } })),
  });

  return (
    <div className="flex flex-col gap-4">
      <CashFlowProjectionControls
        asOf={asOf}
        onAsOfChange={setAsOf}
        granularity={granularity}
        onGranularityChange={setGranularity}
        horizon={horizon}
        onHorizonChange={setHorizon}
      />

      {report.isPending && <ReportPending />}
      {report.isError && (
        <ErrorBanner
          error={report.error}
          onRetry={() => {
            void report.refetch();
          }}
        />
      )}
      {report.isSuccess && <CashFlowProjectionReport report={report.data} />}
    </div>
  );
}

function CashFlowProjectionControls({
  asOf,
  onAsOfChange,
  granularity,
  onGranularityChange,
  horizon,
  onHorizonChange,
}: {
  readonly asOf: string;
  readonly onAsOfChange: (value: string) => void;
  readonly granularity: CashFlowGranularity;
  readonly onGranularityChange: (value: CashFlowGranularity) => void;
  readonly horizon: number;
  readonly onHorizonChange: (value: number) => void;
}): ReactElement {
  return (
    <div className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-surface p-3">
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium text-text">As of</span>
        <input
          type="date"
          value={asOf}
          onChange={(event) => {
            onAsOfChange(event.target.value);
          }}
          className={cx(CONTROL_CLASSES, 'w-auto tabular-nums')}
        />
      </label>

      {/* A `<div>` and an `aria-label`, not a `<label>`: `Select`'s trigger is a button,
          which `<label>` cannot be associated with (`controls.tsx`'s `groupBy` control). */}
      <div className="flex flex-col gap-1">
        <span className="text-sm font-medium text-text">Group by</span>
        <Select
          aria-label="Group by"
          value={granularity}
          options={GRANULARITY_OPTIONS}
          onValueChange={(value) => {
            if (isGranularity(value)) onGranularityChange(value);
          }}
          className="w-32"
        />
      </div>

      <HorizonControl
        granularity={granularity}
        horizon={horizon}
        onHorizonChange={onHorizonChange}
      />
    </div>
  );
}

/**
 * The text is held locally and committed only when it parses to an allowed number, so the
 * field can be cleared and retyped (B-17). A controlled number input that ignores invalid
 * values snaps back on every backspace; on blur an unfinished entry reverts to the last
 * valid one.
 */
function HorizonControl({
  granularity,
  horizon,
  onHorizonChange,
}: {
  readonly granularity: CashFlowGranularity;
  readonly horizon: number;
  readonly onHorizonChange: (value: number) => void;
}): ReactElement {
  const [text, setText] = useState(String(horizon));
  const unit = granularity === 'weekly' ? 'weeks' : 'months';

  return (
    <label className="flex flex-col gap-1">
      <span className="text-sm font-medium text-text">Look ahead</span>
      <input
        type="number"
        inputMode="numeric"
        min={HORIZON_MIN}
        max={HORIZON_MAX}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          const parsed = Number(event.target.value);
          if (
            event.target.value !== '' &&
            Number.isInteger(parsed) &&
            parsed >= HORIZON_MIN &&
            parsed <= HORIZON_MAX
          ) {
            onHorizonChange(parsed);
          }
        }}
        onBlur={() => {
          setText(String(horizon));
        }}
        className={cx(CONTROL_CLASSES, 'w-24 tabular-nums')}
      />
      <span className="text-sm text-text-muted">
        {String(HORIZON_MIN)}–{String(HORIZON_MAX)} {unit}
      </span>
    </label>
  );
}

export function CashFlowProjectionReport({
  report,
}: {
  readonly report: CashFlowProjection;
}): ReactElement {
  return (
    <div className="flex flex-col gap-3">
      <ReportTitle
        title="Cash-flow projection"
        subtitle={`Forecast from ${formatDate(report.asOf)}, by ${report.granularity === 'weekly' ? 'week' : 'month'}`}
      />

      <ResponsiveTable>
        <table aria-label="Cash-flow projection" className="w-full border-collapse text-base">
          <thead>
            <tr className="border-b border-border text-sm text-text-muted">
              <th scope="col" className="px-3 py-1 text-left font-medium">
                Period
              </th>
              <th scope="col" className="px-3 py-1 text-right font-medium">
                Expected in
              </th>
              <th scope="col" className="px-3 py-1 text-right font-medium">
                Expected out
              </th>
              <th scope="col" className="px-3 py-1 text-right font-medium">
                Net change
              </th>
              <th scope="col" className="px-3 py-1 text-right font-medium">
                Projected closing cash
              </th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-border bg-surface-sunken">
              <th scope="row" className="px-3 py-1 text-left font-semibold" colSpan={4}>
                Opening cash, as of {formatDate(report.asOf)}
              </th>
              <AmountCell value={report.openingCash} emphasis />
            </tr>
            {report.buckets.map((bucket) => (
              <BucketRow key={`${bucket.periodStart}-${bucket.periodEnd}`} bucket={bucket} />
            ))}
          </tbody>
        </table>
      </ResponsiveTable>

      {report.buckets.length === 0 && (
        <p className="text-text-muted">Nothing to forecast for this range.</p>
      )}

      {!report.includesRecurringCommitments && (
        <p className="max-w-prose text-sm text-text-muted">
          This forecast uses the due dates of open invoices and bills only. It does not include
          recurring journal entries or other scheduled payments.
        </p>
      )}
    </div>
  );
}

function BucketRow({ bucket }: { readonly bucket: CashFlowProjectionBucket }): ReactElement {
  return (
    <tr className="border-b border-border last:border-0">
      <th scope="row" className="px-3 py-1 text-left font-normal">
        {formatDateRange(bucket.periodStart, bucket.periodEnd)}
      </th>
      <AmountCell value={bucket.expectedInflows} />
      <AmountCell value={bucket.expectedOutflows} />
      <AmountCell value={bucket.netChange} />
      <AmountCell value={bucket.projectedClosingCash} emphasis />
    </tr>
  );
}
