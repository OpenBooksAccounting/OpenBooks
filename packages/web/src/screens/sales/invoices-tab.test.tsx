import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ToastProvider, Toaster } from '../../components';
import { installApiStub, renderWithQueryClient } from '../pay-bills/test-support';
import type { ApiStub, StubRoute } from '../pay-bills/test-support';
import type { ReceivePanelProps } from '../receive/receive-panel';
import type { InvoiceRegisterRow } from './register-queries';

// After the stub server has replaced `fetch`, which the API client captures on import.
const { InvoicesTab } = await import('./invoices-tab');

/**
 * The invoices list and acting from it. The list's order and totals are the server's, so what
 * is held here is what gets asked for, and what is handed to the receive panel and the
 * reminder dialog. The panel and the reminder schedule have tests of their own.
 */
const viewport = vi.hoisted(() => ({ compact: false }));
vi.mock('../../lib/use-viewport', () => ({ useIsCompact: () => viewport.compact }));

const panel = vi.hoisted(() => ({ props: null as ReceivePanelProps | null }));
vi.mock('../receive/receive-panel', () => ({
  ReceivePanel: (props: ReceivePanelProps) => {
    panel.props = props;
    return (
      <button type="button" onClick={props.onReceived}>
        Panel received
      </button>
    );
  },
}));

vi.mock('./reminder-schedule', () => ({
  ReminderSchedule: ({ open }: { readonly open: boolean }) => (
    <p>{open ? 'Schedule open' : 'Schedule closed'}</p>
  ),
}));

const ACME = 'contact-acme';
const ZEN = 'contact-zen';
const EVERYTHING = [
  'invoices.read',
  'invoices.write',
  'invoices.send',
  'payments_received.read',
  'payments_received.write',
  'contacts.write',
];

function row(id: string, patch: Partial<InvoiceRegisterRow> = {}): InvoiceRegisterRow {
  return {
    id,
    documentNumber: id,
    reference: null,
    contactId: ACME,
    customerName: 'Acme',
    customerEmail: 'ap@acme.test',
    issueDate: '2026-12-01',
    dueDate: '2099-01-10',
    state: 'unpaid',
    gross: '100000',
    outstanding: '100000',
    lastRemindedAt: null,
    ...patch,
  };
}

const LATE = { state: 'overdue', dueDate: '2020-01-01' } as const;

interface Setup {
  readonly rows?: readonly InvoiceRegisterRow[];
  readonly total?: number;
  readonly nextCursor?: string | null;
  readonly permissions?: readonly string[];
  readonly url?: string;
  readonly contacts?: readonly unknown[];
}

function Location(): ReactElement {
  const { pathname, search } = useLocation();
  return <output data-testid="location">{`${pathname}${search}`}</output>;
}

const get = (path: string, body: unknown): StubRoute => ({
  method: 'GET',
  path,
  reply: () => ({ status: 200, body }),
});

function open({
  rows = [row('INV-1')],
  total = rows.length,
  nextCursor = null,
  permissions = EVERYTHING,
  url = '/sales',
  contacts = [{ id: ACME, displayName: 'Acme', isCustomer: true, isActive: true, code: null }],
}: Setup = {}): ApiStub {
  const stub = installApiStub([
    get('/v1/auth/me', {
      user: { id: 'u', email: 'pat@example.test', displayName: 'Pat' },
      activeOrgId: 'o',
      permissions,
      memberships: [],
    }),
    get('/v1/invoice-register', { items: rows, nextCursor, total }),
    get('/v1/invoices/summary', {
      asOf: '2027-01-01',
      totalUnpaid: '250000',
      openCount: 3,
      totalOverdue: '50000',
      overdueCount: 1,
      paidLast30Days: '70000',
    }),
    get('/v1/customer-payments', {
      items: [],
      nextCursor: null,
      total: 0,
      totalAmount: '0',
      hasVoided: false,
    }),
    get('/v1/contacts', { items: contacts, nextCursor: null }),
    get('/v1/accounts', { items: [], nextCursor: null }),
    get('/v1/tax-rates', { items: [], nextCursor: null }),
    {
      method: 'POST',
      path: '/v1/invoices',
      reply: () => ({ status: 201, body: { id: 'new-id' } }),
    },
    {
      method: 'POST',
      path: '/v1/invoices/:invoiceId/send',
      reply: () => ({ status: 200, body: { status: 'sent' } }),
    },
  ]);
  renderWithQueryClient(
    <ToastProvider>
      <InvoicesTab />
      <Location />
      <Toaster />
    </ToastProvider>,
    url,
  );
  return stub;
}

const registerQueries = (stub: ApiStub): URLSearchParams[] =>
  stub.calls
    .filter((call) => call.path === '/v1/invoice-register')
    .map((call) => new URLSearchParams(call.query));

beforeEach(() => {
  viewport.compact = false;
  panel.props = null;
});

describe('the invoices list', () => {
  it('asks the server to search, sort and page', async () => {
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

    await user.type(screen.getByLabelText('Search'), 'INV-2');
    await waitFor(() => {
      expect(registerQueries(stub).at(-1)?.get('q')).toBe('INV-2');
    });
    expect(registerQueries(stub).filter((query) => query.has('q'))).toHaveLength(1);
  });

  it('opens on the customer and state a link named', async () => {
    const stub = open({ url: `/sales?customer=${ACME}&state=open` });
    await screen.findByRole('link', { name: 'Acme' });
    const first = registerQueries(stub)[0];
    expect([first?.get('contactId'), first?.get('state')]).toEqual([ACME, 'open']);
  });

  it('turns a card into the filter it counts, and the received card into the payments', async () => {
    const user = userEvent.setup();
    const stub = open();
    await user.click(await screen.findByRole('button', { name: /^Overdue:/ }));
    await waitFor(() => {
      expect(registerQueries(stub).at(-1)?.get('state')).toBe('overdue');
    });
    await user.click(screen.getByRole('button', { name: /^Overdue:/ }));
    await waitFor(() => {
      expect(registerQueries(stub).at(-1)?.has('state')).toBe(false);
    });

    await user.click(screen.getByRole('button', { name: /Received, last 30 days/ }));
    expect(screen.getByTestId('location')).toHaveTextContent('/sales?tab=payments&dates=30');
  });

  it('opens the reminder schedule from its link', async () => {
    open({ url: '/sales?reminders=open' });
    expect(await screen.findByText('Schedule open')).toBeInTheDocument();
  });

  it('says how late a row is and when it was last chased', async () => {
    open({ rows: [row('INV-1', { ...LATE, lastRemindedAt: '2026-12-15T12:00:00.000Z' })] });
    expect(await screen.findByText(/days overdue$/)).toHaveClass('text-danger-text');
    expect(screen.getByText('Reminded Dec 15')).toBeInTheDocument();
    expect(screen.getByText('INV-1 · Issued Dec 1')).toBeInTheDocument();
  });

  it('offers to receive only where something is owed, and shows what a draft will be', async () => {
    open({
      rows: [
        row('OWED'),
        row('PAID', { state: 'paid', outstanding: '0' }),
        row('DRAFT', { state: 'draft', outstanding: '0', gross: '5500', documentNumber: null }),
      ],
    });
    await screen.findByText('OWED · Issued Dec 1');
    expect(screen.getAllByRole('button', { name: /^Receive payment for / })).toHaveLength(1);
    expect(screen.getAllByRole('checkbox', { name: /^Select .* for Acme/ })).toHaveLength(1);
    expect(screen.getByText('$55.00')).toBeInTheDocument();
  });

  it('offers nothing to someone who can only read', async () => {
    open({ permissions: ['invoices.read'] });
    await screen.findByText('INV-1 · Issued Dec 1');
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /^Receive payment for / })).toBeNull();
    });
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'New invoice' })).toBeNull();
  });

  it('shows cards on a phone with the same actions', async () => {
    viewport.compact = true;
    open();
    const list = await screen.findByRole('list', { name: 'Invoices' });
    expect(within(list).getByRole('button', { name: /^Receive payment/ })).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('sends someone with no customers to add one', async () => {
    const user = userEvent.setup();
    open({ contacts: [], rows: [] });
    expect(await screen.findByText('No customers yet')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New invoice' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'New customer' }));
    expect(screen.getByTestId('location')).toHaveTextContent('/customers');
  });

  it('asks who the invoice is for, then opens the new draft', async () => {
    const user = userEvent.setup();
    const stub = open();
    const button = await screen.findByRole('button', { name: 'New invoice' });
    await waitFor(() => {
      expect(button).toBeEnabled();
    });
    await user.click(button);
    // The customer is a visible choice (S-4): the lone one is pre-picked, to be confirmed.
    const dialog = await screen.findByRole('dialog', { name: 'New invoice' });
    expect(within(dialog).getByRole('combobox')).toHaveValue('Acme');
    await user.click(within(dialog).getByRole('button', { name: 'Create invoice' }));

    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent('/sales/invoices/new-id');
    });
    const [create] = stub.calls.filter((call) => call.method === 'POST');
    // The tax mode decides what a unit price means, so it cannot be filled in later.
    expect(create?.body).toMatchObject({ contactId: ACME, taxMode: 'exclusive' });
    expect(create?.idempotencyKey).toBeTruthy();
  });
});

describe('acting on several invoices', () => {
  const three = [
    row('INV-1', LATE),
    row('INV-2', { outstanding: '60000' }),
    row('Z-9', { contactId: ZEN, customerName: 'Zenith', outstanding: '5000' }),
  ];

  it('receives for what is picked, and drops the selection once received', async () => {
    const user = userEvent.setup();
    open({ rows: three });
    await user.click(
      await screen.findByRole('checkbox', { name: 'Select all unpaid invoices on this page' }),
    );
    expect(screen.getByText(/3 invoices selected from 2 customers/)).toHaveTextContent('$1,650.00');
    // One primary per view: the header's button steps back.
    expect(screen.getByRole('button', { name: 'New invoice' })).not.toHaveClass('bg-accent');

    await user.click(screen.getByRole('button', { name: 'Receive payment' }));
    expect(panel.props?.start).toMatchObject({
      kind: 'invoices',
      invoices: [
        { invoiceId: 'INV-1', contactId: ACME, outstanding: '100000' },
        { invoiceId: 'INV-2', outstanding: '60000' },
        { invoiceId: 'Z-9', customerName: 'Zenith' },
      ],
    });

    await user.click(screen.getByRole('button', { name: 'Panel received' }));
    expect(screen.queryByText(/invoices selected/)).toBeNull();
  });

  it('reminds only the overdue ones, and drops the selection once sent', async () => {
    const user = userEvent.setup();
    const stub = open({ rows: three });
    await user.click(
      await screen.findByRole('checkbox', { name: 'Select all unpaid invoices on this page' }),
    );
    await user.click(screen.getByRole('button', { name: 'Remind 1 overdue' }));

    const dialog = await screen.findByRole('dialog', { name: 'Send a reminder?' });
    await user.click(within(dialog).getByRole('button', { name: 'Send reminder' }));

    expect(await screen.findByText('1 reminder sent')).toBeInTheDocument();
    expect(stub.calls.filter((call) => call.method === 'POST').map((call) => call.path)).toEqual([
      '/v1/invoices/INV-1/send',
    ]);
    expect(screen.queryByText(/invoices selected/)).toBeNull();
  });

  it('offers no reminder when nothing picked is late, or to someone who cannot send', async () => {
    const user = userEvent.setup();
    open({ rows: three, permissions: EVERYTHING.filter((key) => key !== 'invoices.send') });
    await user.click(
      await screen.findByRole('checkbox', { name: 'Select all unpaid invoices on this page' }),
    );
    expect(screen.getByRole('button', { name: 'Receive payment' })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /^Remind / })).toBeNull();
    });
  });
});
