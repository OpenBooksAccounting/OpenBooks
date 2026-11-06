import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { FilterPanel } from './filter-panel';

const viewport = vi.hoisted(() => ({ compact: false }));
vi.mock('../lib/use-viewport', () => ({ useIsCompact: () => viewport.compact }));

afterEach(() => {
  viewport.compact = false;
});

describe('FilterPanel', () => {
  it('renders children inline on desktop with no toggle', () => {
    render(
      <FilterPanel activeCount={2}>
        <input aria-label="Search" />
      </FilterPanel>,
    );
    expect(screen.getByRole('textbox', { name: 'Search' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Filters/ })).toBeNull();
  });

  it('hides children behind a Filters (n) toggle on compact', () => {
    viewport.compact = true;
    render(
      <FilterPanel activeCount={2}>
        <input aria-label="Search" />
      </FilterPanel>,
    );
    expect(screen.queryByRole('textbox', { name: 'Search' })).toBeNull();
    const toggle = screen.getByRole('button', { name: 'Filters (2)' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getAllByRole('textbox', { name: 'Search' })).toHaveLength(1);
    fireEvent.click(toggle);
    expect(screen.queryByRole('textbox', { name: 'Search' })).toBeNull();
  });

  it('omits the count when no filter is active', () => {
    viewport.compact = true;
    render(
      <FilterPanel>
        <input aria-label="Search" />
      </FilterPanel>,
    );
    expect(screen.getByRole('button', { name: 'Filters' })).toBeTruthy();
  });
});
