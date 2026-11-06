import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The banking section's routing, and the one bug it exists to prevent.
 *
 * The tabs are `NavLink`s and this wrapper mounts under the `/banking/*` splat, so a
 * relative `to` would resolve against the current URL and append — clicking Import from
 * `/banking/match` would land on `/banking/match/import`, which no child route matches, so
 * the `*` catch-all would redirect again and the URL would grow without bound (an OOM the
 * E2E caught). Absolute paths resolve the same from every sub-route; this test clicks a tab
 * from a sub-route and asserts the path is replaced, not appended.
 *
 * Only `fetch` is stubbed — a catch-all empty response so the mounted sub-screen's own
 * queries resolve to nothing rather than erroring; the assertion is on the URL, not content.
 */
const { fetchMock } = vi.hoisted(() => {
  vi.stubEnv('VITE_API_BASE_URL', 'http://openbooks.test');
  const fetchMock = vi.fn<(request: Request) => Promise<Response>>();
  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock };
});

import type { ReactElement } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

import { createQueryClient } from '../../query/client';
import { BankingScreen } from '.';

function page(items: readonly unknown[]): Response {
  return new Response(JSON.stringify({ items, nextCursor: null }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

function empty(): Response {
  return page([]);
}

const ACC_A = '11111111-1111-4111-8111-111111111111';
const ACC_B = '22222222-2222-4222-8222-222222222222';

function bankAccount(id: string, name: string): Record<string, unknown> {
  return {
    id,
    accountId: '33333333-3333-4333-8333-333333333333',
    externalAccountId: null,
    feedSource: 'file',
    institutionName: null,
    isActive: true,
    name,
    createdAt: '2026-01-05T09:00:00.000Z',
    updatedAt: '2026-01-05T09:00:00.000Z',
  };
}

/** Bank accounts get these rows; every other collection is empty. */
function withAccounts(...rows: Record<string, unknown>[]): void {
  fetchMock.mockImplementation((request) =>
    Promise.resolve(new URL(request.url).pathname === '/v1/bank-accounts' ? page(rows) : empty()),
  );
}

function CurrentPath(): ReactElement {
  return <output data-testid="path">{useLocation().pathname}</output>;
}

function renderAt(path: string): void {
  render(
    <QueryClientProvider client={createQueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <CurrentPath />
        <Routes>
          <Route path="/banking/*" element={<BankingScreen />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('the banking section routing', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockImplementation(() => Promise.resolve(empty()));
  });

  it('clicking a tab replaces the sub-route, it does not append to it', async () => {
    renderAt('/banking/match');
    expect(screen.getByTestId('path')).toHaveTextContent('/banking/match');

    await userEvent.click(await screen.findByRole('link', { name: 'Import' }));

    // The bug produced `/banking/match/import`; the fix lands exactly on `/banking/import`.
    expect(screen.getByTestId('path')).toHaveTextContent('/banking/import');
  });

  it('an unknown sub-route redirects to match, without looping', async () => {
    withAccounts(bankAccount(ACC_A, 'Checking'));
    renderAt('/banking/nonsense');
    await waitFor(() => {
      expect(screen.getByTestId('path')).toHaveTextContent('/banking/match');
    });
  });
});

describe('the banking section with no bank account (W-18)', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockImplementation(() => Promise.resolve(empty()));
  });

  it('lands on Accounts instead of an empty Match picker', async () => {
    renderAt('/banking');
    await waitFor(() => {
      expect(screen.getByTestId('path')).toHaveTextContent('/banking/accounts');
    });
  });

  it('Match, Import and Reconcile show an empty state that leads to adding an account', async () => {
    const user = userEvent.setup();
    renderAt('/banking/match');

    expect(
      await screen.findByRole('heading', { name: 'Add a bank account first' }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Add a bank account' }));
    expect(screen.getByTestId('path')).toHaveTextContent('/banking/accounts');
  });
});

describe('the shared bank-account selection (B-5)', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    window.localStorage.clear();
  });

  it('auto-selects a lone account and carries it in the tab links', async () => {
    withAccounts(bankAccount(ACC_A, 'Checking'));
    renderAt('/banking/reconcile');

    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Import' })).toHaveAttribute(
        'href',
        `/banking/import?account=${ACC_A}`,
      );
    });
  });

  it('a valid ?account= param wins over the remembered account', async () => {
    window.localStorage.setItem('openbooks.banking.selectedAccount', ACC_A);
    withAccounts(bankAccount(ACC_A, 'Checking'), bankAccount(ACC_B, 'Savings'));
    renderAt(`/banking/reconcile?account=${ACC_B}`);

    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Import' })).toHaveAttribute(
        'href',
        `/banking/import?account=${ACC_B}`,
      );
    });
  });

  it('remembers the last choice when there are several accounts and no param', async () => {
    window.localStorage.setItem('openbooks.banking.selectedAccount', ACC_B);
    withAccounts(bankAccount(ACC_A, 'Checking'), bankAccount(ACC_B, 'Savings'));
    renderAt('/banking/reconcile');

    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Match' })).toHaveAttribute(
        'href',
        `/banking/match?account=${ACC_B}`,
      );
    });
  });

  it('selects nothing when several accounts exist and none was chosen or remembered', async () => {
    withAccounts(bankAccount(ACC_A, 'Checking'), bankAccount(ACC_B, 'Savings'));
    renderAt('/banking/reconcile');

    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Import' })).toHaveAttribute(
        'href',
        '/banking/import',
      );
    });
  });

  it('ignores a ?account= param that names no active account', async () => {
    withAccounts(bankAccount(ACC_A, 'Checking'), bankAccount(ACC_B, 'Savings'));
    renderAt('/banking/reconcile?account=99999999-9999-4999-8999-999999999999');

    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Import' })).toHaveAttribute(
        'href',
        '/banking/import',
      );
    });
  });
});
