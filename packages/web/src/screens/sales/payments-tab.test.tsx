import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ToastProvider, Toaster } from '../../components';
import { installApiStub, renderWithQueryClient } from '../pay-bills/test-support';
import type { ApiStub, StubRoute } from '../pay-bills/test-support';
import type { CustomerPayment } from './payments-queries';

// After the stub server has replaced `fetch`, which the API client captures on import.
const { PaymentsTab } = await import('./payments-tab');

const viewport = vi.hoisted(() => ({ compact: false }));
vi.mock('../../lib/use-viewport', () => ({ useIsCompact: () => viewport.compact }));

const get = (path: string, body: unknown): StubRoute => ({
  method: 'GET',
  path,
  reply: () => ({ status: 200, body }),
});

function payment(id: string, patch: Partial<CustomerPayment> = {}): CustomerPayment {
  return {
    id,
    contactId: 'contact-acme',
    customerName: 'Acme',
    date: '2026-12-01',
    reference: 'Check 7',
    amount: '100000',
    unapplied: '0',
    state: 'applied',
    invoices: [],
    ...patch,
  };
}

const numbers = ['INV-1', 'INV-2', 'INV-3', 'INV-4', 'INV-5'].map((documentNumber) => ({
  invoiceId: documentNumber,
  documentNumber,
}));

function open({
  items = [payment('p1')],
  permissions = ['payments_received.read', 'payments_received.write'],
  url = '/sales?tab=payments',
} = {}): ApiStub {
  const stub = installApiStub([
    get('/v1/auth/me', {
      user: { id: 'u', email: 'pat@example.test', displayName: 'Pat' },
      activeOrgId: 'o',
      permissions,
      memberships: [],
    }),
    get('/v1/customer-payments', {
      items,
      nextCursor: null,
      total: items.length,
      totalAmount: '100000',
      hasVoided: items.some((item) => item.state === 'void'),
    }),
    get('/v1/contacts', { items: [], nextCursor: null }),
    get('/v1/accounts', { items: [], nextCursor: null }),
    get('/v1/payments/p1', {
      id: 'p1',
      direction: 'received',
      contactId: 'contact-acme',
      accountId: 'bank',
      date: '2026-12-01',
      amount: '100000',
      reference: null,
      memo: null,
      status: 'recorded',
      settlement: { outstanding: '0' },
      allocations: [],
    }),
  ]);
  renderWithQueryClient(
    <ToastProvider>
      <PaymentsTab />
      <Toaster />
    </ToastProvider>,
    url,
  );
  return stub;
}

beforeEach(() => {
  viewport.compact = false;
});

const listQueries = (stub: ApiStub): readonly string[] =>
  stub.calls.filter((call) => call.path === '/v1/customer-payments').map((call) => call.query);

describe('PaymentsTab', () => {
  it('names what each payment paid, what is left, and offers to apply only that', async () => {
    open({
      items: [
        payment('p1', { invoices: numbers }),
        payment('p2', { customerName: 'Zenith', state: 'to_apply', unapplied: '2500' }),
        payment('p3', { customerName: 'Globex', state: 'void' }),
      ],
    });
    expect(await screen.findByText('INV-1, INV-2 and 3 more')).toBeInTheDocument();
    expect(screen.getByText('$25.00 to apply')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Apply the payment from Zenith' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Apply the payment from Acme' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Void the payment from Globex' })).toBeNull();
    expect(screen.getByText(/not counting voided ones/)).toBeInTheDocument();
  });

  it('asks the server for the filters in the URL', async () => {
    const stub = open({
      url: '/sales?tab=payments&customer=contact-acme&dates=30&state=to_apply&q=INV',
    });
    await screen.findByRole('table');
    const asked = listQueries(stub).find((query) => query.includes('contactId'));
    expect(asked).toContain('contactId=contact-acme');
    expect(asked).toContain('state=to_apply');
    expect(asked).toContain('from=');
    expect(asked).toContain('q=INV');
  });

  it('opens the payment named in the URL, and closing it returns to the list', async () => {
    const user = userEvent.setup();
    open({ url: '/sales?tab=payments&payment=p1' });
    // Found on the screen: the loading dialog is replaced by the loaded one.
    await user.click(await screen.findByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('starts receiving a payment by asking who paid', async () => {
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole('button', { name: 'Receive payment' }));
    const panel = await screen.findByRole('dialog', { name: 'Receive payment' });
    expect(within(panel).getByRole('combobox', { name: /Customer/ })).toBeInTheDocument();
  });

  it('offers no writes without the permission, as cards on a phone', async () => {
    viewport.compact = true;
    open({ permissions: ['payments_received.read'] });
    expect(await screen.findByRole('list', { name: 'Payments received' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Receive payment' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Void/ })).toBeNull();
  });
});
