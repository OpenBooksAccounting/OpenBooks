import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DocumentHeader } from './document-header';

const viewport = vi.hoisted(() => ({ compact: false }));
vi.mock('../lib/use-viewport', () => ({ useIsCompact: () => viewport.compact }));

afterEach(() => {
  viewport.compact = false;
});

const props = {
  title: 'Invoice #7 · Summit Outfitters',
  status: <span>Overdue</span>,
  meta: 'Issued Oct 5, 2026 · Due Nov 4, 2026',
  balance: { label: 'Balance due', amount: '$1,500.00', detail: 'of $2,000.00' },
  actions: <button type="button">Record payment</button>,
} as const;

describe('DocumentHeader', () => {
  it('renders title, status, meta and balance on desktop with inline actions', () => {
    render(<DocumentHeader {...props} />);
    expect(
      screen.getByRole('heading', { level: 1, name: 'Invoice #7 · Summit Outfitters' }),
    ).toBeTruthy();
    expect(screen.getByText('Overdue')).toBeTruthy();
    expect(screen.getByText('Issued Oct 5, 2026 · Due Nov 4, 2026')).toBeTruthy();
    expect(screen.getByText('Balance due')).toBeTruthy();
    expect(screen.getByText('$1,500.00').className).toContain('font-mono');
    expect(screen.getAllByRole('button', { name: 'Record payment' })).toHaveLength(1);
    expect(screen.queryByTestId('document-actions-bar')).toBeNull();
  });

  it('moves actions into a sticky safe-area bottom bar on compact, once', () => {
    viewport.compact = true;
    render(<DocumentHeader {...props} />);
    const bar = screen.getByTestId('document-actions-bar');
    expect(bar.className).toContain('fixed');
    expect(bar.className).toContain('safe-area-inset-bottom');
    expect(screen.getAllByRole('button', { name: 'Record payment' })).toHaveLength(1);
    expect(bar.contains(screen.getByRole('button', { name: 'Record payment' }))).toBe(true);
  });
});
