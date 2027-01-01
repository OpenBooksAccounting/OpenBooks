import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { EVERYTHING, account, get, me, show } from './test-support';
import type { ApiStub } from '../pay-bills/test-support';
import type { CustomerAccount } from './queries';

// After the stub server has replaced `fetch`, which the API client captures on import.
const { CustomersScreen } = await import('../customers');

const viewport = vi.hoisted(() => ({ compact: false }));
vi.mock('../../lib/use-viewport', () => ({ useIsCompact: () => viewport.compact }));

const SUMMARY = {
  asOf: '2027-01-01',
  buckets: [
    { bucket: 'current', amount: '5000', customers: 1 },
    { bucket: 'days1To30', amount: '100000', customers: 2 },
    { bucket: 'days31To60', amount: '0', customers: 0 },
    { bucket: 'days61To90', amount: '0', customers: 0 },
    { bucket: 'days90Plus', amount: '0', customers: 0 },
  ],
};

function open(
  rows: readonly CustomerAccount[],
  { url = '/customers', permissions = EVERYTHING, total = rows.length } = {},
): ApiStub {
  return show(<CustomersScreen />, url, [
    me(permissions),
    get('/v1/customers/summary', SUMMARY),
    get('/v1/customers', { items: rows, nextCursor: null, total }),
  ]);
}

const queries = (stub: ApiStub): URLSearchParams[] =>
  stub.calls
    .filter((call) => call.path === '/v1/customers')
    .map((call) => new URLSearchParams(call.query));

beforeEach(() => {
  viewport.compact = false;
});

describe('the customers list', () => {
  it('asks for the most overdue first, and for what the cards and headings choose', async () => {
    const user = userEvent.setup();
    const stub = open([account('Acme')]);
    await screen.findByRole('link', { name: 'Acme' });
    expect(Object.fromEntries(queries(stub)[0] ?? [])).toMatchObject({
      show: 'active',
      sort: 'overdue',
      order: 'desc',
    });

    const card = screen.getByRole('button', { name: /1–30 days late/ });
    expect(card).toHaveTextContent('$1,000.002 customers');
    await user.click(card);
    await waitFor(() => {
      expect(queries(stub).at(-1)?.get('age')).toBe('days1To30');
    });

    await user.click(screen.getByRole('button', { name: 'Customer' }));
    await waitFor(() => {
      expect(queries(stub).at(-1)?.get('sort')).toBe('name');
    });
  });

  it('can be picked and sent a statement only where something is owed', async () => {
    const user = userEvent.setup();
    open([
      account('Acme'),
      account('Zen', { owed: '5000' }),
      account('Idle', { owed: '0', isActive: false }),
    ]);
    await screen.findByRole('link', { name: 'Idle' });
    expect(screen.queryByRole('checkbox', { name: 'Select Idle' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Send a statement to Idle' })).toBeNull();
    expect(screen.getByText('Inactive')).toBeInTheDocument();

    await user.click(
      screen.getByRole('checkbox', { name: 'Select all customers on this page who owe you' }),
    );
    expect(screen.getByText(/2 customers selected/)).toHaveTextContent('$1,050.00 owed');

    await user.click(screen.getByRole('button', { name: 'Send 2 statements' }));
    const panel = await screen.findByRole('dialog', { name: 'Send statements' });
    expect(within(panel).getByRole('region', { name: 'Zen' })).toHaveTextContent('$50.00');
  });

  it('shows cards on a phone', async () => {
    viewport.compact = true;
    open([account('Acme')]);
    const list = await screen.findByRole('list', { name: 'Customers' });
    expect(
      within(list).getByRole('button', { name: 'Send a statement to Acme' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('offers to add the first customer', async () => {
    open([]);
    expect(await screen.findByText('No customers yet')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'New customer' })).toHaveLength(2);
  });

  it('sends someone who cannot read invoices to the contact list', async () => {
    open([], { permissions: ['contacts.read'] });
    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent('/contacts?role=customer');
    });
  });
});
