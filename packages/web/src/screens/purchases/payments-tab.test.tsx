import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ApiStub, StubRoute } from '../pay-bills/test-support';
import { installApiStub, renderWithQueryClient } from '../pay-bills/test-support';
import { todayLocal } from '../../lib/dates';

const { PaymentsTab } = await import('./payments-tab');
const { daysBefore } = await import('./payments-queries');

const ALL = [
  'bills.read',
  'pending_payments.read',
  'pending_payments.write',
  'disbursements.issue',
  'payments_made.read',
  'payments_made.write',
];

const STAMP = '2026-01-01T00:00:00.000Z';
const TODAY = todayLocal();

function id(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

/** Vendor n owes $n.00 and is due n days from today. */
function pending(n: number, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const name = `Vendor ${String(n).padStart(2, '0')}`;
  return {
    id: id(n),
    contactId: id(1000 + n),
    vendorName: name,
    bankAccountId: id(2000),
    rail: 'check',
    memo: null,
    status: 'open',
    totalAmount: String(n * 100),
    issuedPaymentId: null,
    intents: [
      {
        id: id(3000 + n),
        billId: id(4000 + n),
        billReference: `INV-${String(n)}`,
        billNumber: String(n),
        billDueDate: daysBefore(TODAY, -n),
        payAmount: String(n * 100),
        discountAccountId: null,
        discountAmount: null,
        appliedVendorCreditId: null,
      },
    ],
    createdAt: STAMP,
    updatedAt: STAMP,
    ...overrides,
  };
}

const QUEUE = Array.from({ length: 38 }, (_, index) => pending(index + 1));

function made(n: number, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: id(n),
    contactId: id(1000 + n),
    payeeName: `Payee ${String(n)}`,
    date: '2026-03-02',
    amount: '150000',
    rail: 'check',
    reference: '1042',
    status: 'recorded',
    bills: [{ billId: id(4000 + n), documentNumber: '7', reference: null }],
    ...overrides,
  };
}

function identityRoute(permissions: readonly string[]): StubRoute {
  return {
    method: 'GET',
    path: '/v1/auth/me',
    reply: () => ({
      status: 200,
      body: {
        user: { id: id(1), email: 'pat@example.test', displayName: 'Pat' },
        activeOrgId: id(2),
        permissions,
        memberships: [],
      },
    }),
  };
}

const CAPTURES: StubRoute = {
  method: 'GET',
  path: '/v1/bills/captures',
  reply: () => ({ status: 200, body: { items: [], nextCursor: null } }),
};

function queueRoute(payments: () => readonly Record<string, unknown>[] = () => QUEUE): StubRoute {
  return {
    method: 'GET',
    path: '/v1/pending-payments',
    reply: () => ({ status: 200, body: { pendingPayments: payments() } }),
  };
}

function madeRoute(
  page: (query: URLSearchParams) => Record<string, unknown> = () => ({}),
): StubRoute {
  return {
    method: 'GET',
    path: '/v1/vendor-payments',
    reply: ({ query }) => ({
      status: 200,
      body: {
        items: [made(1)],
        nextCursor: null,
        total: 1,
        totalAmount: '150000',
        hasVoided: false,
        ...page(query),
      },
    }),
  };
}

function setup(
  routes: readonly StubRoute[],
  { permissions = ALL, url = '/purchases?tab=payments' } = {},
): ApiStub {
  const stub = installApiStub([...routes, identityRoute(permissions), CAPTURES]);
  renderWithQueryClient(<PaymentsTab />, url);
  return stub;
}

/** Vendor names in the order the waiting table shows them. */
function shownVendors(): string[] {
  const table = screen.getByRole('table');
  return within(table)
    .getAllByRole('row')
    .slice(1)
    .map((row) => /Vendor \d\d/.exec(row.textContent ?? '')?.[0] ?? '');
}

function madeQueries(stub: ApiStub): URLSearchParams[] {
  return stub.calls
    .filter((call) => call.path === '/v1/vendor-payments')
    .map((call) => new URLSearchParams(call.query));
}

async function choose(
  user: ReturnType<typeof userEvent.setup>,
  control: string,
  option: string,
): Promise<void> {
  await user.click(screen.getByRole('combobox', { name: control }));
  await user.click(await screen.findByRole('option', { name: option }));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Payments tab: waiting to be issued', () => {
  it('pages at 25, earliest due first, and totals every match', async () => {
    const user = userEvent.setup();
    setup([queueRoute()]);

    expect(await screen.findByText('Vendor 01')).toBeInTheDocument();
    expect(shownVendors()).toHaveLength(25);
    expect(shownVendors()[0]).toBe('Vendor 01');
    expect(screen.getByText(/38 payments to issue/)).toHaveTextContent('$741.00');
    expect(screen.getByRole('button', { name: 'Waiting to be issued (38)' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(shownVendors()).toHaveLength(13);
    expect(shownVendors()[0]).toBe('Vendor 26');
  });

  it('searches by vendor or bill, filters by due date, and sorts by amount both ways', async () => {
    const user = userEvent.setup();
    const overdue = pending(40, {
      intents: [
        {
          ...(pending(40)['intents'] as Record<string, unknown>[])[0],
          billDueDate: daysBefore(TODAY, 3),
        },
      ],
    });
    setup([queueRoute(() => [...QUEUE, overdue])]);
    await screen.findByText('Vendor 01');

    await user.type(screen.getByRole('searchbox', { name: 'Search' }), 'INV-37');
    expect(shownVendors()).toEqual(['Vendor 37']);
    await user.clear(screen.getByRole('searchbox', { name: 'Search' }));

    await choose(user, 'Due date', 'Due within 7 days');
    expect(shownVendors()).toHaveLength(8);
    expect(shownVendors()[0]).toBe('Vendor 40');
    await choose(user, 'Due date', 'Any due date');

    await user.click(screen.getByRole('button', { name: 'Amount' }));
    expect(shownVendors()[0]).toBe('Vendor 01');
    await user.click(screen.getByRole('button', { name: 'Amount' }));
    expect(shownVendors()[0]).toBe('Vendor 40');
    expect(screen.getByRole('columnheader', { name: /Amount/ })).toHaveAttribute(
      'aria-sort',
      'descending',
    );
  });

  it('selects a page, then all matches, issues them in one call and still names vendors', async () => {
    const user = userEvent.setup();
    let queue: readonly Record<string, unknown>[] = QUEUE;
    const stub = setup([
      queueRoute(() => queue),
      {
        method: 'POST',
        path: '/v1/disbursements/issue',
        reply: ({ body }) => {
          queue = [];
          const { pendingPaymentIds } = body as { pendingPaymentIds: string[] };
          return {
            status: 200,
            body: {
              outcomes: pendingPaymentIds.map((pendingPaymentId) => ({
                pendingPaymentId,
                status: 'issued',
                paymentId: null,
                checkNumber: null,
                error: null,
              })),
            },
          };
        },
      },
    ]);
    await screen.findByText('Vendor 01');

    await user.click(screen.getByRole('checkbox', { name: 'Select all payments on this page' }));
    expect(screen.getByText(/25 payments selected/)).toHaveTextContent('$325.00');
    await user.click(screen.getByRole('button', { name: 'Select all 38' }));
    expect(screen.getByText(/38 payments selected/)).toHaveTextContent('$741.00');

    await user.click(screen.getByRole('button', { name: 'Issue 38 payments' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Issue 38 payments' }));

    const outcomes = await within(dialog).findByRole('list', { name: 'Issue outcomes' });
    expect(await screen.findByText('No payments waiting')).toBeInTheDocument();
    expect(within(outcomes).getByText('Vendor 38')).toBeInTheDocument();

    const posts = stub.calls.filter((call) => call.method === 'POST');
    expect(posts).toHaveLength(1);
    expect((posts[0]?.body as { pendingPaymentIds: string[] }).pendingPaymentIds).toHaveLength(38);
  });

  it('clears the selection when a filter or the search changes', async () => {
    const user = userEvent.setup();
    setup([queueRoute()]);
    await screen.findByText('Vendor 01');

    await user.click(screen.getByRole('checkbox', { name: 'Select the payment to Vendor 01' }));
    expect(screen.getByText(/1 payment selected/)).toBeInTheDocument();

    await choose(user, 'Due date', 'Due within 14 days');
    expect(screen.queryByText(/payment selected/)).not.toBeInTheDocument();
    await choose(user, 'Due date', 'Any due date');
    expect(screen.queryByText(/payment selected/)).not.toBeInTheDocument();
  });

  it('changes the method with a PATCH and cancels after confirming', async () => {
    const user = userEvent.setup();
    const stub = setup([
      queueRoute(() => [pending(1)]),
      {
        method: 'PATCH',
        path: '/v1/pending-payments/:pendingPaymentId',
        reply: () => ({ status: 200, body: pending(1, { rail: 'ach' }) }),
      },
      {
        method: 'POST',
        path: '/v1/pending-payments/:pendingPaymentId/cancel',
        reply: () => ({ status: 200, body: pending(1, { status: 'cancelled' }) }),
      },
    ]);

    await user.click(await screen.findByRole('combobox', { name: /Payment method for the/ }));
    await user.click(await screen.findByRole('option', { name: 'ACH' }));
    await waitFor(() => {
      expect(stub.calls.find((call) => call.method === 'PATCH')?.body).toEqual({ rail: 'ach' });
    });

    await user.click(screen.getByRole('button', { name: /More actions for the payment/ }));
    await user.click(await screen.findByRole('menuitem', { name: 'Cancel payment' }));
    const dialog = await screen.findByRole('dialog', { name: 'Cancel this payment?' });
    expect(dialog).toHaveTextContent('The bills go back to your bills to pay.');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel payment' }));
    await waitFor(() => {
      expect(stub.calls.some((call) => call.path.endsWith('/cancel'))).toBe(true);
    });
  });

  it('offers no selection or issuing without the permission to issue', async () => {
    setup([queueRoute()], { permissions: ['pending_payments.read'] });

    expect(await screen.findByText('Vendor 01')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: 'Issue' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Payments made' })).not.toBeInTheDocument();
  });

  it('shows cards with the same facts on a narrow screen', async () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: true,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    const user = userEvent.setup();
    setup([queueRoute(() => [pending(1), pending(2)])]);

    const cards = await screen.findByRole('list', { name: 'Payments waiting to be issued' });
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(within(cards).getByText('INV-1')).toBeInTheDocument();
    expect(within(cards).getByText('$2.00')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Filters' }));
    await choose(user, 'Sort by', 'Amount, largest first');
    expect(within(cards).getAllByRole('listitem')[0]).toHaveTextContent('Vendor 02');
  });
});

describe('Payments tab: payments made', () => {
  const MADE_URL = '/purchases?tab=payments&view=made';

  it('asks the server to search, filter, sort and page', async () => {
    const user = userEvent.setup();
    const stub = setup(
      [
        queueRoute(),
        madeRoute((query) => ({
          items: [made(query.get('cursor') === null ? 1 : 2)],
          nextCursor: query.get('cursor') === null ? 'page-2' : null,
          total: 150,
        })),
      ],
      { url: MADE_URL },
    );
    const last = (): URLSearchParams => madeQueries(stub).at(-1) ?? new URLSearchParams();

    expect(await screen.findByRole('button', { name: 'Payee 1' })).toBeInTheDocument();
    expect(Object.fromEntries(last())).toEqual({ sort: 'date', order: 'desc', limit: '25' });
    expect(screen.getByText('Check 1042')).toBeInTheDocument();
    expect(screen.getByText('Bill #7')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByRole('button', { name: 'Payee 2' })).toBeInTheDocument();
    expect(last().get('cursor')).toBe('page-2');
    await user.click(screen.getByRole('button', { name: 'Previous' }));
    expect(await screen.findByRole('button', { name: 'Payee 1' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByRole('button', { name: 'Payee 2' });
    await user.click(screen.getByRole('button', { name: 'Amount' }));
    await waitFor(() => {
      expect(last().get('sort')).toBe('amount');
    });
    expect(last().get('order')).toBe('desc');
    expect(last().get('cursor')).toBeNull();

    await choose(user, 'Payment method', 'ACH');
    await choose(user, 'Status', 'Issued');
    await choose(user, 'Dates', 'Last 30 days');
    await user.type(screen.getByRole('searchbox', { name: 'Search' }), 'acme');
    await waitFor(() => {
      expect(last().get('q')).toBe('acme');
    });
    expect(last().get('rail')).toBe('ach');
    expect(last().get('status')).toBe('recorded');
    expect(last().get('from')).toBe(daysBefore(TODAY, 30));
    // Debounced: the partial words never reach the server.
    expect(madeQueries(stub).some((query) => query.get('q') === 'a')).toBe(false);
  });

  it('says voided payments are left out of the total', async () => {
    setup(
      [queueRoute(), madeRoute(() => ({ hasVoided: true, total: 150, totalAmount: '17896652' }))],
      { url: MADE_URL },
    );

    expect(await screen.findByText(/150 payments/)).toHaveTextContent(
      '150 payments · $178,966.52, not counting voided ones',
    );
  });

  it('opens the void dialog straight from the row, for issued payments only', async () => {
    const user = userEvent.setup();
    setup(
      [
        queueRoute(),
        madeRoute(() => ({
          items: [made(1), made(2, { status: 'void' })],
          total: 2,
        })),
        {
          method: 'GET',
          path: '/v1/payments/:paymentId',
          reply: () => ({
            status: 200,
            body: {
              id: id(1),
              direction: 'made',
              contactId: id(1001),
              date: '2026-03-02',
              amount: '150000',
              accountId: id(2000),
              reference: '1042',
              memo: null,
              status: 'recorded',
              settlement: { allocated: '150000', outstanding: '0' },
              allocations: [],
              journalId: id(5000),
              voidJournalId: null,
              createdAt: STAMP,
              updatedAt: STAMP,
            },
          }),
        },
      ],
      { url: MADE_URL },
    );

    await screen.findByRole('button', { name: 'Payee 1' });
    expect(
      screen.queryByRole('button', { name: 'Void the payment to Payee 2' }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Void the payment to Payee 1' }));

    expect(await screen.findByRole('dialog', { name: /^Void/ })).toBeInTheDocument();
  });

  it('is the only view, with no switch, for someone who cannot see the queue', async () => {
    setup([madeRoute()], { permissions: ['payments_made.read'] });

    expect(await screen.findByRole('button', { name: 'Payee 1' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Payment view' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Void the payment to Payee 1' }),
    ).not.toBeInTheDocument();
  });
});
