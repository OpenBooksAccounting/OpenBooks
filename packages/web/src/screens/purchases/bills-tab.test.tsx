import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ToastProvider, Toaster } from '../../components';
import { apiError, installApiStub, renderWithQueryClient } from '../pay-bills/test-support';
import type { ApiStub, StubRoute } from '../pay-bills/test-support';
import type { BillRegisterRow } from './register-queries';

// After the stub server has replaced `fetch`, which the API client captures on import.
const { BillsTab } = await import('./bills-tab');

/**
 * The bills list and paying from it. The list's order and totals are the server's, so what is
 * held here is what gets asked for; what is paid is worked out here, so that is held in cents.
 */
const viewport = vi.hoisted(() => ({ compact: false }));
vi.mock('../../lib/use-viewport', () => ({ useIsCompact: () => viewport.compact }));

const ACME = 'contact-acme';
const ZEN = 'contact-zen';
const BANK = 'bank-1';
const EVERYTHING = [
  'bills.read',
  'bills.write',
  'vendor_credits.read',
  'pending_payments.read',
  'pending_payments.write',
  'payments_made.read',
  'disbursements.issue',
];

function row(id: string, patch: Partial<BillRegisterRow> = {}): BillRegisterRow {
  const outstanding = patch.outstanding ?? '100000';
  return {
    id,
    documentNumber: '12',
    reference: id,
    contactId: ACME,
    payeeName: 'Acme Supplies',
    isExpense: false,
    issueDate: '2026-12-01',
    dueDate: '2099-01-10',
    state: 'unpaid',
    gross: '100000',
    outstanding,
    committed: '0',
    availableToPay: outstanding,
    ...patch,
  };
}

interface Setup {
  readonly rows?: readonly BillRegisterRow[];
  readonly total?: number;
  readonly nextCursor?: string | null;
  readonly permissions?: readonly string[];
  readonly url?: string;
  readonly routes?: readonly StubRoute[];
}

const get = (path: string, body: unknown, status = 200): StubRoute => ({
  method: 'GET',
  path,
  reply: () => ({ status, body }),
});

/** Creates what was asked for, one pending payment per element, as the server does. */
const createPayments: StubRoute = {
  method: 'POST',
  path: '/v1/pay-bills',
  reply: ({ body }) => ({
    status: 201,
    body: {
      pendingPayments: (
        body as { payments: { contactId: string; intents: { payAmount: string }[] }[] }
      ).payments.map((payment, index) => ({
        id: `pending-${String(index + 1)}`,
        contactId: payment.contactId,
        vendorName: payment.contactId === ACME ? 'Acme Supplies' : 'Zenith Paper',
        totalAmount: payment.intents
          .reduce((total, intent) => total + BigInt(intent.payAmount), 0n)
          .toString(),
        intents: [],
      })),
    },
  }),
};

const issueAll: StubRoute = {
  method: 'POST',
  path: '/v1/disbursements/issue',
  reply: ({ body }) => ({
    status: 200,
    body: {
      outcomes: (body as { pendingPaymentIds: string[] }).pendingPaymentIds.map((id) => ({
        pendingPaymentId: id,
        status: 'issued',
        paymentId: `paid-${id}`,
        checkNumber: '1',
        error: null,
      })),
    },
  }),
};

function open({
  rows = [row('INV-1')],
  total = rows.length,
  nextCursor = null,
  permissions = EVERYTHING,
  url = '/purchases',
  routes = [],
}: Setup = {}): ApiStub {
  const stub = installApiStub([
    ...routes,
    get('/v1/auth/me', {
      user: { id: 'u', email: 'pat@example.test', displayName: 'Pat' },
      activeOrgId: 'o',
      permissions,
      memberships: [],
    }),
    get('/v1/bill-register', { items: rows, nextCursor, total }),
    get('/v1/bills/summary', {
      asOf: '2027-01-01',
      totalUnpaid: '250000',
      openCount: 3,
      totalOverdue: '50000',
      overdueCount: 1,
      paidLast30Days: '0',
    }),
    get('/v1/bills/captures', { items: [], nextCursor: null }),
    get('/v1/contacts', { items: [], nextCursor: null }),
    get('/v1/accounts', { items: [], nextCursor: null }),
    get('/v1/tax-rates', { items: [], nextCursor: null }),
    get('/v1/pending-payments', { pendingPayments: [] }),
    get('/v1/vendor-credits', { items: [], nextCursor: null }),
    get('/v1/bank-accounts', {
      items: [{ id: BANK, name: 'Operating', institutionName: null }],
      nextCursor: null,
    }),
    {
      method: 'GET',
      path: '/v1/payment-terms/discount-suggestion',
      reply: () => ({ status: 204 }),
    },
    createPayments,
    issueAll,
  ]);
  renderWithQueryClient(
    <ToastProvider>
      <BillsTab />
      <Toaster />
    </ToastProvider>,
    url,
  );
  return stub;
}

const registerQueries = (stub: ApiStub): URLSearchParams[] =>
  stub.calls
    .filter((call) => call.path === '/v1/bill-register')
    .map((call) => new URLSearchParams(call.query));

const sent = (stub: ApiStub, path: string): unknown[] =>
  stub.calls.filter((call) => call.method === 'POST' && call.path === path).map((c) => c.body);

beforeEach(() => {
  viewport.compact = false;
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('the bills list', () => {
  it('asks the server to search, filter and sort, and starts over when any of them changes', async () => {
    const user = userEvent.setup();
    const stub = open({ total: 60, nextCursor: 'cursor-2' });
    await screen.findByText('1–1 of 60');

    await user.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => {
      expect(registerQueries(stub).at(-1)?.get('cursor')).toBe('cursor-2');
    });

    await user.click(screen.getByRole('button', { name: 'Still owed' }));
    await waitFor(() => {
      const last = registerQueries(stub).at(-1);
      expect([last?.get('sort'), last?.get('order'), last?.get('cursor')]).toEqual([
        'owed',
        'desc',
        null,
      ]);
    });
    expect(screen.getByRole('columnheader', { name: 'Still owed' })).toHaveAttribute(
      'aria-sort',
      'descending',
    );

    await user.type(screen.getByLabelText('Search'), 'INV-2');
    await waitFor(() => {
      expect(registerQueries(stub).at(-1)?.get('q')).toBe('INV-2');
    });
    // One request for the word, not one per letter.
    expect(registerQueries(stub).filter((query) => query.has('q'))).toHaveLength(1);
  });

  it('turns a summary card into the filter it counts, and back', async () => {
    const user = userEvent.setup();
    const stub = open();
    await user.click(await screen.findByRole('button', { name: /Total overdue/ }));
    await waitFor(() => {
      expect(registerQueries(stub).at(-1)?.get('state')).toBe('overdue');
    });
    await user.click(screen.getByRole('button', { name: /Total overdue/ }));
    await waitFor(() => {
      expect(registerQueries(stub).at(-1)?.has('state')).toBe(false);
    });
  });

  it('opens on the filter a link named', async () => {
    const stub = open({ url: '/purchases?state=open' });
    await screen.findByText('INV-1 · Bill #12');
    expect(registerQueries(stub)[0]?.get('state')).toBe('open');
  });

  it('offers payment only where something is owed and nothing is waiting', async () => {
    open({
      rows: [
        row('OWED'),
        row('QUEUED', { committed: '100000', availableToPay: '0' }),
        row('PAID', { state: 'paid', outstanding: '0' }),
        row('DRAFT', { state: 'draft', outstanding: '0', gross: '5500', documentNumber: null }),
      ],
    });
    await screen.findByText('OWED · Bill #12');

    expect(screen.getAllByRole('button', { name: /^Pay / })).toHaveLength(1);
    expect(screen.getAllByRole('checkbox', { name: /^Select Acme/ })).toHaveLength(1);
    expect(screen.getByRole('link', { name: /View the payment waiting/ })).toHaveAttribute(
      'href',
      '/purchases?tab=payments&q=QUEUED',
    );
    // A draft owes nothing yet; the column shows what it will be.
    expect(screen.getByText('$55.00')).toBeInTheDocument();
  });

  it('hides paying from someone who cannot', async () => {
    open({ permissions: ['bills.read'] });
    await screen.findByText('INV-1 · Bill #12');
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /^Pay / })).toBeNull();
    });
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'New bill' })).toBeNull();
  });

  it('shows cards on a phone with the same actions', async () => {
    viewport.compact = true;
    open();
    const list = await screen.findByRole('list', { name: 'Bills' });
    expect(within(list).getByRole('button', { name: /^Pay Acme/ })).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
  });
});

describe('paying bills', () => {
  const two = [row('INV-1'), row('INV-2', { outstanding: '60000' })];

  it('pays several vendors in one go, one payment each, issued at once', async () => {
    const user = userEvent.setup();
    const stub = open({
      rows: [
        ...two,
        row('Z-9', { contactId: ZEN, payeeName: 'Zenith Paper', outstanding: '5000' }),
      ],
    });
    await user.click(
      await screen.findByRole('checkbox', { name: 'Select every bill on this page you can pay' }),
    );
    expect(screen.getByText(/3 bills selected from 2 vendors/)).toHaveTextContent('$1,650.00');

    await user.click(screen.getByRole('button', { name: 'Pay 3 bills' }));
    const panel = await screen.findByRole('dialog', { name: 'Pay 3 bills' });
    await user.click(await within(panel).findByRole('button', { name: 'Pay now' }));

    expect(await screen.findByText('2 payments made for $1,650.00')).toBeInTheDocument();
    expect(sent(stub, '/v1/pay-bills')).toEqual([
      {
        payments: [
          {
            contactId: ACME,
            bankAccountId: BANK,
            rail: 'check',
            intents: [
              { billId: 'INV-1', payAmount: '100000' },
              { billId: 'INV-2', payAmount: '60000' },
            ],
          },
          {
            contactId: ZEN,
            bankAccountId: BANK,
            rail: 'check',
            intents: [{ billId: 'Z-9', payAmount: '5000' }],
          },
        ],
      },
    ]);
    expect(sent(stub, '/v1/disbursements/issue')).toMatchObject([
      { pendingPaymentIds: ['pending-1', 'pending-2'] },
    ]);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText(/selected/)).toBeNull();
  });

  it('takes the discount and the credit off, and puts them back when declined', async () => {
    const user = userEvent.setup();
    const stub = open({
      routes: [
        get('/v1/payment-terms/discount-suggestion', {
          accountId: 'discounts',
          deadline: '2027-01-05',
          discountAmountMinor: '2000',
        }),
        get('/v1/vendor-credits', {
          items: [
            {
              id: 'credit-1',
              documentNumber: '4',
              reference: 'CM-118',
              // Partly used already, and still worth something.
              status: 'part_paid',
              settlement: { allocated: '5000', outstanding: '15000' },
            },
          ],
          nextCursor: null,
        }),
      ],
    });
    await user.click(await screen.findByRole('button', { name: /^Pay Acme/ }));
    const panel = await screen.findByRole('dialog', { name: 'Pay bill' });
    const discount = await within(panel).findByRole('checkbox', { name: /Take the discount/ });
    const credit = within(panel).getByRole('checkbox', { name: /Use vendor credit CM-118/ });
    const total = within(panel).getByText('Total to pay').parentElement;
    expect(total).toHaveTextContent('$830.00');

    await user.click(discount);
    expect(total).toHaveTextContent('$850.00');
    await user.click(credit);
    expect(total).toHaveTextContent('$1,000.00');
    await user.click(discount);
    await user.click(credit);

    await user.click(within(panel).getByRole('button', { name: 'Pay now' }));
    await screen.findByText('1 payment made for $830.00');
    expect(sent(stub, '/v1/pay-bills')).toMatchObject([
      {
        payments: [
          {
            intents: [
              {
                billId: 'INV-1',
                payAmount: '83000',
                discountAmount: '2000',
                discountAccountId: 'discounts',
                appliedVendorCreditId: 'credit-1',
              },
            ],
          },
        ],
      },
    ]);
  });

  it('does not offer a credit a waiting payment already uses', async () => {
    const user = userEvent.setup();
    open({
      routes: [
        get('/v1/vendor-credits', {
          items: [
            {
              id: 'credit-1',
              documentNumber: '4',
              reference: 'CM-118',
              status: 'approved',
              settlement: { allocated: '0', outstanding: '15000' },
            },
          ],
          nextCursor: null,
        }),
        get('/v1/pending-payments', {
          pendingPayments: [{ id: 'p', intents: [{ appliedVendorCreditId: 'credit-1' }] }],
        }),
      ],
    });
    await user.click(await screen.findByRole('button', { name: /^Pay Acme/ }));
    const panel = await screen.findByRole('dialog', { name: 'Pay bill' });
    await waitFor(() => {
      expect(within(panel).getByRole('button', { name: 'Pay now' })).toBeEnabled();
    });
    expect(within(panel).queryByRole('checkbox')).toBeNull();
  });

  it('leaves the payments waiting when asked to issue later', async () => {
    const user = userEvent.setup();
    const stub = open();
    await user.click(await screen.findByRole('button', { name: /^Pay Acme/ }));
    const panel = await screen.findByRole('dialog', { name: 'Pay bill' });
    await user.click(await within(panel).findByRole('button', { name: 'Issue later' }));

    expect(
      await screen.findByText('1 payment for $1,000.00 waiting to be issued'),
    ).toBeInTheDocument();
    expect(sent(stub, '/v1/disbursements/issue')).toEqual([]);
  });

  it('lets someone who cannot issue only send the payment to be issued', async () => {
    const user = userEvent.setup();
    const stub = open({ permissions: EVERYTHING.filter((key) => key !== 'disbursements.issue') });
    await user.click(await screen.findByRole('button', { name: /^Pay Acme/ }));
    const panel = await screen.findByRole('dialog', { name: 'Pay bill' });
    expect(within(panel).queryByRole('button', { name: 'Pay now' })).toBeNull();

    await user.click(within(panel).getByRole('button', { name: 'Send to be issued' }));
    await screen.findByText('1 payment for $1,000.00 waiting to be issued');
    expect(sent(stub, '/v1/disbursements/issue')).toEqual([]);
  });

  it('refuses more than the bill owes, beside the amount, before sending anything', async () => {
    const user = userEvent.setup();
    const stub = open();
    await user.click(await screen.findByRole('button', { name: /^Pay Acme/ }));
    const panel = await screen.findByRole('dialog', { name: 'Pay bill' });
    const amount = within(panel).getByLabelText('Amount to pay on INV-1');
    await user.clear(amount);
    await user.type(amount, '1000.01');
    await user.click(within(panel).getByRole('button', { name: 'Pay now' }));

    expect(await within(panel).findByText('Enter $1,000.00 or less.')).toBeInTheDocument();
    expect(sent(stub, '/v1/pay-bills')).toEqual([]);
  });

  it('says which payment failed and why, and that the rest went through', async () => {
    const user = userEvent.setup();
    open({
      rows: [row('INV-1'), row('Z-9', { contactId: ZEN, payeeName: 'Zenith Paper' })],
      routes: [
        {
          method: 'POST',
          path: '/v1/disbursements/issue',
          reply: () => ({
            status: 200,
            body: {
              outcomes: [
                {
                  pendingPaymentId: 'pending-1',
                  status: 'issued',
                  paymentId: 'x',
                  checkNumber: '1042',
                  error: null,
                },
                {
                  pendingPaymentId: 'pending-2',
                  status: 'failed',
                  paymentId: null,
                  checkNumber: null,
                  error: 'period_closed',
                },
              ],
            },
          }),
        },
      ],
    });
    await user.click(
      await screen.findByRole('checkbox', { name: 'Select every bill on this page you can pay' }),
    );
    await user.click(screen.getByRole('button', { name: 'Pay 2 bills' }));
    await user.click(await screen.findByRole('button', { name: 'Pay now' }));

    const result = await screen.findByRole('dialog', { name: '1 of 2 paid' });
    expect(within(result).getByText('Paid, check 1042')).toBeInTheDocument();
    expect(within(result).getByText(/period closed/)).toBeInTheDocument();
  });

  it('issues the same payments on a retry instead of creating them twice', async () => {
    const user = userEvent.setup();
    let attempts = 0;
    const stub = open({
      routes: [
        {
          method: 'POST',
          path: '/v1/disbursements/issue',
          reply: (request) => {
            attempts += 1;
            return attempts === 1
              ? { status: 500, body: apiError('internal_error', 'Nope') }
              : issueAll.reply(request);
          },
        },
      ],
    });
    await user.click(await screen.findByRole('button', { name: /^Pay Acme/ }));
    await user.click(await screen.findByRole('button', { name: 'Pay now' }));

    expect(
      await screen.findByText(/created but not issued, so nothing has been paid/),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    await screen.findByText('1 payment made for $1,000.00');
    expect(sent(stub, '/v1/pay-bills')).toHaveLength(1);
    // The same intent, so the same key: an issue that did land is replayed, not repeated.
    expect(new Set(stub.keysFor('POST', '/v1/disbursements/issue')).size).toBe(1);
  });
});
