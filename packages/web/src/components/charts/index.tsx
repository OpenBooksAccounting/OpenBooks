import type { ReactElement } from 'react';

import { cx } from '../../lib/cx';
import type { ChartSeries } from './column-chart';
import { SWATCH } from './plot';

/**
 * Money charts (DS-G): three forms, plain SVG, no charting dependency. A library would bring its
 * own colours, number formatting and text sizes, and each would have to be fought back to the
 * tokens, `formatMoney` and the type scale this app already has.
 */
export { BarList } from './bar-list';
export type { BarListProps, BarListRow } from './bar-list';
export { ColumnChart } from './column-chart';
export type { ChartSeries, ColumnChartPoint, ColumnChartProps } from './column-chart';
export { LineChart } from './line-chart';
export type { ChartPoint, LineChartProps } from './line-chart';
export type { ChartColor } from './plot';

export function ChartLegend({ series }: { readonly series: readonly ChartSeries[] }): ReactElement {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1">
      {series.map((entry) => (
        <li key={entry.key} className="flex items-center gap-1.5 text-sm text-text-muted">
          <span aria-hidden className={cx('size-2.5 rounded-sm', SWATCH[entry.color])} />
          {entry.label}
        </li>
      ))}
    </ul>
  );
}
