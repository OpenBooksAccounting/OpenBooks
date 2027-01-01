import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { CallerIdentity } from '../auth/identity';
import { createQueryClient } from '../query/client';
import { HomeScreen } from './home';

vi.mock('../env', () => ({ API_BASE_URL: 'http://localhost' }));

const fetchMock = vi.hoisted(() => {
  const mock = vi.fn<typeof fetch>();
  globalThis.fetch = mock;
  return mock;
});

const ORG = '00000000-0000-4000-8000-0000000000a1';

function identity(permissions: readonly string[]): CallerIdentity {
  return {
    user: { id: 'u-1', email: 'ian@example.test', displayName: 'Ian' },
    activeOrgId: ORG,
    permissions: [...permissions],
    memberships: [],
  };
}

const SUMMARY = {
  asOf: '2026-11-06',
  openCount: 4,
  overdueCount: 2,
  paidLast30Days: '0',
  totalOverdue: '150000',
  totalUnpaid: '420000',
};

const MONTHLY = '/v1/reports/profit-and-loss/monthly';

const MONTHS = {
  asOf: '2026-11-06',
  basis: 'accrual',
  months: [
    {
      from: '2026-09-01',
      to: '2026-09-30',
      revenue: '1154000',
      expenses: '850350',
      netIncome: '303650',
    },
    {
      from: '2026-10-01',
      to: '2026-10-31',
      revenue: '685000',
      expenses: '469942',
      netIncome: '215058',
    },
    { from: '2026-11-01', to: '2026-11-06', revenue: '0', expenses: '12800', netIncome: '-12800' },
  ],
};

const PROJECTION = {
  asOf: '2026-11-06',
  granularity: 'weekly',
  openingCash: '3451100',
  includesRecurringCommitments: false,
  buckets: [
    {
      periodStart: '2026-11-07',
      periodEnd: '2026-11-13',
      expectedInflows: '559835',
      expectedOutflows: '0',
      netChange: '559835',
      projectedClosingCash: '4010935',
    },
  ],
};

/** Every endpoint Home reads, for a caller who can read all of them. */
const FULL: Readonly<Record<string, unknown>> = {
  '/v1/invoices/summary': SUMMARY,
  '/v1/bills/summary': { ...SUMMARY, overdueCount: 0, totalOverdue: '0', openCount: 1 },
  '/v1/pending-payments': { pendingPayments: [{}, {}, {}] },
  '/v1/statement-lines/summary': { unmatchedCount: 7, byBankAccount: [] },
  '/v1/journal-drafts': { items: [], nextCursor: null },
  '/v1/bills/captures': { items: [{}], nextCursor: null },
  [MONTHLY]: MONTHS,
  '/v1/reports/cash-flow-projection': PROJECTION,
  '/v1/reports/aging': {
    totals: {
      current: '686000',
      days1To30: '531000',
      days31To60: '210000',
      days61To90: '0',
      days90Plus: '0',
      total: '1427000',
    },
  },
};

const OWNER = [
  'reports.read',
  'invoices.read',
  'bills.read',
  'pending_payments.read',
  'banking.read',
  'journals.read',
];

/** Answers by path so a test states which endpoints exist; anything else is a loud 500. */
function serve(routes: Readonly<Record<string, unknown>>): string[] {
  const seen: string[] = [];
  fetchMock.mockImplementation((input) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    seen.push(url.pathname);
    const body = routes[url.pathname];
    return Promise.resolve(
      body === undefined
        ? new Response('{}', { status: 500, headers: { 'content-type': 'application/json' } })
        : new Response(JSON.stringify(body), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
    );
  });
  return seen;
}

function renderHome(permissions: readonly string[]): void {
  render(
    <QueryClientProvider client={createQueryClient()}>
      <MemoryRouter>
        <HomeScreen identity={identity(permissions)} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  fetchMock.mockReset();
});

describe('Home', () => {
  it('shows the four figures, each linking to the work behind it', async () => {
    serve(FULL);
    renderHome(OWNER);

    const cash = within(await screen.findByRole('region', { name: 'Cash in the bank' }));
    expect(await cash.findByText('$34,511.00')).toBeVisible();
    expect(await cash.findByRole('link', { name: '7 bank lines to match' })).toHaveAttribute(
      'href',
      '/banking/match',
    );

    const owed = within(screen.getByRole('region', { name: 'Owed to you' }));
    expect(await owed.findByText('$4,200.00')).toBeVisible();
    expect(owed.getByText('$1,500.00 late')).toBeVisible();
    expect(owed.getByRole('link', { name: '2 overdue invoices' })).toHaveAttribute(
      'href',
      '/sales?state=overdue',
    );

    const owe = within(screen.getByRole('region', { name: 'You owe' }));
    expect(await owe.findByText('Nothing late')).toBeVisible();
    expect(owe.getByRole('link', { name: '1 bill to pay' })).toHaveAttribute(
      'href',
      '/purchases?state=open',
    );

    // The last complete month, not the one in progress.
    const net = within(await screen.findByRole('region', { name: 'Net income, October' }));
    expect(net.getByText('$2,150.58')).toBeVisible();
    expect(net.getByText('September was $3,036.50')).toBeVisible();
    expect(net.getByRole('link', { name: 'Open profit and loss' })).toHaveAttribute(
      'href',
      '/reports?preset=last-month',
    );
  });

  it('draws the three charts with their data readable as text', async () => {
    serve(FULL);
    renderHome(OWNER);

    const income = within(await screen.findByRole('region', { name: 'Income and expenses' }));
    // 3,036.50 + 2,150.58 - 128.00, added here because no endpoint returns the sum.
    expect(await income.findByText('$5,059.08')).toBeVisible();
    expect(income.getByRole('link', { name: 'Open profit and loss' })).toHaveAttribute(
      'href',
      '/reports?preset=custom&from=2026-09-01&to=2026-11-06',
    );
    const table = within(income.getByRole('table', { name: 'Income and expenses by month' }));
    expect(
      table.getByRole('row', { name: /November 2026 so far.*Expenses: \$128\.00/ }),
    ).toBeVisible();

    const projected = within(screen.getByRole('region', { name: 'Projected cash' }));
    expect(await projected.findByText('$40,109.35')).toBeVisible();
    expect(
      await projected.findByText(/including the \$7,410\.00 your customers are late on/),
    ).toBeVisible();

    const ages = within(screen.getByRole('region', { name: 'Who owes you, by age' }));
    expect(await ages.findByText('$7,410.00 is late')).toBeVisible();
    expect(ages.getByRole('link', { name: 'Open aging' })).toHaveAttribute(
      'href',
      '/reports?report=aging',
    );
  });

  it('links a cash-basis organization to the cash-basis report', async () => {
    serve({ ...FULL, [MONTHLY]: { ...MONTHS, basis: 'cash' } });
    renderHome(OWNER);
    const net = within(await screen.findByRole('region', { name: 'Net income, October' }));
    expect(net.getByRole('link')).toHaveAttribute('href', '/reports?preset=last-month&basis=cash');
  });

  it('lists under "Needs attention" only what is waiting and has no card of its own', async () => {
    serve(FULL);
    renderHome(OWNER);

    const waiting = within(await screen.findByRole('region', { name: 'Needs attention' }));
    expect(await waiting.findByText('Payments waiting to be issued')).toBeVisible();
    expect(await waiting.findByText('Scanned bills to check')).toBeVisible();
    expect(waiting.getByRole('link', { name: 'Open payments' })).toHaveAttribute(
      'href',
      '/purchases?tab=payments',
    );
    expect(waiting.getByRole('link', { name: 'Check scanned bills' })).toHaveAttribute(
      'href',
      '/purchases?tab=capture',
    );
    // No drafts in the fixture, and the rest is on the cards above.
    expect(waiting.queryByText('Journal entries not posted')).not.toBeInTheDocument();
    expect(waiting.queryByText(/overdue/i)).not.toBeInTheDocument();
    expect(waiting.queryByText('Bank lines to match')).not.toBeInTheDocument();
  });

  it('counts a draft once, and sends a reviewer to the review screen', async () => {
    const seen = serve({ '/v1/journal-drafts': { items: [{}, {}], nextCursor: 'more' } });
    renderHome(['journals.read', 'agents.review']);

    expect(await screen.findByText('2+')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Review entries' })).toHaveAttribute(
      'href',
      '/agent-proposals',
    );
    expect(seen).not.toContain('/v1/agent-proposals');
  });

  it('says so in words when a new organization has nothing to plot', async () => {
    const zero = (from: string, to: string) => ({
      from,
      to,
      revenue: '0',
      expenses: '0',
      netIncome: '0',
    });
    serve({
      ...FULL,
      [MONTHLY]: {
        ...MONTHS,
        months: [zero('2026-10-01', '2026-10-31'), zero('2026-11-01', '2026-11-06')],
      },
      '/v1/reports/cash-flow-projection': {
        ...PROJECTION,
        openingCash: '0',
        buckets: [{ ...PROJECTION.buckets[0], projectedClosingCash: '0' }],
      },
      '/v1/reports/aging': {
        totals: {
          current: '0',
          days1To30: '0',
          days31To60: '0',
          days61To90: '0',
          days90Plus: '0',
          total: '0',
        },
      },
    });
    renderHome(['reports.read']);

    expect(
      await screen.findByText(/No income or expenses recorded since Oct 1, 2026/),
    ).toBeVisible();
    expect(await screen.findByText(/No cash or open invoices and bills to project/)).toBeVisible();
    expect(await screen.findByText('Nobody owes you anything right now.')).toBeVisible();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('hides what the caller cannot read, and never asks for its data', async () => {
    const seen = serve({ '/v1/invoices/summary': SUMMARY });
    renderHome(['invoices.read']);

    expect(await screen.findByRole('region', { name: 'Owed to you' })).toBeVisible();
    for (const name of ['You owe', 'Cash in the bank', 'Income and expenses', 'Needs attention']) {
      expect(screen.queryByRole('region', { name })).not.toBeInTheDocument();
    }
    expect(await screen.findByText('$4,200.00')).toBeVisible();
    expect(new Set(seen)).toEqual(new Set(['/v1/invoices/summary']));
  });

  it('keeps bank lines visible for someone who can match but not see reports', async () => {
    serve({ '/v1/statement-lines/summary': { unmatchedCount: 7, byBankAccount: [] } });
    renderHome(['banking.read']);
    expect(await screen.findByText('Bank lines to match')).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Cash in the bank' })).not.toBeInTheDocument();
  });

  it('shows an empty state, not blank space, when nothing is readable', () => {
    serve({});
    renderHome([]);
    expect(screen.getByRole('heading', { name: 'Home' })).toBeVisible();
    expect(screen.getByText('Nothing to show here yet')).toBeVisible();
  });

  it('offers quick actions only for what the caller can write', () => {
    serve({ '/v1/invoices/summary': SUMMARY });
    renderHome(['invoices.read', 'invoices.write']);
    expect(screen.getByRole('link', { name: 'New invoice' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'New bill' })).not.toBeInTheDocument();
  });

  it('shows the first-run checklist until the required steps are done', async () => {
    serve({
      '/v1/branding': { displayName: 'Acme', addressLine1: null, email: null },
      '/v1/accounts': { items: [{}], nextCursor: null },
      '/v1/fiscal-periods': { periods: [] },
      '/v1/bank-accounts': { items: [], nextCursor: null },
    });
    renderHome([
      'branding.read',
      'accounts.read',
      'periods.read',
      'banking.read',
      'accounts.write',
    ]);

    expect(await screen.findByRole('heading', { name: 'Finish setting up' })).toBeVisible();
    expect(screen.getByText('1 of 4 steps done.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Create your fiscal periods' })).toHaveAttribute(
      'href',
      '/settings#fiscal-periods',
    );
    expect(screen.getByRole('link', { name: 'Add a bank account' })).toHaveAttribute(
      'href',
      '/banking/accounts',
    );
    expect(
      screen.getByRole('link', { name: 'Bring your books over from QuickBooks' }),
    ).toHaveAttribute('href', '/quickbooks-import');
    // The finished step is no longer a link.
    expect(
      screen.queryByRole('link', { name: 'Set up your chart of accounts' }),
    ).not.toBeInTheDocument();
  });

  it('omits the checklist once everything is set up', async () => {
    const seen = serve({
      '/v1/branding': { displayName: 'Acme', addressLine1: '1 Main St', email: null },
      '/v1/accounts': { items: [{}], nextCursor: null },
      '/v1/fiscal-periods': { periods: [{}] },
      '/v1/bank-accounts': { items: [{}], nextCursor: null },
    });
    renderHome(['branding.read', 'accounts.read', 'periods.read', 'banking.read']);

    await vi.waitFor(() => {
      expect(seen).toContain('/v1/bank-accounts');
    });
    expect(screen.queryByRole('heading', { name: 'Finish setting up' })).not.toBeInTheDocument();
  });
});
