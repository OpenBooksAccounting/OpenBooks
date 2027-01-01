import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ToastProvider, Toaster } from '../../components';
import { installApiStub, renderWithQueryClient } from '../pay-bills/test-support';
import type { ApiStub } from '../pay-bills/test-support';

// After the stub server has replaced `fetch`, which the API client captures on import.
const { CreditNotesTab } = await import('./credit-notes-tab');

const viewport = vi.hoisted(() => ({ compact: false }));
vi.mock('../../lib/use-viewport', () => ({ useIsCompact: () => viewport.compact }));

const ACME = 'contact-acme';

function credit(id: string, status: string, outstanding: string): Record<string, unknown> {
  return {
    id,
    contactId: ACME,
    documentNumber: status === 'draft' ? null : id,
    reference: null,
    issueDate: '2026-12-01',
    status,
    totals: { net: '10000', tax: '0', gross: '10000' },
    settlement: { allocated: '0', outstanding },
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };
}

function open(
  items: readonly Record<string, unknown>[],
  { url = '/sales?tab=credits', nextCursor = null as string | null } = {},
): ApiStub {
  const ok = (body: unknown) => () => ({ status: 200, body });
  const stub = installApiStub([
    {
      method: 'GET',
      path: '/v1/auth/me',
      reply: ok({
        user: { id: 'u', email: 'pat@example.test', displayName: 'Pat' },
        activeOrgId: 'o',
        permissions: ['invoices.read', 'credit_notes.read', 'credit_notes.write'],
        memberships: [],
      }),
    },
    {
      method: 'GET',
      path: '/v1/contacts',
      reply: ok({
        items: [{ id: ACME, displayName: 'Acme', isCustomer: true, isActive: true, code: null }],
        nextCursor: null,
      }),
    },
    { method: 'GET', path: '/v1/accounts', reply: ok({ items: [], nextCursor: null }) },
    { method: 'GET', path: '/v1/tax-rates', reply: ok({ items: [], nextCursor: null }) },
    {
      method: 'GET',
      path: '/v1/credit-notes',
      reply: ({ query }) => ({
        status: 200,
        body:
          query.get('cursor') === null
            ? { items, nextCursor }
            : { items: [credit('CN-9', 'paid', '0')], nextCursor: null },
      }),
    },
    {
      method: 'GET',
      path: '/v1/credit-notes/:id',
      reply: ok({ ...credit('CN-1', 'approved', '10000'), lines: [] }),
    },
    { method: 'GET', path: '/v1/invoices', reply: ok({ items: [], nextCursor: null }) },
  ]);
  renderWithQueryClient(
    <ToastProvider>
      <CreditNotesTab />
      <Toaster />
    </ToastProvider>,
    url,
  );
  return stub;
}

beforeEach(() => {
  viewport.compact = false;
});

describe('the credit notes tab', () => {
  it('offers to use only a credit that is approved and has something left', async () => {
    open([
      credit('CN-1', 'approved', '10000'),
      credit('CN-2', 'paid', '0'),
      credit('CN-3', 'draft', '10000'),
    ]);

    expect(await screen.findByText('Credit #CN-1')).toBeInTheDocument();
    expect(screen.getByText('Open')).toBeInTheDocument();
    expect(screen.getByText('Applied')).toBeInTheDocument();
    expect(
      await screen.findAllByRole('button', { name: 'Use the credit for Acme on an invoice' }),
    ).toHaveLength(1);
  });

  it('opens the apply dialog from the row', async () => {
    const user = userEvent.setup();
    open([credit('CN-1', 'approved', '10000')]);

    await user.click(
      await screen.findByRole('button', { name: 'Use the credit for Acme on an invoice' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Apply this credit to invoices' });
    expect(within(dialog).getByText(/\$100\.00/)).toBeInTheDocument();
  });

  it('sends the filters from the URL and offers to clear them when nothing matches', async () => {
    const user = userEvent.setup();
    const stub = open([], { url: `/sales?tab=credits&customer=${ACME}&status=approved` });

    await user.click(await screen.findByRole('button', { name: 'Clear filters' }));
    const first = new URLSearchParams(
      stub.calls.find((call) => call.path === '/v1/credit-notes')?.query,
    );
    expect(first.get('contactId')).toBe(ACME);
    expect(first.get('status')).toBe('approved');
    await waitFor(() => {
      expect(stub.calls.filter((call) => call.path === '/v1/credit-notes')).toHaveLength(2);
    });
  });

  it('loads the next page', async () => {
    const user = userEvent.setup();
    viewport.compact = true;
    open([credit('CN-1', 'approved', '10000')], { nextCursor: 'next' });

    await user.click(await screen.findByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('Credit #CN-9')).toBeInTheDocument();
  });
});
