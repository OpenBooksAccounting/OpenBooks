import { render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DocumentList } from './document-list';
import type { ApDocumentSummary } from './ap-document';
import type { ReferenceData } from './queries';

/**
 * The bills/vendor-credits list (OB-069 UI).
 *
 * Two things are under test that the redesign introduced: the **Overdue** pill, which is
 * derived from `dueDate` against `asOf` (a date comparison, not a money figure), and the
 * **compact card stack** below `md`, where the amount label switches between "Total amount"
 * and "Still owed" on what is left. Amounts render as grouped currency throughout.
 */
const viewport = vi.hoisted(() => ({ compact: false }));
vi.mock('../../lib/use-viewport', () => ({ useIsCompact: () => viewport.compact }));

afterEach(() => {
  viewport.compact = false;
});

const VENDOR_ID = '11111111-1111-1111-1111-111111111111';
const AS_OF = '2026-07-31';

const reference = {
  vendorsById: new Map([[VENDOR_ID, { displayName: 'Acme Supplies' }]]),
} as unknown as ReferenceData;

/** Rows are real links now, so the list needs a router around it. */
function renderList(
  props: Partial<ComponentProps<typeof DocumentList>> & { items: ApDocumentSummary[] },
): void {
  render(
    <MemoryRouter>
      <DocumentList kind="bill" reference={reference} asOf={AS_OF} truncated={false} {...props} />
    </MemoryRouter>,
  );
}

function bill(partial: Partial<ApDocumentSummary>): ApDocumentSummary {
  return {
    id: 'b1',
    documentNumber: '1',
    reference: 'INV-1',
    contactId: VENDOR_ID,
    issueDate: '2026-05-01',
    dueDate: '2026-06-01',
    status: 'approved',
    totals: { net: '62500', tax: '0', gross: '62500' },
    settlement: { allocated: '0', outstanding: '62500' },
    committed: '0',
    ...partial,
  };
}

describe('DocumentList — table', () => {
  it('marks an approved bill past its due date as Overdue, and formats amounts as currency', () => {
    renderList({ items: [bill({})] });

    expect(screen.getByText('Overdue')).toBeInTheDocument();
    // Total and Still-owed columns both carry it on an unpaid bill.
    expect(screen.getAllByText('$625.00')).toHaveLength(2);
  });

  it('shows Paid for a settled bill and does not call it overdue', () => {
    renderList({
      items: [bill({ status: 'paid', settlement: { allocated: '62500', outstanding: '0' } })],
    });

    expect(screen.getByText('Paid')).toBeInTheDocument();
    expect(screen.queryByText('Overdue')).toBeNull();
  });

  it('calls an approved bill that is not yet due Unpaid, as the invoice list does (W-13)', () => {
    renderList({ items: [bill({ dueDate: '2026-08-31' })] });

    expect(screen.getByText('Unpaid')).toBeInTheDocument();
    expect(screen.queryByText('Approved')).toBeNull();
  });

  it('opens a bill from a real link on the row, and writes dates readably', () => {
    renderList({ items: [bill({})] });

    expect(screen.getByRole('link', { name: '1' })).toHaveAttribute('href', '/purchases/bills/b1');
    expect(screen.getByText('May 1, 2026')).toBeInTheDocument();
    expect(screen.queryByText('2026-05-01')).toBeNull();
  });

  it('names an employee payee and tags the row as an expense instead of "Unknown vendor"', () => {
    const employees = new Map([
      ['emp-1', { displayName: 'Dana Employee' }],
    ]) as unknown as ComponentProps<typeof DocumentList>['employeesById'];
    renderList({ items: [bill({ contactId: 'emp-1' })], employeesById: employees });

    expect(screen.getByText('Dana Employee')).toBeInTheDocument();
    expect(screen.getByText('Expense')).toBeInTheDocument();
    expect(screen.queryByText('Unknown vendor')).toBeNull();
  });

  it('offers to create the first bill when there are none, and to clear filters when narrowed', () => {
    renderList({ items: [] });
    expect(screen.getByText('No bills yet')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New bill' })).toBeInTheDocument();
  });

  it('offers Clear filters, not a create button, when a filter hides everything', () => {
    renderList({ items: [], filtered: { onClear: () => {} } });
    expect(screen.getByText('No matches for these filters')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Clear filters' })).toBeInTheDocument();
  });
});

describe('DocumentList — compact cards', () => {
  it('labels a bill with a balance "Still owed" and links the whole card', () => {
    viewport.compact = true;
    renderList({ items: [bill({})] });

    expect(screen.getByText('Acme Supplies')).toBeInTheDocument();
    expect(screen.getByText('Still owed')).toBeInTheDocument();
    expect(screen.getByText('$625.00')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Acme Supplies' })).toHaveAttribute(
      'href',
      '/purchases/bills/b1',
    );
  });

  it('labels a settled bill "Total amount" and shows its total', () => {
    viewport.compact = true;
    renderList({
      items: [bill({ status: 'paid', settlement: { allocated: '62500', outstanding: '0' } })],
    });

    expect(screen.getByText('Total amount')).toBeInTheDocument();
    expect(screen.getByText('$625.00')).toBeInTheDocument();
  });
});
