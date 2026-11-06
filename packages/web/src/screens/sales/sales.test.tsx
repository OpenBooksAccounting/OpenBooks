import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route as RouterRoute, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * OB-068's tests. Three properties, each of which is a decision the screen would silently
 * stop honouring if it regressed:
 *
 * 1. **Approve carries one key however many times it is clicked** (D-38). Approval posts a
 *    journal and allocates a gapless number; a second key would be a second claim, and
 *    nothing downstream could tell it from a deliberate second document.
 * 2. **`status` is never written.** It is derived on read (D-38), so a `PATCH` naming it
 *    would publish a contract in which a computed value is writable. The assertion is over
 *    every request the screen makes, not over one call site.
 * 3. **The `document_has_allocations` refusal renders as something to do.** Voiding a document
 *    with allocations against it is refused because the reversal would leave the payment
 *    reading as applied against a receivable that no longer exists; the recovery is to
 *    un-apply first, and the screen has to say so and offer it.
 *
 * The generated client is a module singleton that captures `globalThis.fetch` and its base
 * URL when `src/api/client.ts` is evaluated, so both stubs have to be in place *before* the
 * imports below run — hence `vi.hoisted`. Nothing else is mocked: the screen, the query
 * hooks, the generated client and the component layer are all the real ones, and what is
 * replaced is the network, at the one boundary spec §12 says this package owns.
 */
const { fetchMock } = vi.hoisted(() => {
  vi.stubEnv('VITE_API_BASE_URL', 'http://openbooks.test');
  const fetchMock = vi.fn<(request: Request) => Promise<Response>>();
  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock };
});

import type { Dimension, DimensionValue } from '../../dimensions';
import { createQueryClient } from '../../query/client';
import { SalesScreen } from '../sales';
import type { Account, Allocation, Contact, Invoice, TaxRate } from './queries';

type Route = (request: Request, url: URL) => Response | Promise<Response>;

const routes = new Map<string, Route>();

function stub(method: string, pathname: string, route: Route): void {
  routes.set(`${method} ${pathname}`, route);
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

/** The envelope every non-2xx on this API carries (`errorResponseSchema`). */
function apiError(
  status: number,
  code: string,
  message: string,
  details?: Record<string, unknown>,
): Response {
  return json(status, {
    error: { code, message, ...(details === undefined ? {} : { details }) },
  });
}

const CUSTOMER_ID = '11111111-1111-4111-8111-111111111111';
const ACCOUNT_ID = '22222222-2222-4222-8222-222222222222';
const TAX_RATE_ID = '33333333-3333-4333-8333-333333333333';
const INVOICE_ID = '44444444-4444-4444-8444-444444444444';
const ALLOCATION_ID = '55555555-5555-4555-8555-555555555555';
const NEW_INVOICE_ID = '99999999-9999-4999-8999-999999999999';

const CUSTOMER: Contact = {
  id: CUSTOMER_ID,
  code: 'CUST-1',
  displayName: 'Jordan Ellis',
  legalName: null,
  email: null,
  phone: null,
  isCustomer: true,
  isVendor: false,
  isEmployee: false,
  addressLine1: null,
  addressLine2: null,
  city: null,
  region: null,
  postalCode: null,
  country: null,
  notes: null,
  isActive: true,
  createdAt: '2026-01-05T09:00:00.000Z',
  updatedAt: '2026-01-05T09:00:00.000Z',
};

const ACCOUNT: Account = {
  id: ACCOUNT_ID,
  code: '4000',
  name: 'Sales',
  type: 'revenue',
  normalBalance: 'credit',
  parentAccountId: null,
  description: null,
  cashBasisRole: null,
  isActive: true,
  createdAt: '2026-01-05T09:00:00.000Z',
  updatedAt: '2026-01-05T09:00:00.000Z',
};

const TAX_RATE: TaxRate = {
  id: TAX_RATE_ID,
  name: 'VAT 20%',
  percentage: '20',
  accountId: ACCOUNT_ID,
  appliesTo: 'sales',
  isActive: true,
  createdAt: '2026-01-05T09:00:00.000Z',
  updatedAt: '2026-01-05T09:00:00.000Z',
};

const DIMENSION_ID = 'dim-dept';

const DIMENSION: Dimension = {
  id: DIMENSION_ID,
  code: 'DEPT',
  name: 'Department',
  description: null,
  isActive: true,
  createdAt: '2026-01-05T09:00:00.000Z',
  updatedAt: '2026-01-05T09:00:00.000Z',
};

const DIMENSION_VALUES: readonly DimensionValue[] = [
  {
    id: 'dv-sales',
    dimensionId: DIMENSION_ID,
    code: 'SALES',
    name: 'Sales team',
    isActive: true,
    createdAt: '2026-01-05T09:00:00.000Z',
    updatedAt: '2026-01-05T09:00:00.000Z',
  },
];

const ALLOCATION: Allocation = {
  id: ALLOCATION_ID,
  sourceType: 'payment',
  sourceId: '66666666-6666-4666-8666-666666666666',
  sourceNumber: null,
  targetType: 'invoice',
  targetId: INVOICE_ID,
  targetNumber: 'INV-0001',
  amount: '30000',
  date: '2026-02-10',
  createdAt: '2026-02-10T09:00:00.000Z',
};

function invoice(overrides: Partial<Invoice> = {}): Invoice {
  return {
    id: INVOICE_ID,
    documentNumber: null,
    reference: null,
    contactId: CUSTOMER_ID,
    issueDate: '2026-02-01',
    dueDate: '2026-03-03',
    taxMode: 'exclusive',
    status: 'draft',
    memo: null,
    lines: [
      {
        lineId: '1',
        lineNumber: 1,
        description: 'Consulting',
        quantity: '1',
        unitAmount: '100000',
        accountId: ACCOUNT_ID,
        taxRateId: TAX_RATE_ID,
        taxRatePercentage: '20',
        netAmount: '100000',
        taxAmount: '20000',
        grossAmount: '120000',
        dimensionValueIds: [],
        catalogItemId: null,
      },
    ],
    totals: { net: '100000', tax: '20000', gross: '120000' },
    taxSummary: [
      {
        taxRateId: TAX_RATE_ID,
        taxRateName: 'VAT 20%',
        percentage: '20',
        net: '100000',
        tax: '20000',
      },
    ],
    settlement: { allocated: '0', outstanding: '120000' },
    allocations: [],
    journalId: null,
    voidJournalId: null,
    createdAt: '2026-02-01T09:00:00.000Z',
    updatedAt: '2026-02-01T09:00:00.000Z',
    ...overrides,
  };
}

function summaryOf(source: Invoice): Record<string, unknown> {
  const { lines: _lines, taxSummary: _taxSummary, allocations: _allocations, ...rest } = source;
  return rest;
}

/**
 * The invoices-list headline figures, read by the summary cards the list now renders above
 * the filter bar. Every test opens on the invoice tab, so `useInvoicesSummary` always fires
 * — the zeros below are enough for the tests that do not care about the figures themselves;
 * `asOf` still has to be a real date, since it is also what the list's own overdue pills are
 * measured against.
 */
function stubInvoicesSummary(): void {
  stub('GET', '/v1/invoices/summary', () =>
    json(200, {
      asOf: '2026-07-01',
      totalUnpaid: '0',
      openCount: 0,
      totalOverdue: '0',
      overdueCount: 0,
      paidLast30Days: '0',
    }),
  );
}

function stubReferenceData(): void {
  stub('GET', '/v1/contacts', () => json(200, { items: [CUSTOMER], nextCursor: null }));
  stub('GET', '/v1/accounts', () => json(200, { items: [ACCOUNT], nextCursor: null }));
  stub('GET', '/v1/tax-rates', () => json(200, { items: [TAX_RATE], nextCursor: null }));
  stub('GET', '/v1/credit-notes', () => json(200, { items: [], nextCursor: null }));
  // The document editor now reads the org's reporting axes on every mount
  // (`useDimensionAxes`, `../../dimensions`), so every test needs a route for it even when
  // it does not care about dimensions — empty here, overridden per-test where it does.
  stub('GET', '/v1/dimensions', () => json(200, { items: [], nextCursor: null }));
  stubInvoicesSummary();
}

/**
 * The screen is routed now (`/sales` list, `/sales/invoices/:id` document), so the test
 * mounts it under a `MemoryRouter` nested exactly as `App.tsx` does — a `path="/sales/*"`
 * route — so the screen's own relative `<Routes>` resolve under `/sales`. Opening a
 * document is a real navigation, and the browser Back the routing exists for is what
 * `onBack` triggers.
 */
function renderScreen(): void {
  render(
    <QueryClientProvider client={createQueryClient()}>
      <MemoryRouter initialEntries={['/sales']}>
        <Routes>
          <RouterRoute path="/sales/*" element={<SalesScreen />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function requestsTo(method: string, pathname: string): Request[] {
  return fetchMock.mock.calls
    .map(([request]) => request)
    .filter((request) => request.method === method && new URL(request.url).pathname === pathname);
}

/** Cloned, because the route handler and the assertion both want to read it. */
async function bodyOf(request: Request): Promise<unknown> {
  return request.clone().json();
}

beforeEach(() => {
  routes.clear();
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (request) => {
    const url = new URL(request.url);
    const route = routes.get(`${request.method} ${url.pathname}`);
    if (route === undefined) {
      throw new Error(`The test stubbed no route for ${request.method} ${url.pathname}.`);
    }
    return route(request, url);
  });
});

/** Opens the one invoice on the list and waits for its editor or view to mount. */
async function openTheInvoice(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  renderScreen();
  // Rows are real links (DS-P2): the number, or "Draft" for an unnumbered one.
  const link = await screen.findByRole('link', { name: /INV-0001|Draft/ });
  await user.click(link);
}

/** Void lives in the More menu (DS-A3) and opens a prompt rather than acting. */
async function openVoidPrompt(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await user.click(await screen.findByRole('button', { name: 'More' }));
  await user.click(await screen.findByRole('menuitem', { name: 'Void invoice' }));
}

async function confirmDialog(
  user: ReturnType<typeof userEvent.setup>,
  buttonName: string | RegExp,
): Promise<void> {
  const dialog = await screen.findByRole('dialog');
  await user.click(within(dialog).getByRole('button', { name: buttonName }));
}

describe('SalesScreen', () => {
  /**
   * The property the idempotency header exists for, at the one call site where getting it
   * wrong is unrecoverable: approval allocates a gapless number and posts a journal, and
   * the ledger holds no `UPDATE` grant that could take either back (A6).
   *
   * The first attempt is refused by a server fault, which is exactly the case a user
   * answers by clicking again — and the two attempts must be the *same* claim, so the
   * server can tell "asked twice" from "the response was lost".
   */
  it('sends one idempotency key across repeated Approve clicks', async () => {
    const user = userEvent.setup();
    const draft = invoice();
    let attempts = 0;

    stubReferenceData();
    stub('GET', '/v1/invoices', () => json(200, { items: [summaryOf(draft)], nextCursor: null }));
    stub('GET', `/v1/invoices/${INVOICE_ID}`, () => json(200, draft));
    stub('POST', `/v1/invoices/${INVOICE_ID}/approve`, () => {
      attempts += 1;
      if (attempts === 1) {
        return apiError(500, 'internal_error', 'An internal error occurred.');
      }
      return json(200, {
        ...draft,
        status: 'approved',
        documentNumber: 'INV-0001',
        journalId: '77777777-7777-4777-8777-777777777777',
      });
    });

    await openTheInvoice(user);

    await user.click(await screen.findByRole('button', { name: 'Approve' }));
    await confirmDialog(user, 'Approve');
    // The refusal stays inside the prompt (DS-F4), so the user retries from the same place.
    await screen.findByRole('alert');

    await confirmDialog(user, 'Approve');
    await screen.findByRole('heading', { name: /Invoice INV-0001/ });

    const approvals = requestsTo('POST', `/v1/invoices/${INVOICE_ID}/approve`);
    expect(approvals).toHaveLength(2);

    const keys = approvals.map((request) => request.headers.get('idempotency-key'));
    expect(keys[0]).toEqual(expect.any(String));
    expect(keys[0]).not.toBe('');
    // The whole assertion: the second attempt is the first attempt again, not a second
    // request that happens to do the same thing.
    expect(keys[1]).toBe(keys[0]);
  });

  /**
   * `status` is computed from the journals and the allocations on every read (D-38), so
   * there is no column to set and the API publishes no field for one. Approving is a
   * `POST` on its own path.
   *
   * Asserted over *every* request the screen made rather than over one call site, so a
   * future edit that reached for `PATCH { status }` anywhere — the list, the view, an
   * optimistic update — fails here.
   */
  it('never uses PATCH to change status, and approves on its own path', async () => {
    const user = userEvent.setup();
    const draft = invoice();

    stubReferenceData();
    stub('GET', '/v1/invoices', () => json(200, { items: [summaryOf(draft)], nextCursor: null }));
    stub('GET', `/v1/invoices/${INVOICE_ID}`, () => json(200, draft));
    stub('PATCH', `/v1/invoices/${INVOICE_ID}`, () => json(200, { ...draft, memo: 'Q1 retainer' }));
    stub('POST', `/v1/invoices/${INVOICE_ID}/approve`, () =>
      json(200, { ...draft, status: 'approved', documentNumber: 'INV-0001' }),
    );

    await openTheInvoice(user);

    await user.type(await screen.findByLabelText('Notes / Terms'), 'Q1 retainer');
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => {
      expect(requestsTo('PATCH', `/v1/invoices/${INVOICE_ID}`)).toHaveLength(1);
    });

    await user.click(screen.getByRole('button', { name: 'Approve' }));
    await confirmDialog(user, 'Approve');
    await screen.findByRole('heading', { name: /Invoice INV-0001/ });

    const patches = requestsTo('PATCH', `/v1/invoices/${INVOICE_ID}`);
    expect(patches.length).toBeGreaterThan(0);
    for (const patch of patches) {
      const body = await bodyOf(patch);
      expect(body).toBeTypeOf('object');
      expect(Object.keys(body as Record<string, unknown>)).not.toContain('status');
    }

    // And every write went out with a key, because the generated client refuses one
    // without.
    for (const request of [
      ...patches,
      ...requestsTo('POST', `/v1/invoices/${INVOICE_ID}/approve`),
    ]) {
      expect(request.headers.get('idempotency-key')).toBeTruthy();
    }

    expect(requestsTo('POST', `/v1/invoices/${INVOICE_ID}/approve`)).toHaveLength(1);
  });

  /**
   * OB-257. A row with a description and price but no account is left out of the PATCH
   * (`completeLines`), and the editor used to adopt the response verbatim, erasing the row
   * while the banner said "All changes saved".
   */
  it('keeps an account-less line on screen after Save draft and does not claim all saved', async () => {
    const user = userEvent.setup();
    const draft = invoice();

    stubReferenceData();
    stub('GET', '/v1/invoices', () => json(200, { items: [summaryOf(draft)], nextCursor: null }));
    stub('GET', `/v1/invoices/${INVOICE_ID}`, () => json(200, draft));
    stub('PATCH', `/v1/invoices/${INVOICE_ID}`, () => json(200, draft));

    await openTheInvoice(user);

    await screen.findByLabelText('Notes / Terms');
    await user.click(screen.getByRole('button', { name: 'Add another line' }));
    await user.type(screen.getByLabelText('Unit price, line 2'), '50');
    await user.type(screen.getByLabelText('Description, line 2'), 'Travel');
    await user.click(screen.getByRole('button', { name: 'Save draft' }));

    await waitFor(() => {
      expect(requestsTo('PATCH', `/v1/invoices/${INVOICE_ID}`)).toHaveLength(1);
    });
    const body = (await bodyOf(
      requestsTo('PATCH', `/v1/invoices/${INVOICE_ID}`)[0] as Request,
    )) as {
      lines: unknown[];
    };
    expect(body.lines).toHaveLength(1);

    expect(await screen.findByText(/Saved\. 1 line isn't saved yet/)).toBeInTheDocument();
    expect(screen.queryByText(/All changes saved/)).not.toBeInTheDocument();
    expect(screen.getByLabelText('Description, line 2')).toHaveValue('Travel');
    expect(screen.getByLabelText('Unit price, line 2')).toHaveValue('50.00');
    expect(screen.getByLabelText('Description, line 1')).toHaveValue('Consulting');
  });

  it('refuses to approve while a line is unfinished, so the line cannot be posted away', async () => {
    const user = userEvent.setup();
    const draft = invoice();

    stubReferenceData();
    stub('GET', '/v1/invoices', () => json(200, { items: [summaryOf(draft)], nextCursor: null }));
    stub('GET', `/v1/invoices/${INVOICE_ID}`, () => json(200, draft));
    stub('PATCH', `/v1/invoices/${INVOICE_ID}`, () => json(200, draft));

    await openTheInvoice(user);

    await screen.findByLabelText('Notes / Terms');
    await user.click(screen.getByRole('button', { name: 'Add another line' }));
    await user.type(screen.getByLabelText('Description, line 2'), 'Travel');
    await user.click(screen.getByRole('button', { name: 'Approve' }));

    // No prompt to confirm something that would drop the line: the page names the problem.
    expect(await screen.findByRole('alert')).toHaveTextContent('1 line is not finished');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(requestsTo('POST', `/v1/invoices/${INVOICE_ID}/approve`)).toHaveLength(0);
  });

  /**
   * The refusal that must not read as a dead end. The server's own message names the
   * count; the screen adds the reason and puts the un-apply control next to it, because
   * "remove the allocation first" is only actionable if the allocations are on screen.
   */
  it('renders the void-with-allocations refusal as something to act on', async () => {
    const user = userEvent.setup();
    const approved = invoice({
      status: 'part_paid',
      documentNumber: 'INV-0001',
      journalId: '77777777-7777-4777-8777-777777777777',
      allocations: [ALLOCATION],
      settlement: { allocated: '30000', outstanding: '90000' },
    });

    stubReferenceData();
    stub('GET', '/v1/invoices', () =>
      json(200, { items: [summaryOf(approved)], nextCursor: null }),
    );
    stub('GET', `/v1/invoices/${INVOICE_ID}`, () => json(200, approved));
    stub('POST', `/v1/invoices/${INVOICE_ID}/void`, () =>
      apiError(
        412,
        'precondition_failed',
        'This invoice has 1 allocation(s) against it. Remove them first: voiding reverses the ' +
          'journal, and an allocation left pointing at a voided document would make the ' +
          'subledger disagree with the control account by exactly the amount applied.',
        { precondition: 'document_has_allocations' },
      ),
    );

    await openTheInvoice(user);

    await openVoidPrompt(user);
    await confirmDialog(user, 'Void invoice');

    const alert = await screen.findByRole('alert');
    // The server's own prose, preferred over the generic presentation for exactly the
    // codes where specificity is the value (`presentApiError`).
    expect(alert).toHaveTextContent(/Remove them first/);
    // The recovery, named on the screen rather than left to be inferred.
    expect(alert).toHaveTextContent(/Remove the payments applied to this invoice, then void it/);

    // And the recovery is reachable, not merely described.
    expect(screen.getByRole('button', { name: 'Remove from invoice' })).toBeEnabled();
  });

  /**
   * The "New invoice" button is the one write this screen makes with no document open yet
   * (D-17, D-19, D-38): a customer, today's issue date and a tax mode are all the create
   * request needs, and the draft it returns opens straight into the editor rather than
   * leaving the user back on the list to find it.
   */
  it('creates a new invoice from the New button and opens its editor', async () => {
    const user = userEvent.setup();
    const created = invoice({ id: NEW_INVOICE_ID, documentNumber: null });

    stubReferenceData();
    stub('GET', '/v1/invoices', () => json(200, { items: [], nextCursor: null }));
    stub('GET', `/v1/invoices/${NEW_INVOICE_ID}`, () => json(200, created));
    stub('POST', '/v1/invoices', async (request) => {
      const body = (await bodyOf(request)) as Record<string, unknown>;
      // Pre-filled and required, not asked for up front: the tax mode decides what
      // `unitAmount` means and cannot be filled in later without repricing every line.
      expect(body).toMatchObject({ contactId: CUSTOMER_ID, taxMode: 'exclusive' });
      expect(request.headers.get('idempotency-key')).toBeTruthy();
      return json(201, created);
    });

    renderScreen();

    // The header button and the empty list's both start the same flow.
    await user.click(
      (await screen.findAllByRole('button', { name: 'New invoice' }))[0] as HTMLElement,
    );
    // The customer is a visible choice, not a silent default (S-4): the lone customer is
    // pre-picked and the user confirms it.
    const dialog = await screen.findByRole('dialog', { name: 'New invoice' });
    expect(within(dialog).getByRole('combobox')).toHaveValue('Jordan Ellis');
    await user.click(within(dialog).getByRole('button', { name: 'Create invoice' }));

    // A draft with no number yet, so it opens in the editor rather than the read-only view.
    expect(await screen.findByLabelText('Notes / Terms')).toBeInTheDocument();
    expect(requestsTo('POST', '/v1/invoices')).toHaveLength(1);
  });

  /**
   * D-39 as a shape: a credit note is its own series with its own list, and applying it is
   * a separate act from approving it. The tab is what makes that visible — the screen must
   * not present a credit as an invoice with a minus sign.
   */
  it('lists credit notes as their own series, not as negative invoices', async () => {
    const user = userEvent.setup();

    stubReferenceData();
    stub('GET', '/v1/invoices', () => json(200, { items: [], nextCursor: null }));
    stub('GET', '/v1/credit-notes', () =>
      json(200, {
        items: [
          {
            id: '88888888-8888-4888-8888-888888888888',
            documentNumber: 'CN-0001',
            reference: null,
            contactId: CUSTOMER_ID,
            issueDate: '2026-02-05',
            status: 'approved',
            totals: { net: '20000', tax: '4000', gross: '24000' },
            settlement: { allocated: '0', outstanding: '24000' },
            createdAt: '2026-02-05T09:00:00.000Z',
            updatedAt: '2026-02-05T09:00:00.000Z',
          },
        ],
        nextCursor: null,
      }),
    );

    renderScreen();

    await user.click(await screen.findByRole('tab', { name: 'Credit notes' }));

    expect(await screen.findByRole('link', { name: 'CN-0001' })).toBeInTheDocument();
    // Read straight off `settlement.outstanding`, and labelled as what it means on a
    // credit note — the same arithmetic as an invoice's "still owed" (D-34, D-39).
    expect(screen.getByRole('columnheader', { name: 'Credit available' })).toBeInTheDocument();
    // Twice: the total and what is left of it, and they agree because nothing has been
    // applied. Both are formatted from cents by string manipulation (D-13) — `24000 / 100`
    // is where a rendered `239.99999999999997` would come from.
    expect(screen.getAllByText('$240.00')).toHaveLength(2);
    // A credit note has no due date, so the column does not exist on this tab.
    expect(screen.queryByRole('columnheader', { name: 'Due' })).not.toBeInTheDocument();
  });

  /**
   * DS-A2 / S-1: an unpaid invoice's primary action is Record payment, and it opens the
   * payment dialog already aimed at this invoice — the customer chosen, the invoice ticked and
   * the amount filled in with what it still owes — instead of sending the user off to the
   * Money screen to find it again.
   */
  it('opens Record payment pre-filled for this invoice from an unpaid invoice', async () => {
    const user = userEvent.setup();
    const approved = invoice({
      status: 'approved',
      documentNumber: 'INV-0001',
      journalId: '77777777-7777-4777-8777-777777777777',
    });

    stubReferenceData();
    stub('GET', '/v1/invoices', (_request, url) =>
      // The open-documents picker asks once per settleable status; answer for one only.
      json(200, {
        items: url.searchParams.get('status') === 'part_paid' ? [] : [summaryOf(approved)],
        nextCursor: null,
      }),
    );
    stub('GET', `/v1/invoices/${INVOICE_ID}`, () => json(200, approved));
    stub('GET', '/v1/payment-terms/discount-suggestion', () => new Response(null, { status: 204 }));

    await openTheInvoice(user);

    const record = await screen.findByRole('button', { name: 'Record payment' });
    expect(record).toHaveClass('bg-accent');
    await user.click(record);

    const dialog = await screen.findByRole('dialog', { name: 'Record a payment' });
    // The customer is fixed by the invoice, so the picker is already on them.
    await waitFor(() => {
      expect(within(dialog).getByRole('combobox', { name: /customer/i })).toHaveValue(
        'Jordan Ellis',
      );
    });
    // And the invoice is applied for what it still owes.
    // The payment amount and the amount applied to this invoice both start at what it owes.
    const amounts = await within(dialog).findAllByLabelText(/^Amount\b/);
    for (const amount of amounts) expect(amount).toHaveValue('1200.00');
    expect(await within(dialog).findByText(/INV-0001/)).toBeInTheDocument();
  });

  /**
   * DS-F3: Void is a menu entry that asks first, naming the document and the amount, and
   * nothing is sent until the user confirms.
   */
  it('asks before voiding, naming the invoice and amount, and voids only on confirm', async () => {
    const user = userEvent.setup();
    const approved = invoice({
      status: 'approved',
      documentNumber: 'INV-0001',
      journalId: '77777777-7777-4777-8777-777777777777',
    });

    stubReferenceData();
    stub('GET', '/v1/invoices', () =>
      json(200, { items: [summaryOf(approved)], nextCursor: null }),
    );
    stub('GET', `/v1/invoices/${INVOICE_ID}`, () => json(200, approved));
    stub('POST', `/v1/invoices/${INVOICE_ID}/void`, () =>
      json(200, {
        ...approved,
        status: 'void',
        voidJournalId: '88888888-8888-4888-8888-888888888888',
      }),
    );

    await openTheInvoice(user);

    // No red button in the toolbar: Void is behind More.
    expect(screen.queryByRole('button', { name: /^Void/ })).not.toBeInTheDocument();
    await openVoidPrompt(user);

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Void invoice INV-0001 for $1,200.00?');
    expect(requestsTo('POST', `/v1/invoices/${INVOICE_ID}/void`)).toHaveLength(0);

    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(requestsTo('POST', `/v1/invoices/${INVOICE_ID}/void`)).toHaveLength(0);

    await openVoidPrompt(user);
    await confirmDialog(user, 'Void invoice');
    await waitFor(() => {
      expect(requestsTo('POST', `/v1/invoices/${INVOICE_ID}/void`)).toHaveLength(1);
    });
  });

  /**
   * W-6: the totals move as the user types instead of staying frozen at the last save, and
   * are labelled as an estimate. The figures come from the shared `computeDocument`, the
   * implementation the server prices with, so this asserts the numbers it produces:
   * $1,200.00 -> add a $50.00 line -> $1,250.00 -> double line 1's quantity -> $2,450.00.
   */
  it('updates the totals as lines are typed, labelled as an estimate until saved', async () => {
    const user = userEvent.setup();
    const draft = invoice();

    stubReferenceData();
    stub('GET', '/v1/invoices', () => json(200, { items: [summaryOf(draft)], nextCursor: null }));
    stub('GET', `/v1/invoices/${INVOICE_ID}`, () => json(200, draft));

    await openTheInvoice(user);

    await screen.findByLabelText('Notes / Terms');
    // Saved figures first: nothing is dirty, so no estimate wording.
    expect(screen.queryByText(/Total \(estimate\)/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Add another line' }));
    await user.type(screen.getByLabelText('Unit price, line 2'), '50');

    const totals = (await screen.findByText('Total (estimate)')).closest('div') as HTMLElement;
    expect(totals).toHaveTextContent('$1,250.00');
    expect(screen.getByText(/Estimate from what you have typed/)).toBeInTheDocument();

    const quantity = screen.getByLabelText('Quantity, line 1');
    await user.clear(quantity);
    await user.type(quantity, '2');
    // 2 x $1,000.00 + 20% tax = $2,400.00, plus the untaxed $50.00 line.
    await waitFor(() => {
      expect(
        (screen.getByText('Total (estimate)').closest('div') as HTMLElement).textContent,
      ).toContain('$2,450.00');
    });
  });

  /**
   * S-21: list state lives in the URL, so a shared or reloaded link keeps its tab.
   */
  it('opens on the tab the URL names', async () => {
    stubReferenceData();
    stub('GET', '/v1/invoices', () => json(200, { items: [], nextCursor: null }));

    render(
      <QueryClientProvider client={createQueryClient()}>
        <MemoryRouter initialEntries={['/sales?kind=credit_note']}>
          <Routes>
            <RouterRoute path="/sales/*" element={<SalesScreen />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByRole('tab', { name: 'Credit notes' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('pre-filters the list by customer from /sales?customer=<id> (Contacts "View invoices")', async () => {
    stubReferenceData();
    stub('GET', '/v1/invoices', () => json(200, { items: [], nextCursor: null }));

    render(
      <QueryClientProvider client={createQueryClient()}>
        <MemoryRouter initialEntries={[`/sales?customer=${CUSTOMER_ID}`]}>
          <Routes>
            <RouterRoute path="/sales/*" element={<SalesScreen />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await screen.findByText('No matches for these filters');
    await waitFor(() => {
      expect(
        requestsTo('GET', '/v1/invoices').some(
          (r) => new URL(r.url).searchParams.get('contactId') === CUSTOMER_ID,
        ),
      ).toBe(true);
    });
  });

  it('sends a user with no customers to add one instead of picking the first', async () => {
    stubReferenceData();
    stub('GET', '/v1/contacts', () => json(200, { items: [], nextCursor: null }));
    stub('GET', '/v1/invoices', () => json(200, { items: [], nextCursor: null }));

    renderScreen();

    expect(await screen.findByText('No customers yet')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New customer' })).toBeInTheDocument();
    expect(requestsTo('POST', '/v1/invoices')).toHaveLength(0);
  });

  /**
   * Per-line dimension tagging (the AR/AP editors' share of the journal-entry editor's
   * "Details" expander, `../../dimensions`). The toggle is collapsed by default — a line's
   * tags are not the first thing a bookkeeper needs to see — and opening it reveals one
   * picker per active reporting axis.
   */
  describe('line dimension tagging', () => {
    it('reveals a picker per axis when the Dimensions toggle is opened', async () => {
      const user = userEvent.setup();
      const draft = invoice();

      stubReferenceData();
      // Overrides the empty-axes default `stubReferenceData` sets, so this test alone sees
      // a real reporting axis.
      stub('GET', '/v1/dimensions', () => json(200, { items: [DIMENSION], nextCursor: null }));
      stub('GET', `/v1/dimensions/${DIMENSION_ID}/values`, () =>
        json(200, { items: DIMENSION_VALUES, nextCursor: null }),
      );
      stub('GET', '/v1/invoices', () => json(200, { items: [summaryOf(draft)], nextCursor: null }));
      stub('GET', `/v1/invoices/${INVOICE_ID}`, () => json(200, draft));

      await openTheInvoice(user);

      const toggle = await screen.findByRole('button', { name: 'Dimensions, line 1' });
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
      expect(
        screen.queryByRole('combobox', { name: 'Department, line 1' }),
      ).not.toBeInTheDocument();

      await user.click(toggle);

      expect(toggle).toHaveAttribute('aria-expanded', 'true');
      expect(
        await screen.findByRole('combobox', { name: 'Department, line 1' }),
      ).toBeInTheDocument();
    });
  });
});
