import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { StubRoute } from './test-support';
import { apiError, installApiStub, renderWithQueryClient } from './test-support';

/**
 * Bill captures (OB-189).
 *
 * Three things are worth a test at this level. **The review queue shows what extraction
 * found** — filename, source, status and the extracted vendor/total — without anyone
 * opening a capture, the same reason `dimensions.tsx` puts its count on the heading row
 * rather than behind a click. **An upload sends the file's own bytes and content type,
 * base64-encoded, under one idempotency key** — the one thing this screen could get wrong
 * that would be silent until someone opened the resulting capture and found garbage.
 * **Confirming a capture sends `POST .../draft` with the reviewed shape** — the vendor a
 * human chose, the account a human chose per line, and the extracted description/quantity/
 * amount carried through untouched — under its own, separate idempotency key from the
 * upload's.
 */
const { BillCaptureTab } = await import('../bill-captures');

interface CaptureFixture {
  id: string;
  status: 'extracting' | 'extracted' | 'failed' | 'drafted' | 'dismissed';
  filename: string;
  source: 'upload' | 'email';
  extractedVendorName: string | null;
  matchedContactId: string | null;
  extractedIssueDate: string | null;
  extractedReference: string | null;
  extractedTotalMinor: string | null;
  extractionError: string | null;
  draftedBillId: string | null;
  lines: { description: string | null; quantity: string; unitAmount: string }[];
}

function capture(overrides: Partial<CaptureFixture> = {}): CaptureFixture {
  return {
    id: 'capture-1',
    status: 'extracted',
    filename: 'acme-invoice.pdf',
    source: 'upload',
    extractedVendorName: 'Acme Supplies',
    matchedContactId: 'contact-acme',
    extractedIssueDate: '2026-07-01',
    extractedReference: 'INV-4471',
    extractedTotalMinor: '50000',
    extractionError: null,
    draftedBillId: null,
    lines: [{ description: 'Widgets', quantity: '2', unitAmount: '25000' }],
    ...overrides,
  };
}

const TIMESTAMPS = { createdAt: '2026-07-20T09:00:00.000Z' };

function asWireCapture(fixture: CaptureFixture): unknown {
  return { ...fixture, ...TIMESTAMPS };
}

const VENDOR = {
  id: 'contact-acme',
  code: 'ACME',
  displayName: 'Acme Supplies',
  email: null,
  isActive: true,
  isCustomer: false,
  isVendor: true,
  legalName: null,
  notes: null,
  phone: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const EXPENSE_ACCOUNT = {
  id: 'account-office',
  code: '6100',
  name: 'Office supplies',
  description: null,
  type: 'expense',
  normalBalance: 'debit',
  cashBasisRole: null,
  parentAccountId: null,
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const IDENTITY = {
  user: { id: 'u-1', email: 'ian@example.test', displayName: 'Ian' },
  activeOrgId: 'org-1',
  permissions: ['bills.read', 'vendor_credits.read', 'pending_payments.read'],
  memberships: [],
};

/** What the page header asks for on every tab: who is looking, and what is waiting. */
function headerRoutes(): StubRoute[] {
  return [
    { method: 'GET', path: '/v1/auth/me', reply: () => ({ status: 200, body: IDENTITY }) },
    {
      method: 'GET',
      path: '/v1/pending-payments',
      reply: () => ({ status: 200, body: { pendingPayments: [] } }),
    },
  ];
}

function referenceRoutes(): StubRoute[] {
  return [
    ...headerRoutes(),
    {
      method: 'GET',
      path: '/v1/contacts',
      reply: () => ({ status: 200, body: { items: [VENDOR], nextCursor: null } }),
    },
    {
      method: 'GET',
      path: '/v1/accounts',
      reply: () => ({ status: 200, body: { items: [EXPENSE_ACCOUNT], nextCursor: null } }),
    },
    {
      method: 'GET',
      path: '/v1/tax-rates',
      reply: () => ({ status: 200, body: { items: [], nextCursor: null } }),
    },
    {
      method: 'GET',
      path: '/v1/bills/inbound-address',
      reply: () => ({ status: 200, body: { address: 'bills-acme@inbound.openbooks.test' } }),
    },
  ];
}

function listRoute(captures: readonly CaptureFixture[]): StubRoute {
  return {
    method: 'GET',
    path: '/v1/bills/captures',
    reply: ({ query }) => {
      const status = query.get('status');
      const items = captures.filter((item) => status === null || item.status === status);
      return { status: 200, body: { items: items.map(asWireCapture), nextCursor: null } };
    },
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('BillCaptureTab', () => {
  it('shows the review queue with what extraction found', async () => {
    installApiStub([
      listRoute([capture(), capture({ id: 'capture-2', status: 'drafted' })]),
      ...referenceRoutes(),
    ]);
    renderWithQueryClient(<BillCaptureTab />);

    const row = (await screen.findByText('acme-invoice.pdf')).closest('tr');
    expect(row).not.toBeNull();
    const withinRow = within(row as HTMLElement);
    expect(withinRow.getByText('Needs review')).toBeInTheDocument();
    expect(withinRow.getByText('Acme Supplies')).toBeInTheDocument();
    expect(withinRow.getByText('$500.00')).toBeInTheDocument();

    // The default filter is `extracted`, so the drafted capture the stub also returns for
    // an unfiltered request must not appear on this screen.
    expect(screen.getAllByRole('row')).toHaveLength(2); // the header row, and this one.
  });

  it('tells the user the address a bill can be forwarded to', async () => {
    installApiStub([listRoute([]), ...referenceRoutes()]);
    renderWithQueryClient(<BillCaptureTab />);

    // Shown before anything has been captured: the hint that the queue is not upload-only.
    const address = await screen.findByText('bills-acme@inbound.openbooks.test');
    expect(address.parentElement).toHaveTextContent(
      'Upload a bill, or forward it to bills-acme@inbound.openbooks.test. We read it, you check it, and it becomes a draft bill.',
    );
  });

  it('notes on its tab how many captures are waiting for review', async () => {
    installApiStub([
      listRoute([capture(), capture({ id: 'capture-2', status: 'drafted' })]),
      ...referenceRoutes(),
    ]);
    renderWithQueryClient(<BillCaptureTab />);

    const tab = await screen.findByRole('link', { name: /Bill capture.*1 to review/ });
    expect(tab).toHaveAttribute('aria-current', 'page');
    expect(tab).toHaveAttribute('href', '/purchases?tab=capture');
  });

  it('uploads a file as its own bytes and content type, base64-encoded, under one key', async () => {
    const stub = installApiStub([
      listRoute([]),
      ...referenceRoutes(),
      {
        method: 'POST',
        path: '/v1/bills/captures',
        reply: ({ body }) => ({
          status: 201,
          body: { ...capture({ ...(body as Partial<CaptureFixture>) }), ...TIMESTAMPS },
        }),
      },
    ]);
    const user = userEvent.setup();
    renderWithQueryClient(<BillCaptureTab />);

    await screen.findByRole('button', { name: 'Upload a bill' });

    const content = '%PDF-1.4 not a real pdf';
    const file = new File([content], 'utility-bill.pdf', { type: 'application/pdf' });
    const input = screen.getByLabelText('Bill file');
    await user.upload(input, file);

    await waitFor(() => {
      expect(stub.keysFor('POST', '/v1/bills/captures')).toHaveLength(1);
    });

    const upload = stub.calls.find(
      (call) => call.method === 'POST' && call.path === '/v1/bills/captures',
    );
    const body = upload?.body as { filename: string; contentType: string; content: string };
    expect(body.filename).toBe('utility-bill.pdf');
    expect(body.contentType).toBe('application/pdf');
    expect(body.content).toBe(Buffer.from(content).toString('base64'));
    expect(upload?.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('confirms a reviewed capture with the vendor, account and lines chosen on screen', async () => {
    const stub = installApiStub([
      listRoute([capture()]),
      ...referenceRoutes(),
      {
        method: 'POST',
        path: '/v1/bills/captures/:captureId/draft',
        reply: ({ body }) => ({
          status: 201,
          body: { id: 'bill-1', reference: 'INV-4471', ...(body as object) },
        }),
      },
    ]);
    const user = userEvent.setup();
    renderWithQueryClient(<BillCaptureTab />);

    await user.click(await screen.findByRole('button', { name: 'Review' }));

    const dialog = await screen.findByRole('dialog', { name: 'Review captured bill' });
    // Seeded from the extraction: the matched vendor, the issue date and the vendor's own
    // reference are already filled in, and the one line already carries its description,
    // quantity and amount — only the account is missing, because extraction cannot supply
    // one.
    expect(within(dialog).getByRole('combobox', { name: /^Vendor/ })).toHaveValue('Acme Supplies');
    expect(within(dialog).getByLabelText(/^Issue date/)).toHaveValue('2026-07-01');
    expect(within(dialog).getByLabelText(/invoice number/)).toHaveValue('INV-4471');
    expect(within(dialog).getByLabelText('Description, line 1')).toHaveValue('Widgets');

    await user.click(within(dialog).getByRole('combobox', { name: 'Expense account, line 1' }));
    await user.click(await screen.findByRole('option', { name: /Office supplies/ }));

    await user.click(within(dialog).getByRole('button', { name: 'Create draft bill' }));

    await waitFor(() => {
      expect(stub.keysFor('POST', '/v1/bills/captures/:captureId/draft')).toHaveLength(1);
    });

    const draftCall = stub.calls.find(
      (call) => call.method === 'POST' && call.path === '/v1/bills/captures/capture-1/draft',
    );
    expect(draftCall?.body).toEqual({
      contactId: 'contact-acme',
      issueDate: '2026-07-01',
      taxMode: 'exclusive',
      reference: 'INV-4471',
      memo: null,
      lines: [
        {
          description: 'Widgets',
          quantity: '2',
          accountId: 'account-office',
          unitAmount: '25000',
          taxRateId: null,
        },
      ],
    });
    expect(draftCall?.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);

    // Confirmation, and a way to reach the bill that was created — not a second copy of
    // the purchases screen.
    expect(await screen.findByText('Draft bill created')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open draft bill' })).toHaveAttribute(
      'href',
      '/purchases/bills/bill-1',
    );
  });

  it('toasts after an upload and widens the filter so the new item is visible', async () => {
    let uploaded = false;
    installApiStub([
      {
        method: 'GET',
        path: '/v1/bills/captures',
        reply: ({ query }) => {
          const status = query.get('status');
          const all = uploaded ? [capture({ id: 'capture-new', status: 'extracting' })] : [];
          const items = all.filter((item) => status === null || item.status === status);
          return { status: 200, body: { items: items.map(asWireCapture), nextCursor: null } };
        },
      },
      ...referenceRoutes(),
      {
        method: 'POST',
        path: '/v1/bills/captures',
        reply: () => {
          uploaded = true;
          return { status: 201, body: asWireCapture(capture({ status: 'extracting' })) };
        },
      },
    ]);
    const user = userEvent.setup();
    renderWithQueryClient(<BillCaptureTab />);

    await screen.findByRole('button', { name: 'Upload a bill' });
    await user.upload(
      screen.getByLabelText('Bill file'),
      new File(['%PDF'], 'new.pdf', { type: 'application/pdf' }),
    );

    expect(await screen.findByText('Bill uploaded. Reading it now.')).toBeInTheDocument();
    // The default filter (`extracted`) would hide an `extracting` item; it is All now.
    expect(await screen.findByText('Reading…')).toBeInTheDocument();
  });

  it('polls while a capture is extracting and stops once none is', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let status: CaptureFixture['status'] = 'extracting';
    const stub = installApiStub([
      {
        method: 'GET',
        path: '/v1/bills/captures',
        reply: () => ({
          status: 200,
          body: { items: [asWireCapture(capture({ status }))], nextCursor: null },
        }),
      },
      ...referenceRoutes(),
    ]);
    // Only the tab's own unfiltered list: the header separately asks for what needs review.
    const listCalls = (): number =>
      stub.calls.filter(
        (call) =>
          call.method === 'GET' &&
          call.path === '/v1/bills/captures' &&
          call.query.get('status') === null,
      ).length;
    renderWithQueryClient(<BillCaptureTab />, '/purchases?tab=capture&status=all');

    expect(await screen.findByText('Reading…')).toBeInTheDocument();
    const initial = listCalls();

    status = 'extracted';
    await vi.advanceTimersByTimeAsync(3500);
    expect(await screen.findByText('Needs review')).toBeInTheDocument();
    expect(listCalls()).toBeGreaterThan(initial);

    const settled = listCalls();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(listCalls()).toBe(settled);
  });

  it('explains a failed capture in plain words, never the raw error', async () => {
    installApiStub([
      listRoute([
        capture({
          status: 'failed',
          extractionError: 'ProviderError: upstream 502 at /v2/extract (req_8f3a)',
        }),
      ]),
      ...referenceRoutes(),
    ]);
    renderWithQueryClient(<BillCaptureTab />, '/purchases?tab=capture&status=failed');

    expect(
      await screen.findByText('Couldn’t read this file. Dismiss it, or upload a clearer copy.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/ProviderError/)).not.toBeInTheDocument();
  });

  it('states the accepted file types and size next to Upload', async () => {
    installApiStub([listRoute([]), ...referenceRoutes()]);
    renderWithQueryClient(<BillCaptureTab />);

    expect(await screen.findByText('PDF, PNG or JPEG, up to 10 MB.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Bills', level: 1 })).toBeInTheDocument();
  });

  it('links a drafted row to the draft bill itself', async () => {
    installApiStub([
      listRoute([capture({ status: 'drafted', draftedBillId: 'bill-9' })]),
      ...referenceRoutes(),
    ]);
    renderWithQueryClient(<BillCaptureTab />, '/purchases?tab=capture&status=drafted');

    expect(await screen.findByRole('link', { name: 'acme-invoice.pdf' })).toHaveAttribute(
      'href',
      '/purchases/bills/bill-9',
    );
  });

  it('confirms before dismissing, and keeps a refusal inside the dialog', async () => {
    const stub = installApiStub([
      listRoute([capture()]),
      ...referenceRoutes(),
      {
        method: 'POST',
        path: '/v1/bills/captures/:captureId/dismiss',
        reply: () => ({ status: 409, body: apiError('conflict', 'Already dismissed.') }),
      },
    ]);
    const user = userEvent.setup();
    renderWithQueryClient(<BillCaptureTab />);

    await user.click(await screen.findByRole('button', { name: 'Dismiss' }));
    const dialog = await screen.findByRole('dialog', { name: 'Dismiss this capture?' });
    expect(stub.calls.some((call) => call.method === 'POST')).toBe(false);

    await user.click(within(dialog).getByRole('button', { name: 'Dismiss capture' }));
    expect(await within(dialog).findByRole('alert')).toBeInTheDocument();
  });
});
