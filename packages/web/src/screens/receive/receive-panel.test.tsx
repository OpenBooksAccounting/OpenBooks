import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { ToastProvider, Toaster } from '../../components';
import { apiError, installApiStub, renderWithQueryClient } from '../pay-bills/test-support';
import type { ApiStub, StubRoute } from '../pay-bills/test-support';
import type { PanelInvoice, ReceiveStart } from './receive-panel';

// After the stub server has replaced `fetch`, which the API client captures on import.
const { ReceivePanel } = await import('./receive-panel');

const ACME = 'contact-acme';
const ZEN = 'contact-zen';

const get = (path: string, body: unknown): StubRoute => ({
  method: 'GET',
  path,
  reply: () => ({ status: 200, body }),
});

function invoice(id: string, patch: Partial<PanelInvoice> = {}): PanelInvoice {
  return {
    invoiceId: id,
    contactId: ACME,
    customerName: 'Acme',
    documentNumber: id,
    dueDate: '2026-12-01',
    outstanding: '100000',
    ...patch,
  };
}

const record: StubRoute = {
  method: 'POST',
  path: '/v1/customer-receipts',
  reply: ({ body }) => ({
    status: 201,
    body: { payments: (body as { receipts: unknown[] }).receipts.map(() => ({})) },
  }),
};

function open(
  start: ReceiveStart,
  routes: readonly StubRoute[] = [],
): { stub: ApiStub; onClose: () => void; onReceived: () => void } {
  const onClose = vi.fn();
  const onReceived = vi.fn();
  const stub = installApiStub([
    ...routes,
    get('/v1/auth/me', {
      user: { id: 'u', email: 'pat@example.test', displayName: 'Pat' },
      activeOrgId: 'o',
      permissions: ['payments_received.write', 'credit_notes.write', 'contacts.write'],
      memberships: [],
    }),
    get('/v1/credit-notes', { items: [], nextCursor: null }),
    get('/v1/accounts', {
      items: [{ id: 'bank', code: '1000', name: 'Checking', type: 'asset' }],
      nextCursor: null,
    }),
    get('/v1/contacts', {
      items: [{ id: ZEN, displayName: 'Zenith' }],
      nextCursor: null,
    }),
    get('/v1/invoice-register', { items: [], nextCursor: null, total: 0 }),
    record,
  ]);
  renderWithQueryClient(
    <ToastProvider>
      <ReceivePanel start={start} onClose={onClose} onReceived={onReceived} />
      <Toaster />
    </ToastProvider>,
  );
  return { stub, onClose, onReceived };
}

const posted = (stub: ApiStub): unknown =>
  stub.calls.find((call) => call.path === '/v1/customer-receipts')?.body;

const credits = get('/v1/credit-notes', {
  items: [
    {
      id: 'note',
      status: 'part_paid',
      issueDate: '2026-11-01',
      settlement: { outstanding: '20000' },
    },
    {
      id: 'draft',
      status: 'draft',
      issueDate: '2026-11-01',
      settlement: { outstanding: '50000' },
    },
  ],
  nextCursor: null,
});

const amountField = (name = 'Acme'): Promise<HTMLElement> =>
  screen.findByLabelText(`Amount received from ${name}`);

describe('ReceivePanel', () => {
  it('records the picked invoices with the only account and the typed reference', async () => {
    const user = userEvent.setup();
    const { stub, onClose, onReceived } = open({
      kind: 'invoices',
      invoices: [invoice('INV-1')],
    });
    expect(await amountField()).toHaveValue('1000.00');
    await waitFor(() => {
      expect(screen.getByRole('combobox', { name: /Deposit to/ })).toHaveValue('Checking');
    });

    await user.type(screen.getByLabelText('Reference'), 'Check 12');
    await user.click(screen.getByRole('button', { name: 'Record payment' }));

    expect(await screen.findByText('1 payment recorded for $1,000.00')).toBeInTheDocument();
    expect(posted(stub)).toMatchObject({
      accountId: 'bank',
      receipts: [
        {
          contactId: ACME,
          amount: '100000',
          reference: 'Check 12',
          allocations: [{ invoiceId: 'INV-1', amount: '100000' }],
        },
      ],
    });
    expect(stub.keysFor('POST', '/v1/customer-receipts')[0]).not.toBe('');
    expect(onReceived).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('takes a part-used credit note off until the tick is removed', async () => {
    const user = userEvent.setup();
    const { stub } = open({ kind: 'invoices', invoices: [invoice('INV-1')] }, [credits]);
    const amount = await amountField();
    expect(amount).toHaveValue('800.00');

    const tick = screen.getByRole('checkbox', { name: /Use their credit note/ });
    await user.click(tick);
    expect(amount).toHaveValue('1000.00');
    await user.click(tick);
    await user.click(screen.getByRole('button', { name: 'Record payment' }));

    await waitFor(() => {
      expect(posted(stub)).toMatchObject({
        receipts: [
          {
            amount: '80000',
            allocations: [{ invoiceId: 'INV-1', amount: '80000' }],
            credits: [{ creditNoteId: 'note', invoiceId: 'INV-1', amount: '20000' }],
          },
        ],
      });
    });
  });

  it('says money beyond what is owed stays as credit', async () => {
    const user = userEvent.setup();
    open({ kind: 'invoices', invoices: [invoice('INV-1')] });
    const amount = await amountField();
    await user.clear(amount);
    await user.type(amount, '1250');
    expect(
      screen.getByText('$250.00 more than they owe here. It stays as a credit for Acme.'),
    ).toBeInTheDocument();
  });

  it('takes a deposit from a customer who owes nothing', async () => {
    const user = userEvent.setup();
    const { stub } = open({ kind: 'choose' });
    expect(screen.getByRole('button', { name: 'Record payment' })).toBeDisabled();

    await user.click(screen.getByRole('combobox', { name: /Customer/ }));
    await user.click(await screen.findByRole('option', { name: 'Zenith' }));
    const amount = await amountField('Zenith');
    expect(screen.getByText(/Zenith has no unpaid invoices/)).toBeInTheDocument();
    await user.type(amount, '50');
    await user.click(screen.getByRole('button', { name: 'Record payment' }));

    await waitFor(() => {
      expect(posted(stub)).toMatchObject({
        receipts: [{ contactId: ZEN, amount: '5000', allocations: [] }],
      });
    });
    const asked = stub.calls.find((call) => call.path === '/v1/invoice-register')?.query;
    expect(asked).toContain(`contactId=${ZEN}`);
    expect(asked).toContain('state=open');
  });

  it('keeps everything typed when the server refuses', async () => {
    const user = userEvent.setup();
    const refuse: StubRoute = {
      method: 'POST',
      path: '/v1/customer-receipts',
      reply: () => ({
        status: 412,
        body: apiError('precondition_failed', 'That period is closed.'),
      }),
    };
    const { stub, onClose } = open({ kind: 'invoices', invoices: [invoice('INV-1')] }, [refuse]);
    await amountField();
    await user.type(screen.getByLabelText('Reference'), 'Check 12');
    await user.click(screen.getByRole('button', { name: 'Record payment' }));

    expect(await screen.findByText('Nothing was recorded.')).toBeInTheDocument();
    expect(screen.getByLabelText('Reference')).toHaveValue('Check 12');
    expect(onClose).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Record payment' }));
    await waitFor(() => {
      expect(stub.keysFor('POST', '/v1/customer-receipts')).toHaveLength(2);
    });
    const [first, second] = stub.keysFor('POST', '/v1/customer-receipts');
    expect(second).toBe(first);
  });

  it('records one payment per customer, and asks for a missing amount', async () => {
    const user = userEvent.setup();
    const { stub } = open({
      kind: 'invoices',
      invoices: [
        invoice('INV-1'),
        invoice('INV-2', { contactId: ZEN, customerName: 'Zenith', outstanding: '2500' }),
      ],
    });
    const zen = await amountField('Zenith');
    await user.clear(zen);
    await user.click(screen.getByRole('button', { name: 'Record 2 payments' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter the amount received from Zenith.');
    expect(posted(stub)).toBeUndefined();

    await user.type(zen, '25');
    const card = screen.getByRole('region', { name: 'Payment from Zenith' });
    expect(within(card).getByText('Paid in full')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Record 2 payments' }));

    expect(await screen.findByText('2 payments recorded for $1,025.00')).toBeInTheDocument();
    expect((posted(stub) as { receipts: unknown[] }).receipts).toHaveLength(2);
  });
});
