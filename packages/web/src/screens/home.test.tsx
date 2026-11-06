import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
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
  it('renders attention cards from the summary endpoints, each linking to its screen', async () => {
    serve({
      '/v1/invoices/summary': SUMMARY,
      '/v1/bills/summary': { ...SUMMARY, overdueCount: 0, totalOverdue: '0', openCount: 1 },
      '/v1/pending-payments': { pendingPayments: [{}, {}, {}] },
      '/v1/statement-lines/summary': { unmatchedCount: 7, byBankAccount: [] },
      '/v1/agent-proposals': { items: [{}], nextCursor: null },
    });
    renderHome([
      'invoices.read',
      'bills.read',
      'pending_payments.read',
      'banking.read',
      'agents.review',
    ]);

    expect(await screen.findByText('$1,500.00 overdue, of $4,200.00 owed to you.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Review invoices' })).toHaveAttribute('href', '/sales');
    expect(await screen.findByText(/None overdue\. \$4,200\.00 you owe\./)).toBeVisible();
    expect(
      await screen.findByText('3 payments built and ready for someone to issue.'),
    ).toBeVisible();
    expect(await screen.findByText('7 lines from your bank still need matching.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Match transactions' })).toHaveAttribute(
      'href',
      '/banking/match',
    );
    expect(await screen.findByText(/waiting for your decision/)).toBeVisible();
  });

  it('hides a card the caller cannot read, and never asks for its data', async () => {
    const seen = serve({ '/v1/invoices/summary': SUMMARY });
    renderHome(['invoices.read']);

    expect(await screen.findByRole('region', { name: 'Overdue invoices' })).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Bills to pay' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('region', { name: 'Agent proposals to review' }),
    ).not.toBeInTheDocument();
    expect(seen).not.toContain('/v1/bills/summary');
    expect(seen).not.toContain('/v1/agent-proposals');
    expect(seen).not.toContain('/v1/statement-lines/summary');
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
