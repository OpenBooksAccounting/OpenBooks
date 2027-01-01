import type { PointerEvent, ReactElement, ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';

import { cx } from '../../lib/cx';
import { formatMoney, formatMoneyCompact } from '../../money/format';
import type { MoneyScale } from './scale';
import { fractionFromTop } from './scale';

export type ChartColor = 'chart-1' | 'chart-2';

/** Spelled out rather than built from the name: Tailwind only emits a class it can read. */
export const FILL: Readonly<Record<ChartColor, string>> = {
  'chart-1': 'fill-chart-1',
  'chart-2': 'fill-chart-2',
};
export const SWATCH: Readonly<Record<ChartColor, string>> = {
  'chart-1': 'bg-chart-1',
  'chart-2': 'bg-chart-2',
};

export interface Reading {
  readonly label: string;
  /** Wire minor units. */
  readonly amount: string;
  readonly color?: ChartColor;
}

export const PLOT = { left: 48, right: 12, top: 24, bottom: 26 } as const;

/** What jsdom, and the first paint before the observer reports, draw at. */
const DEFAULT_WIDTH = 480;

interface PlotProps {
  /** What the chart shows, for a screen reader; the data follows it as a table. */
  readonly label: string;
  readonly height: number;
  readonly scale: MoneyScale;
  /** One per point, in order: the tooltip's and the hidden table's content. */
  readonly points: readonly { readonly title: string; readonly readings: readonly Reading[] }[];
  /** The x centre of point `index` at `width`. */
  readonly xOf: (index: number, width: number) => number;
  readonly children: (frame: {
    readonly width: number;
    readonly y: (value: bigint) => number;
  }) => ReactNode;
}

/**
 * The shared frame of a money chart: measured width, gridlines, tooltip, and the same data as
 * a table for a screen reader.
 *
 * Drawn at its measured pixel width instead of scaling one `viewBox`, because scaling takes the
 * labels with it: a chart laid out for 540px put 7px text on a phone (DS-G5).
 */
export function Plot({ label, height, scale, points, xOf, children }: PlotProps): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(DEFAULT_WIDTH);
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const element = box.current;
    if (element === null) return undefined;
    const observer = new ResizeObserver(([entry]) => {
      const next = Math.floor(entry?.contentRect.width ?? 0);
      if (next > 0) setWidth(next);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, []);

  const plotHeight = height - PLOT.top - PLOT.bottom;
  const y = (value: bigint): number => PLOT.top + plotHeight * fractionFromTop(scale, value);

  // The nearest point to the pointer, so the whole plot is the target and not a 2px line.
  function track(event: PointerEvent<SVGSVGElement>): void {
    const at = event.clientX - event.currentTarget.getBoundingClientRect().left;
    let nearest = 0;
    points.forEach((_, index) => {
      if (Math.abs(xOf(index, width) - at) < Math.abs(xOf(nearest, width) - at)) nearest = index;
    });
    setActive(points.length === 0 ? null : nearest);
  }

  const shown = active === null ? undefined : points[active];
  const shownX = active === null ? 0 : xOf(active, width);

  return (
    <div ref={box} className="relative min-w-0">
      <svg
        width={width}
        height={height}
        aria-hidden
        className="block max-w-full"
        onPointerMove={track}
        onPointerDown={track}
        onPointerLeave={(event) => {
          // A finger "leaves" the moment it lifts; keeping the tip is what makes a tap useful.
          if (event.pointerType === 'mouse') setActive(null);
        }}
      >
        {scale.ticks.map((tick) => (
          <g key={tick.toString()}>
            <line
              x1={PLOT.left}
              x2={width - PLOT.right}
              y1={y(tick)}
              y2={y(tick)}
              className={tick === 0n ? 'stroke-control' : 'stroke-border'}
            />
            <AxisText x={PLOT.left - 8} y={y(tick) + 4} anchor="end">
              {formatMoneyCompact(tick.toString())}
            </AxisText>
          </g>
        ))}
        {shown !== undefined && (
          <line
            x1={shownX}
            x2={shownX}
            y1={PLOT.top}
            y2={PLOT.top + plotHeight}
            className="stroke-control"
          />
        )}
        {children({ width, y })}
      </svg>

      {shown !== undefined && (
        <div
          aria-hidden
          className={cx(
            'pointer-events-none absolute top-0 z-10 rounded-md border border-border bg-surface-overlay px-3 py-2 shadow-overlay',
            // Opens toward the middle, so it cannot hang off the card at either end.
            shownX > width / 2 ? '-translate-x-full' : '',
          )}
          style={{ left: shownX > width / 2 ? shownX - 8 : shownX + 8 }}
        >
          <p className="text-sm font-medium whitespace-nowrap text-text">{shown.title}</p>
          {shown.readings.map((reading) => (
            <p
              key={reading.label}
              className="flex items-center gap-2 text-sm whitespace-nowrap text-text-muted"
            >
              {reading.color !== undefined && (
                <span className={cx('size-2.5 rounded-sm', SWATCH[reading.color])} />
              )}
              <span>{reading.label}</span>
              <span className="ml-auto pl-3 font-mono text-text tabular-nums">
                {formatMoney(reading.amount)}
              </span>
            </p>
          ))}
        </div>
      )}

      <table className="sr-only">
        <caption>{label}</caption>
        <tbody>
          {points.map((point) => (
            <tr key={point.title}>
              <th scope="row">{point.title}</th>
              {point.readings.map((reading) => (
                <td key={reading.label}>
                  {reading.label}: {formatMoney(reading.amount)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function AxisText({
  x,
  y,
  anchor,
  strong = false,
  children,
}: {
  readonly x: number;
  readonly y: number;
  readonly anchor: 'start' | 'middle' | 'end';
  readonly strong?: boolean;
  readonly children: ReactNode;
}): ReactElement {
  return (
    <text
      x={x}
      y={y}
      textAnchor={anchor}
      className={cx('text-xs tabular-nums', strong ? 'fill-text font-semibold' : 'fill-text-muted')}
    >
      {children}
    </text>
  );
}
