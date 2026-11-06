import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { StubRoute } from '../budgets/test-support';
import { installApiStub, renderWithQueryClient } from '../budgets/test-support';

/**
 * The screen-level behaviour of the chart: a destructive row action asks first (DS-F3), says
 * so when it is done (DS-F1), and the starter-chart offer exists only while the chart is
 * empty (DS-P5).
 */
const { AccountsScreen } = await import('../accounts');

const BANK = {
  id: '2f9d4a54-1c7e-4a0d-9f3f-1a8d0f6b2c11',
  code: '1000',
  name: 'Operating bank account',
  type: 'asset',
  normalBalance: 'debit',
  parentAccountId: null,
  description: null,
  cashBasisRole: 'cash',
  isActive: true,
  createdAt: '2026-01-04T09:00:00.000Z',
  updatedAt: '2026-01-04T09:00:00.000Z',
};

function listRoute(items: readonly Record<string, unknown>[]): StubRoute {
  return {
    method: 'GET',
    path: '/v1/accounts',
    reply: () => ({ status: 200, body: { items, nextCursor: null } }),
  };
}

describe('AccountsScreen', () => {
  it('offers a starter chart while the chart is empty', async () => {
    installApiStub([listRoute([])]);
    renderWithQueryClient(<AccountsScreen />);
    expect(
      await screen.findByRole('button', { name: 'Apply a starter chart' }),
    ).toBeInTheDocument();
  });

  it('does not offer a starter chart once accounts exist', async () => {
    installApiStub([listRoute([BANK])]);
    renderWithQueryClient(<AccountsScreen />);
    expect(await screen.findByText('Operating bank account')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Apply a starter chart' })).toBeNull();
  });

  it('confirms before deactivating, and only then calls the server', async () => {
    const stub = installApiStub([
      listRoute([BANK]),
      {
        method: 'POST',
        path: '/v1/accounts/:accountId/deactivate',
        reply: () => ({ status: 200, body: { ...BANK, isActive: false } }),
      },
    ]);
    const user = userEvent.setup();
    renderWithQueryClient(<AccountsScreen />);

    await screen.findByText('Operating bank account');
    await user.click(
      screen.getByRole('button', { name: 'More actions for Operating bank account' }),
    );
    await user.click(await screen.findByRole('menuitem', { name: 'Deactivate' }));

    const dialog = await screen.findByRole('dialog', { name: 'Deactivate 1000?' });
    expect(stub.calls.filter((call) => call.method === 'POST')).toHaveLength(0);

    await user.click(within(dialog).getByRole('button', { name: 'Deactivate' }));
    await waitFor(() => {
      expect(stub.calls.filter((call) => call.method === 'POST')).toHaveLength(1);
    });
    expect(await screen.findByText('Deactivated 1000 Operating bank account')).toBeInTheDocument();
  });
});
