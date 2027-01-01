import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { BarList, ColumnChart, LineChart } from '.';

const SERIES = [
  { key: 'in', label: 'Income', color: 'chart-1' },
  { key: 'out', label: 'Expenses', color: 'chart-2' },
] as const;

const POINTS = [
  { axisLabel: 'Sep', title: 'September 2026', amounts: ['100000', '40000'] },
  { axisLabel: 'Oct', title: 'October 2026', amounts: ['0', '-2500'] },
];

function plotOf(container: HTMLElement): SVGSVGElement {
  const svg = container.querySelector('svg');
  if (svg === null) throw new Error('no plot was drawn');
  return svg;
}

describe('charts', () => {
  it('gives a screen reader the exact figures as a table', () => {
    render(<ColumnChart label="By month" series={SERIES} points={POINTS} />);
    const table = within(screen.getByRole('table', { name: 'By month' }));
    expect(table.getByRole('row', { name: /September 2026.*Income: \$1,000\.00/ })).toBeVisible();
    expect(table.getByRole('row', { name: /October 2026.*Expenses: -\$25\.00/ })).toBeVisible();
  });

  it('draws no column for a zero amount, and one for a negative', () => {
    const { container } = render(<ColumnChart label="By month" series={SERIES} points={POINTS} />);
    expect(container.querySelectorAll('path.fill-chart-1')).toHaveLength(1);
    expect(container.querySelectorAll('path.fill-chart-2')).toHaveLength(2);
  });

  it('shows the nearest point on hover, and keeps it after a tap', () => {
    const { container } = render(<ColumnChart label="By month" series={SERIES} points={POINTS} />);
    const plot = plotOf(container);
    const shown = (): number => screen.getAllByText('September 2026').length;

    expect(shown()).toBe(1); // the table alone
    fireEvent.pointerMove(plot, { clientX: 60, pointerType: 'mouse' });
    expect(shown()).toBe(2);
    fireEvent.pointerLeave(plot, { pointerType: 'mouse' });
    expect(shown()).toBe(1);

    fireEvent.pointerDown(plot, { clientX: 60, pointerType: 'touch' });
    fireEvent.pointerLeave(plot, { pointerType: 'touch' });
    expect(shown()).toBe(2);
  });

  it('draws nothing when every value is zero', () => {
    const { container } = render(
      <LineChart
        label="Cash"
        seriesLabel="Cash"
        points={[{ axisLabel: 'Today', title: 'Today', amount: '0' }]}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('draws a single point without dividing by zero', () => {
    const { container } = render(
      <LineChart
        label="Cash"
        seriesLabel="Cash"
        points={[{ axisLabel: 'Today', title: 'Today', amount: '5000' }]}
      />,
    );
    expect(container.innerHTML).not.toContain('NaN');
  });

  it('keeps the figure and drops the bar for a credit balance', () => {
    const { container } = render(
      <BarList
        label="By age"
        rows={[
          { label: 'Not due yet', amount: '-5000' },
          { label: '1–30 days late', amount: '20000', late: true },
        ]}
      />,
    );
    expect(screen.getByText('-$50.00')).toBeVisible();
    const bars = [...container.querySelectorAll<HTMLElement>('[style]')];
    expect(bars.map((bar) => bar.style.width)).toEqual(['0%', '100%']);
    expect(bars[1]).toHaveClass('bg-chart-late');
  });
});
