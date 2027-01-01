import type { ReactElement } from 'react';

import { formatMoneyCompact } from '../../money/format';
import { AxisText, PLOT, Plot } from './plot';
import { moneyScale } from './scale';

export interface ChartPoint {
  readonly axisLabel: string;
  readonly title: string;
  /** Wire minor units. */
  readonly amount: string;
}

export interface LineChartProps {
  readonly label: string;
  /** What the single series is, for the tooltip: "Cash". */
  readonly seriesLabel: string;
  readonly points: readonly ChartPoint[];
  readonly height?: number;
}

/** Room for the end dots and their labels inside the plot. */
const INSET = 6;

/**
 * One balance over time, with its first and last points labelled (DS-G). Draws nothing when
 * every point is zero.
 */
export function LineChart({
  label,
  seriesLabel,
  points,
  height = 230,
}: LineChartProps): ReactElement | null {
  const scale = moneyScale(points.map((point) => BigInt(point.amount)));
  if (scale === null) return null;

  const last = points.length - 1;
  const xOf = (index: number, width: number): number =>
    PLOT.left + INSET + ((width - PLOT.left - PLOT.right - INSET) * index) / Math.max(last, 1);

  return (
    <Plot
      label={label}
      height={height}
      scale={scale}
      xOf={xOf}
      points={points.map((point) => ({
        title: point.title,
        readings: [{ label: seriesLabel, amount: point.amount }],
      }))}
    >
      {({ width, y }) => {
        const at = points.map((point, index) => ({
          x: xOf(index, width),
          y: y(BigInt(point.amount)),
        }));
        const path = at.map((point) => `${point.x},${point.y}`).join(' L');
        // The next point says which way the line leaves, so the first label goes the other way.
        const rising = (at[1]?.y ?? 0) <= (at[0]?.y ?? 0);
        const middle = Math.round(last / 2);
        return (
          <>
            <path
              d={`M${xOf(0, width)},${y(0n)} L${path} L${xOf(last, width)},${y(0n)} Z`}
              className="fill-chart-1"
              fillOpacity={0.1}
            />
            <path
              d={`M${path}`}
              className="fill-none stroke-chart-1 stroke-2"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            {[0, last].map((index) => (
              <circle
                key={index}
                cx={at[index]?.x}
                cy={at[index]?.y}
                r={4.5}
                className="fill-chart-1 stroke-surface stroke-2"
              />
            ))}
            <AxisText
              x={xOf(0, width) + INSET}
              y={(at[0]?.y ?? 0) + (rising ? 22 : -10)}
              anchor="start"
              strong
            >
              {formatMoneyCompact(points[0]?.amount ?? '0')}
            </AxisText>
            {last > 0 && (
              <AxisText
                x={xOf(last, width) + INSET}
                y={(at[last]?.y ?? 0) - 10}
                anchor="end"
                strong
              >
                {formatMoneyCompact(points[last]?.amount ?? '0')}
              </AxisText>
            )}
            <AxisText x={xOf(0, width)} y={height - 8} anchor="start">
              {points[0]?.axisLabel}
            </AxisText>
            {last > 1 && (
              <AxisText x={xOf(middle, width)} y={height - 8} anchor="middle">
                {points[middle]?.axisLabel}
              </AxisText>
            )}
            {last > 0 && (
              <AxisText x={xOf(last, width) + INSET} y={height - 8} anchor="end">
                {points[last]?.axisLabel}
              </AxisText>
            )}
          </>
        );
      }}
    </Plot>
  );
}
