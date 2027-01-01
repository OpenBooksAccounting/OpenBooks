import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { EVERYTHING, account, get, me, show, statement } from './test-support';
import { apiError } from '../pay-bills/test-support';
import type { StubRoute } from '../pay-bills/test-support';
import type { CustomerAccount } from './queries';

// After the stub server has replaced `fetch`, which the API client captures on import.
const { CustomersScreen } = await import('../customers');

vi.mock('../../lib/use-viewport', () => ({ useIsCompact: () => false }));
vi.mock('../receive/receive-panel', () => ({
  ReceivePanel: ({ start }: { start: { kind: string } }) => <p>Receiving from {start.kind}</p>,
}));
vi.mock('../sales/remind-dialog', () => ({
  RemindDialog: ({ invoices }: { invoices: { documentNumber: string }[] }) => (
    <p>Reminding about {invoices[0]?.documentNumber}</p>
  ),
}));

const CONTACT = {
  id: 'Acme',
  code: null,
  displayName: 'Acme',
  legalName: null,
  email: 'acme@example.test',
  phone: null,
  isCustomer: true,
  isVendor: false,
  isEmployee: false,
  notes: 'Pays late in January',
  addressLine1: '1 Main St',
  addressLine2: null,
  city: null,
  region: null,
  postalCode: null,
  country: null,
  isActive: true,
  createdAt: '2026-01-05T09:00:00.000Z',
  updatedAt: '2026-01-05T09:00:00.000Z',
};

const INVOICE = {
  id: 'inv-1',
  documentNumber: 'INV-7',
  reference: null,
  contactId: 'Acme',
  customerName: 'Acme',
  customerEmail: 'acme@example.test',
  issueDate: '2020-01-01',
  dueDate: '2020-02-01',
  state: 'overdue',
  gross: '100000',
  outstanding: '100000',
  lastRemindedAt: null,
};

function open(
  patch: Partial<CustomerAccount> = {},
  { permissions = EVERYTHING, routes = [] as readonly StubRoute[] } = {},
): ReturnType<typeof show> {
  return show(<CustomersScreen />, '/customers/Acme', [
    ...routes,
    me(permissions),
    get('/v1/customers/:contactId', account('Acme', patch)),
    get('/v1/contacts/:contactId', CONTACT),
    get('/v1/invoice-register', { items: [INVOICE], nextCursor: 'more', total: 12 }),
    get('/v1/customer-payments', {
      items: [],
      nextCursor: null,
      total: 0,
      totalAmount: '0',
      hasVoided: false,
    }),
    get('/v1/customer-statements', { statements: [statement()], nextCursor: null, total: 1 }),
  ]);
}

describe('a customer’s page', () => {
  it('shows where they stand and what has passed, with a way to the rest', async () => {
    const user = userEvent.setup();
    const stub = open({ owed: '100000', overdue: '100000' });
    expect(await screen.findByRole('heading', { name: 'Acme' })).toBeInTheDocument();
    expect(await screen.findByText('Pays late in January')).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'INV-7' })).toHaveAttribute(
      'href',
      '/sales/invoices/inv-1',
    );
    expect(screen.getByRole('link', { name: 'See all invoices' })).toHaveAttribute(
      'href',
      '/sales?customer=Acme',
    );
    expect(await screen.findByText('No payments yet.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'See all statements' })).toBeNull();
    expect(
      new URLSearchParams(stub.calls.find((c) => c.path === '/v1/invoice-register')?.query).get(
        'limit',
      ),
    ).toBe('10');

    await user.click(screen.getByRole('button', { name: 'Send a reminder for INV-7' }));
    expect(screen.getByText('Reminding about INV-7')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Receive payment' }));
    expect(screen.getByText('Receiving from customer')).toBeInTheDocument();
  });

  it('leads with a new invoice when they owe nothing', async () => {
    open({ owed: '0' });
    expect(await screen.findByRole('button', { name: 'New invoice' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Receive payment' })).toBeNull();
  });

  it('hides what the caller cannot read or do', async () => {
    open({}, { permissions: ['invoices.read'] });
    await screen.findByRole('link', { name: 'INV-7' });
    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: 'Payments' })).toBeNull();
    });
    expect(screen.queryByRole('heading', { name: 'Statements' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Send|Receive|New invoice|Edit/ })).toBeNull();
  });

  it('goes back to the list after deleting', async () => {
    const user = userEvent.setup();
    let deleted = false;
    open(
      {},
      {
        routes: [
          {
            method: 'DELETE',
            path: '/v1/contacts/:contactId',
            reply: () => {
              deleted = true;
              return { status: 204 };
            },
          },
          {
            method: 'GET',
            path: '/v1/contacts/:contactId',
            reply: () =>
              deleted
                ? { status: 404, body: apiError('not_found', 'Contact not found') }
                : { status: 200, body: CONTACT },
          },
          get('/v1/customers', { items: [], nextCursor: null, total: 0 }),
          get('/v1/customers/summary', { asOf: '2027-01-01', buckets: [] }),
        ],
      },
    );
    await screen.findByText('Pays late in January');
    await user.click(screen.getByRole('button', { name: 'More actions for Acme' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete contact' });
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));

    await waitFor(() => {
      expect(screen.getByTestId('location').textContent).toBe('/customers');
    });
  });

  it('says so when there is no such customer', async () => {
    open(
      {},
      {
        routes: [get('/v1/customers/:contactId', apiError('not_found', 'Contact not found'), 404)],
      },
    );
    expect(await screen.findByText('We couldn’t find that customer')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to Customers' })).toHaveAttribute(
      'href',
      '/customers',
    );
  });
});
