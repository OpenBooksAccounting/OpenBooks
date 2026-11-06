import { render as rtlRender, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DocumentList } from './document-list';
import type { CreditNoteSummary, InvoiceSummary, SalesReferenceData } from './queries';

/**
 * The invoices/credit-notes list (OB-069 UI).
 *
 * Three things are under test that the redesign introduced: the **Overdue** pill, derived
 * from `dueDate` against `asOf` (a date comparison, not a money figure); the **Unpaid**
 * pill (`accent` tone) for an owing document that has not yet slipped past its due date
 * (D-34's "approved"/"part_paid" — the mockup labels both "UNPAID"); and the **compact
 * card stack** below `md`, where the labels switch on whether anything is still owed.
 * Amounts render as grouped currency throughout.
 */
/** Rows are real links (DS-P2), which need a router above them. */
function render(ui: ReactElement): void {
  rtlRender(<MemoryRouter>{ui}</MemoryRouter>);
}

const viewport = vi.hoisted(() => ({ compact: false }));
vi.mock('../../lib/use-viewport', () => ({ useIsCompact: () => viewport.compact }));

afterEach(() => {
  viewport.compact = false;
});

const CUSTOMER_ID = '11111111-1111-1111-1111-111111111111';
const AS_OF = '2026-07-31';

const reference = {
  contactsById: new Map([[CUSTOMER_ID, { displayName: 'Jordan Ellis' }]]),
} as unknown as SalesReferenceData;

function invoice(partial: Partial<InvoiceSummary>): InvoiceSummary {
  return {
    id: 'inv-1',
    documentNumber: 'INV-0001',
    reference: null,
    contactId: CUSTOMER_ID,
    issueDate: '2026-05-01',
    dueDate: '2026-06-01',
    status: 'approved',
    totals: { net: '62500', tax: '0', gross: '62500' },
    settlement: { allocated: '0', outstanding: '62500' },
    createdAt: '2026-05-01T09:00:00.000Z',
    updatedAt: '2026-05-01T09:00:00.000Z',
    ...partial,
  };
}

function creditNote(partial: Partial<CreditNoteSummary>): CreditNoteSummary {
  return {
    id: 'cn-1',
    documentNumber: 'CN-0001',
    reference: null,
    contactId: CUSTOMER_ID,
    issueDate: '2026-05-01',
    status: 'approved',
    totals: { net: '10000', tax: '0', gross: '10000' },
    settlement: { allocated: '0', outstanding: '10000' },
    createdAt: '2026-05-01T09:00:00.000Z',
    updatedAt: '2026-05-01T09:00:00.000Z',
    ...partial,
  };
}

describe('DocumentList — table', () => {
  it('marks an approved invoice past its due date as Overdue, and formats amounts as currency', () => {
    render(
      <DocumentList
        kind="invoice"
        documents={[invoice({})]}
        reference={reference}
        asOf={AS_OF}
        truncated={false}
      />,
    );

    expect(screen.getByText('Overdue')).toBeInTheDocument();
    // Total and Still-owed columns both carry it on an unpaid, overdue invoice.
    expect(screen.getAllByText('$625.00')).toHaveLength(2);
  });

  it('labels an owing invoice not yet past its due date as Unpaid, in the accent tone', () => {
    render(
      <DocumentList
        kind="invoice"
        documents={[invoice({ dueDate: '2026-08-15' })]}
        reference={reference}
        asOf={AS_OF}
        truncated={false}
      />,
    );

    const pill = screen.getByText('Unpaid');
    expect(pill).toBeInTheDocument();
    expect(pill).toHaveClass('bg-accent-soft');
    expect(screen.queryByText('Overdue')).toBeNull();
  });

  it('labels a part-paid invoice past its due date Overdue rather than Unpaid', () => {
    render(
      <DocumentList
        kind="invoice"
        documents={[
          invoice({
            status: 'part_paid',
            settlement: { allocated: '20000', outstanding: '42500' },
          }),
        ]}
        reference={reference}
        asOf={AS_OF}
        truncated={false}
      />,
    );

    expect(screen.getByText('Overdue')).toBeInTheDocument();
    expect(screen.queryByText('Unpaid')).toBeNull();
  });

  it('shows Paid for a settled invoice and does not call it overdue', () => {
    render(
      <DocumentList
        kind="invoice"
        documents={[
          invoice({ status: 'paid', settlement: { allocated: '62500', outstanding: '0' } }),
        ]}
        reference={reference}
        asOf={AS_OF}
        truncated={false}
      />,
    );

    expect(screen.getByText('Paid')).toBeInTheDocument();
    expect(screen.queryByText('Overdue')).toBeNull();
  });

  it('links the whole row to the invoice through one real link, with no row-number column', () => {
    render(
      <DocumentList
        kind="invoice"
        documents={[invoice({})]}
        reference={reference}
        asOf={AS_OF}
        truncated={false}
      />,
    );

    const link = screen.getByRole('link', { name: 'INV-0001' });
    expect(link).toHaveAttribute('href', '/sales/invoices/inv-1');
    // The stretched overlay is what makes a click anywhere in the row follow the link.
    expect(link.className).toContain('after:absolute');
    expect(link.closest('tr')?.className).toContain('relative');
    expect(screen.queryByRole('columnheader', { name: '#' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });

  it('shows how late an overdue invoice is, in words, and a dash for a void one', () => {
    render(
      <DocumentList
        kind="invoice"
        documents={[
          invoice({}),
          invoice({ id: 'inv-2', documentNumber: 'INV-0002', status: 'void' }),
        ]}
        reference={reference}
        asOf={AS_OF}
        truncated={false}
      />,
    );

    expect(screen.getByText('Overdue 60 days')).toBeInTheDocument();
    expect(screen.getAllByText('Jun 1, 2026')).toHaveLength(2);
    const voidRow = screen.getByRole('link', { name: 'INV-0002' }).closest('tr') as HTMLElement;
    expect(voidRow).toHaveTextContent('Void');
    expect(voidRow.textContent).toContain('—');
  });

  it('shows the empty state when there are no documents', () => {
    render(
      <DocumentList
        kind="invoice"
        documents={[]}
        reference={reference}
        asOf={AS_OF}
        truncated={false}
      />,
    );

    expect(screen.getByText('No invoices yet')).toBeInTheDocument();
  });

  it('offers to clear the filters, not to create, when a filter hides everything', async () => {
    const onClear = vi.fn();
    const user = userEvent.setup();
    render(
      <DocumentList
        kind="invoice"
        documents={[]}
        reference={reference}
        asOf={AS_OF}
        truncated={false}
        filtered={{ onClear }}
      />,
    );

    expect(screen.getByText('No matches for these filters')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(onClear).toHaveBeenCalled();
  });

  it('adds the first-page note when the page is truncated', () => {
    render(
      <DocumentList
        kind="invoice"
        documents={[invoice({})]}
        reference={reference}
        asOf={AS_OF}
        truncated
      />,
    );

    expect(screen.getByText(/Showing the first page/)).toBeInTheDocument();
  });

  it('has no Due column on the credit-note tab', () => {
    render(
      <DocumentList
        kind="credit_note"
        documents={[creditNote({})]}
        reference={reference}
        asOf={AS_OF}
        truncated={false}
      />,
    );

    expect(screen.queryByRole('columnheader', { name: 'Due' })).not.toBeInTheDocument();
  });
});

describe('DocumentList — compact cards', () => {
  it('labels an owing invoice "Due date" / "Balance due", and links the card to it', () => {
    viewport.compact = true;

    render(
      <DocumentList
        kind="invoice"
        documents={[invoice({})]}
        reference={reference}
        asOf={AS_OF}
        truncated={false}
      />,
    );

    expect(screen.getByText('Jordan Ellis')).toBeInTheDocument();
    expect(screen.getByText('Due date')).toBeInTheDocument();
    expect(screen.getByText('Balance due')).toBeInTheDocument();
    expect(screen.getByText('$625.00')).toBeInTheDocument();
    expect(screen.getByRole('link')).toHaveAttribute('href', '/sales/invoices/inv-1');
  });

  it('labels a settled invoice "Issued" / "Total amount", in the success tone', () => {
    viewport.compact = true;

    render(
      <DocumentList
        kind="invoice"
        documents={[
          invoice({ status: 'paid', settlement: { allocated: '62500', outstanding: '0' } }),
        ]}
        reference={reference}
        asOf={AS_OF}
        truncated={false}
      />,
    );

    expect(screen.getByText('Issued')).toBeInTheDocument();
    expect(screen.getByText('Total amount')).toBeInTheDocument();
    expect(screen.getByText('$625.00')).toBeInTheDocument();
  });

  it('says how late an overdue invoice is instead of relying on colour', () => {
    viewport.compact = true;

    render(
      <DocumentList
        kind="invoice"
        documents={[invoice({})]}
        reference={reference}
        asOf={AS_OF}
        truncated={false}
      />,
    );

    expect(screen.getByText('Overdue 60 days')).toBeInTheDocument();
  });
});
