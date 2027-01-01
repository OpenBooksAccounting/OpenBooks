import type { ReactElement } from 'react';

import type { ChartColor } from './plot';
import { AxisText, FILL, PLOT, Plot } from './plot';
import { moneyScale } from './scale';

export interface ChartSeries {
  readonly key: string;
  readonly label: string;
  readonly color: ChartColor;
}

export interface ColumnChartPoint {
  /** Under the columns: short. */
  readonly axisLabel: string;
  /** In the tooltip: spelled out. */
  readonly title: string;
  /** Wire minor units, one per series in the same order. */
  readonly amounts: readonly string[];
  /** A derived figure the tooltip adds, e.g. net income. */
  readonly extra?: { readonly label: string; readonly amount: string };
}

export interface ColumnChartProps {
  readonly label: string;
  readonly series: readonly ChartSeries[];
  readonly points: readonly ColumnChartPoint[];
  readonly height?: number;
}

const MAX_COLUMN = 22;
/** Surface showing between neighbours, so they separate without an outline. */
const GAP = 2;
const ROUND = 4;

/** Rounded at the value end, square on the zero line, for a value on either side of it. */
function columnPath(x: number, width: number, zero: number, end: number): string {
  const r = Math.min(ROUND, Math.abs(zero - end), width / 2);
  const inward = end < zero ? r : -r;
  return (
    `M${x},${zero} V${end + inward} Q${x},${end} ${x + r},${end} ` +
    `H${x + width - r} Q${x + width},${end} ${x + width},${end + inward} V${zero} Z`
  );
}

/** Grouped columns over time, one group per point (DS-G). Draws nothing when all are zero. */
export function ColumnChart({
  label,
  series,
  points,
  height = 230,
}: ColumnChartProps): ReactElement | null {
  const scale = moneyScale(points.flatMap((point) => point.amounts.map(BigInt)));
  if (scale === null) return null;

  const slot = (width: number): number => (width - PLOT.left - PLOT.right) / points.length;
  const xOf = (index: number, width: number): number => PLOT.left + slot(width) * (index + 0.5);

  return (
    <Plot
      label={label}
      height={height}
      scale={scale}
      xOf={xOf}
      points={points.map((point) => ({
        title: point.title,
        readings: [
          ...series.map((entry, index) => ({
            label: entry.label,
            amount: point.amounts[index] ?? '0',
            color: entry.color,
          })),
          ...(point.extra === undefined ? [] : [point.extra]),
        ],
      }))}
    >
      {({ width, y }) => {
        const column = Math.min(MAX_COLUMN, (slot(width) * 0.7) / series.length);
        const group = column * series.length + GAP * (series.length - 1);
        return points.map((point, index) => (
          <g key={point.title}>
            {series.map((entry, position) => {
              const amount = BigInt(point.amounts[position] ?? '0');
              if (amount === 0n) return null;
              const x = xOf(index, width) - group / 2 + position * (column + GAP);
              return (
                <path
                  key={entry.key}
                  d={columnPath(x, column, y(0n), y(amount))}
                  className={FILL[entry.color]}
                />
              );
            })}
            <AxisText x={xOf(index, width)} y={height - 8} anchor="middle">
              {point.axisLabel}
            </AxisText>
          </g>
        ));
      }}
    </Plot>
  );
}
