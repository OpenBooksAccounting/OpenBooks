import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { EmptyState } from './empty-state';

describe('EmptyState', () => {
  it('shows title, body and action', () => {
    render(
      <EmptyState
        title="No invoices yet"
        body="Create your first invoice."
        action={<button type="button">New invoice</button>}
      />,
    );
    expect(screen.getByRole('heading', { name: 'No invoices yet' })).toBeTruthy();
    expect(screen.getByText('Create your first invoice.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'New invoice' })).toBeTruthy();
  });

  it('filtered variant offers Clear filters instead of the action', () => {
    const onClear = vi.fn();
    render(
      <EmptyState
        title="No invoices yet"
        action={<button type="button">New invoice</button>}
        filtered={{ onClear }}
      />,
    );
    expect(screen.getByRole('heading', { name: 'No matches for these filters' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'New invoice' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(onClear).toHaveBeenCalledTimes(1);
  });
});
