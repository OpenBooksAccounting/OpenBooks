import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { StubRoute } from './test-support';
import { installApiStub, renderWithQueryClient } from './test-support';

/**
 * Payments made (OB-116; ROADMAP D-64, D-65, D-68, D-109, D-110).
 *
 * Four things are worth a test:
 *
 * 1. **The queue reads the server's own `status`/`rail`/`totalAmount`**, never deriving
 *    them.
 * 2. **Rail routing is `PATCH { rail }`, one idempotency key per change** — never a
 *    dedicated route, the same shape `recurring-invoices.tsx` states for pause/resume.
 * 3. **Issuing shows the check number on success** — `IssueOutcome.checkNumber`, surfaced
 *    rather than narrated (D-65).
 * 4. **Cancelling is `POST …/cancel`**, confirmed, one idempotency key.
 */
const { DisbursementsScreen } = await import('../disbursements');

const TIMESTAMPS = { createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' };

const VENDOR_ID = '11111111-1111-4111-8111-111111111111';
const BILL_ID = '22222222-2222-4222-8222-222222222222';
const BANK_ACCOUNT_ID = '33333333-3333-4333-8333-333333333333';
const PENDING_PAYMENT_ID = '55555555-5555-4555-8555-555555555555';
const INTENT_ID = '77777777-7777-4777-8777-777777777777';

function pendingPayment(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: PENDING_PAYMENT_ID,
    contactId: VENDOR_ID,
    vendorName: 'Acme Supplies',
    bankAccountId: BANK_ACCOUNT_ID,
    rail: 'check',
    memo: null,
    status: 'open',
    totalAmount: '100000',
    issuedPaymentId: null,
    intents: [
      {
        id: INTENT_ID,
        billId: BILL_ID,
        payAmount: '100000',
        discountAccountId: null,
        discountAmount: null,
        appliedVendorCreditId: null,
      },
    ],
    ...TIMESTAMPS,
    ...overrides,
  };
}

function bankAccountsRoute(): StubRoute {
  return {
    method: 'GET',
    path: '/v1/bank-accounts',
    reply: () => ({
      status: 200,
      body: {
        items: [
          {
            id: BANK_ACCOUNT_ID,
            accountId: '44444444-4444-4444-8444-444444444444',
            name: 'Operating account',
            institutionName: 'First Bank',
            externalAccountId: null,
            feedSource: 'file',
            isActive: true,
            ...TIMESTAMPS,
          },
        ],
        nextCursor: null,
      },
    }),
  };
}

function listRoute(payments: readonly Record<string, unknown>[]): StubRoute {
  return {
    method: 'GET',
    path: '/v1/pending-payments',
    reply: () => ({ status: 200, body: { pendingPayments: payments } }),
  };
}

describe('DisbursementsScreen', () => {
  it('is titled Payments made', async () => {
    installApiStub([listRoute([pendingPayment()])]);
    renderWithQueryClient(<DisbursementsScreen />);

    expect(await screen.findByRole('heading', { level: 1, name: 'Payments made' })).toBeVisible();
  });

  it('reads status, rail and the total off the server rather than deriving them', async () => {
    installApiStub([listRoute([pendingPayment()])]);
    renderWithQueryClient(<DisbursementsScreen />);

    expect(await screen.findByText('Acme Supplies')).toBeInTheDocument();
    expect(screen.getByText('$1,000.00')).toBeInTheDocument();
    // The status filter above the table also renders "Open" (as the current filter's own
    // selected label), so the queue row's status pill is found within the table.
    expect(within(screen.getByRole('table')).getByText('Open')).toBeInTheDocument();
    expect(
      screen.getByRole('combobox', { name: /Payment method for the payment/ }),
    ).toHaveTextContent('Check');
  });

  it('routes to a different rail with one PATCH and one idempotency key', async () => {
    const stub = installApiStub([
      listRoute([pendingPayment()]),
      {
        method: 'PATCH',
        path: '/v1/pending-payments/:pendingPaymentId',
        reply: ({ body }) => ({ status: 200, body: { ...pendingPayment(), ...(body as object) } }),
      },
    ]);
    const user = userEvent.setup();
    renderWithQueryClient(<DisbursementsScreen />);

    await user.click(
      await screen.findByRole('combobox', { name: /Payment method for the payment/ }),
    );
    await user.click(await screen.findByRole('option', { name: 'ACH' }));

    await waitFor(() => {
      expect(stub.calls.some((call) => call.method === 'PATCH')).toBe(true);
    });
    const patch = stub.calls.find((call) => call.method === 'PATCH');
    expect(patch?.body).toEqual({ rail: 'ach' });
    expect(patch?.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('shows the check number an issue succeeds with', async () => {
    installApiStub([
      listRoute([pendingPayment()]),
      bankAccountsRoute(),
      {
        method: 'POST',
        path: '/v1/pending-payments/:pendingPaymentId/issue',
        reply: () => ({
          status: 200,
          body: {
            pendingPaymentId: PENDING_PAYMENT_ID,
            status: 'issued',
            paymentId: '88888888-8888-4888-8888-888888888888',
            checkNumber: '1042',
            error: null,
          },
        }),
      },
    ]);
    const user = userEvent.setup();
    renderWithQueryClient(<DisbursementsScreen />);

    await user.click(await screen.findByRole('button', { name: 'Issue' }));

    const dialog = await screen.findByRole('dialog', {
      name: 'Issue the payment to Acme Supplies',
    });
    // The dialog is the confirmation: amount, vendor and the account the money leaves.
    expect(
      await within(dialog).findByText(
        /Pay \$1,000\.00 to Acme Supplies from Operating account by check/,
      ),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Issue payment' }));

    expect(await screen.findByText('1042')).toBeInTheDocument();
  });

  it('shows a readable reason, not the raw code, when an issue fails', async () => {
    installApiStub([
      listRoute([pendingPayment()]),
      bankAccountsRoute(),
      {
        method: 'POST',
        path: '/v1/pending-payments/:pendingPaymentId/issue',
        reply: () => ({
          status: 200,
          body: {
            pendingPaymentId: PENDING_PAYMENT_ID,
            status: 'failed',
            paymentId: null,
            checkNumber: null,
            error: 'inactive_bank_account',
          },
        }),
      },
    ]);
    const user = userEvent.setup();
    renderWithQueryClient(<DisbursementsScreen />);

    await user.click(await screen.findByRole('button', { name: 'Issue' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Issue payment' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      "The payment wasn't sent. Reason: inactive bank account.",
    );
    expect(within(dialog).queryByText('inactive_bank_account')).not.toBeInTheDocument();
  });

  it('cancels only after confirming, naming the amount and vendor', async () => {
    const stub = installApiStub([
      listRoute([pendingPayment()]),
      {
        method: 'POST',
        path: '/v1/pending-payments/:pendingPaymentId/cancel',
        reply: () => ({ status: 200, body: pendingPayment({ status: 'cancelled' }) }),
      },
    ]);
    const user = userEvent.setup();
    renderWithQueryClient(<DisbursementsScreen />);

    await user.click(await screen.findByRole('button', { name: /More actions for the payment/ }));
    await user.click(await screen.findByRole('menuitem', { name: 'Cancel payment' }));

    const dialog = await screen.findByRole('dialog', { name: 'Cancel this payment?' });
    expect(dialog).toHaveTextContent('Cancel the $1,000.00 payment to Acme Supplies?');
    expect(stub.calls.some((call) => call.method === 'POST')).toBe(false);

    await user.click(within(dialog).getByRole('button', { name: 'Cancel payment' }));

    await waitFor(() => {
      expect(stub.calls.some((call) => call.method === 'POST')).toBe(true);
    });
    const cancel = stub.calls.find((call) => call.method === 'POST');
    expect(cancel?.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('batch issue states the total, vendor count and bank account before issuing', async () => {
    const stub = installApiStub([
      listRoute([pendingPayment()]),
      bankAccountsRoute(),
      {
        method: 'POST',
        path: '/v1/disbursements/issue',
        reply: () => ({
          status: 200,
          body: {
            outcomes: [
              {
                pendingPaymentId: PENDING_PAYMENT_ID,
                status: 'issued',
                paymentId: null,
                checkNumber: '1043',
                error: null,
              },
            ],
          },
        }),
      },
    ]);
    const user = userEvent.setup();
    renderWithQueryClient(<DisbursementsScreen />);

    await user.click(await screen.findByRole('checkbox', { name: /Select the payment to/ }));
    await user.click(screen.getByRole('button', { name: 'Issue 1 selected' }));

    const dialog = await screen.findByRole('dialog');
    expect(
      await within(dialog).findByText(/Pay \$1,000\.00 to 1 vendor from Operating account/),
    ).toBeInTheDocument();
    expect(stub.calls.some((call) => call.method === 'POST')).toBe(false);
    await user.click(within(dialog).getByRole('button', { name: 'Issue 1 payment' }));

    expect(await within(dialog).findByText(/check #1043/)).toBeInTheDocument();
  });

  it('points an empty queue at Pay bills', async () => {
    installApiStub([listRoute([])]);
    renderWithQueryClient(<DisbursementsScreen />);

    expect(await screen.findByRole('heading', { name: 'No payments waiting' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to Pay bills' })).toHaveAttribute(
      'href',
      '/pay-bills',
    );
  });
});
