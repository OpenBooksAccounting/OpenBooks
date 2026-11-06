import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { fetchMock } = vi.hoisted(() => {
  vi.stubEnv('VITE_API_BASE_URL', 'http://openbooks.test');
  const fetchMock = vi.fn<(request: Request) => Promise<Response>>();
  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock };
});

import type { ReactElement } from 'react';
import { MemoryRouter, useLocation } from 'react-router-dom';

import { createQueryClient } from '../../query/client';
import {
  BankAccountSelectionProvider,
  resolveSelectedId,
  useSelectedBankAccount,
} from './bank-account-selection';
import type { BankAccount } from './bank-account-selection';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const STORAGE_KEY = 'openbooks.banking.selectedAccount';

function row(id: string, name: string): BankAccount {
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

function serve(...rows: BankAccount[]): void {
  fetchMock.mockImplementation(() =>
    Promise.resolve(
      new Response(JSON.stringify({ items: rows, nextCursor: null }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    ),
  );
}

function Probe(): ReactElement {
  const { selectedId, selected, setSelectedId, accounts, isLoading } = useSelectedBankAccount();
  const location = useLocation();
  return (
    <div>
      <output data-testid="id">{selectedId ?? 'none'}</output>
      <output data-testid="name">{selected?.name ?? 'none'}</output>
      <output data-testid="count">{isLoading ? 'loading' : String(accounts.length)}</output>
      <output data-testid="search">{location.search}</output>
      <button
        type="button"
        onClick={() => {
          setSelectedId(B);
        }}
      >
        choose B
      </button>
    </div>
  );
}

function renderAt(search: string): void {
  render(
    <QueryClientProvider client={createQueryClient()}>
      <MemoryRouter initialEntries={[`/banking/match${search}`]}>
        <BankAccountSelectionProvider>
          <Probe />
        </BankAccountSelectionProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  fetchMock.mockReset();
  window.localStorage.clear();
});

describe('useSelectedBankAccount', () => {
  it('auto-selects the only active account', async () => {
    serve(row(A, 'Checking'));
    renderAt('');
    await waitFor(() => {
      expect(screen.getByTestId('id')).toHaveTextContent(A);
    });
    expect(screen.getByTestId('name')).toHaveTextContent('Checking');
  });

  it('selects nothing when there are several accounts and no param or memory', async () => {
    serve(row(A, 'Checking'), row(B, 'Savings'));
    renderAt('');
    await waitFor(() => {
      expect(screen.getByTestId('count')).toHaveTextContent('2');
    });
    expect(screen.getByTestId('id')).toHaveTextContent('none');
  });

  it('lets the ?account= param win over the remembered choice', async () => {
    window.localStorage.setItem(STORAGE_KEY, A);
    serve(row(A, 'Checking'), row(B, 'Savings'));
    renderAt(`?account=${B}`);
    await waitFor(() => {
      expect(screen.getByTestId('count')).toHaveTextContent('2');
    });
    expect(screen.getByTestId('id')).toHaveTextContent(B);
  });

  it('writes the choice to the URL and remembers it', async () => {
    const user = userEvent.setup();
    serve(row(A, 'Checking'), row(B, 'Savings'));
    renderAt('');
    await waitFor(() => {
      expect(screen.getByTestId('count')).toHaveTextContent('2');
    });

    await user.click(screen.getByRole('button', { name: 'choose B' }));

    expect(screen.getByTestId('search')).toHaveTextContent(`?account=${B}`);
    expect(screen.getByTestId('id')).toHaveTextContent(B);
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(B);
  });
});

describe('resolveSelectedId', () => {
  const accounts = [row(A, 'Checking'), row(B, 'Savings')];

  it('trusts an explicit param until the list has loaded', () => {
    expect(resolveSelectedId([], false, B, null)).toBe(B);
  });

  it('ignores a param and a memory that name no active account', () => {
    expect(resolveSelectedId(accounts, true, 'gone', 'also-gone')).toBeNull();
  });

  it('prefers the param, then the memory, then a lone account', () => {
    expect(resolveSelectedId(accounts, true, A, B)).toBe(A);
    expect(resolveSelectedId(accounts, true, null, B)).toBe(B);
    expect(resolveSelectedId([row(A, 'Checking')], true, null, null)).toBe(A);
  });
});
