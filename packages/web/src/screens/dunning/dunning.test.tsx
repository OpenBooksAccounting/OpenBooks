import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { describe, expect, it } from 'vitest';

import type { StubRoute } from './test-support';
import { installApiStub, renderWithQueryClient } from './test-support';

/**
 * Dunning (OB-132).
 *
 * Three things are worth a test. **The list tells an active policy from a paused one and
 * says how many stages each carries** without the operator opening it — the same reason
 * `dimensions.tsx` puts the axis count on the heading row rather than behind a click.
 * **The create form opens on a ladder that already has something in it** (one blank stage),
 * because a form that started empty could not be saved until a stage was added by hand, and
 * the "Stages" list would look like an omission rather than a starting point. **A create
 * carries one idempotency key and sends the ladder with `stageNumber` derived from row
 * order** — the same property `dimensions.test.tsx` proves for `code`, applied to the field
 * this screen owns instead: `stageNumber` is never something the user types.
 */
const { DunningScreen } = await import('../dunning');
// Loaded after `./test-support` so the API client captures the stubbed `fetch`.
const { Toaster, ToastProvider } = await import('../../components');

function ScreenWithToasts(): ReactElement {
  return (
    <ToastProvider>
      <DunningScreen />
      <Toaster />
    </ToastProvider>
  );
}

interface StageFixture {
  stageNumber: number;
  offsetDays: number;
  subject: string;
  body: string;
  lateFeeMinor: string | null;
}

interface PolicyFixture {
  id: string;
  name: string;
  isActive: boolean;
  stages: StageFixture[];
}

function stage(stageNumber: number, offsetDays: number): StageFixture {
  return {
    stageNumber,
    offsetDays,
    subject: `Reminder ${String(stageNumber)}`,
    body: `This is stage ${String(stageNumber)}.`,
    lateFeeMinor: null,
  };
}

function policy(
  id: string,
  name: string,
  isActive: boolean,
  stages: StageFixture[],
): PolicyFixture {
  return { id, name, isActive, stages };
}

const EMPTY_AGING = {
  status: 200,
  body: {
    asOf: '2026-07-28',
    ledger: 'receivable',
    rows: [],
    totals: {
      current: '0',
      days1To30: '0',
      days31To60: '0',
      days61To90: '0',
      days90Plus: '0',
      total: '0',
    },
  },
};

function baseRoutes(policies: readonly PolicyFixture[]): StubRoute[] {
  return [
    {
      method: 'GET',
      path: '/v1/dunning-policies',
      reply: () => ({ status: 200, body: { items: policies, nextCursor: null } }),
    },
    {
      method: 'GET',
      path: '/v1/reports/aging',
      reply: () => EMPTY_AGING,
    },
  ];
}

describe('DunningScreen', () => {
  it('shows each policy’s stage count and whether it is active or paused', async () => {
    const policies = [
      policy('policy-standard', 'Standard 7/30/60', true, [
        stage(1, 7),
        stage(2, 30),
        stage(3, 60),
      ]),
      policy('policy-gentle', 'Gentle nudge', false, [stage(1, 14)]),
    ];
    installApiStub(baseRoutes(policies));
    renderWithQueryClient(<ScreenWithToasts />);

    expect(await screen.findByText('Standard 7/30/60')).toBeInTheDocument();
    expect(screen.getByText('3 reminders')).toBeInTheDocument();
    expect(screen.getByText('Gentle nudge')).toBeInTheDocument();
    expect(screen.getByText('1 reminder')).toBeInTheDocument();

    const activeRow = screen.getByText('Standard 7/30/60').closest('tr');
    const pausedRow = screen.getByText('Gentle nudge').closest('tr');
    expect(activeRow).not.toBeNull();
    expect(pausedRow).not.toBeNull();
    expect(within(activeRow as HTMLElement).getByText('Active')).toBeInTheDocument();
    expect(within(pausedRow as HTMLElement).getByText('Paused')).toBeInTheDocument();
  });

  it('opens the create form on a schedule that already has one reminder', async () => {
    installApiStub(baseRoutes([]));
    const user = userEvent.setup();
    renderWithQueryClient(<ScreenWithToasts />);

    await user.click(await screen.findByRole('button', { name: 'New reminder policy' }));

    const dialog = await screen.findByRole('dialog', { name: 'New reminder policy' });
    expect(within(dialog).getByText('Reminder 1')).toBeInTheDocument();
    expect(within(dialog).queryByText('Reminder 2')).toBeNull();
    expect(within(dialog).getByLabelText(/^Name/)).toHaveValue('');
    expect(within(dialog).getByLabelText(/^Days from due date/)).toHaveValue('7');
  });

  it('creates a policy with one idempotency key and a derived stageNumber', async () => {
    const stub = installApiStub([
      {
        method: 'POST',
        path: '/v1/dunning-policies',
        reply: ({ body }) => ({
          status: 201,
          body: { id: 'policy-new', isActive: true, ...(body as object) },
        }),
      },
      ...baseRoutes([]),
    ]);
    const user = userEvent.setup();
    renderWithQueryClient(<ScreenWithToasts />);

    await user.click(await screen.findByRole('button', { name: 'New reminder policy' }));
    const dialog = await screen.findByRole('dialog', { name: 'New reminder policy' });

    await user.type(within(dialog).getByLabelText(/^Name/), 'Standard');
    await user.type(within(dialog).getByLabelText(/^Subject/), 'Your invoice is overdue');
    await user.type(
      within(dialog).getByLabelText(/^Body/),
      'Please pay at your earliest convenience.',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Create policy' }));

    await waitFor(() => {
      expect(stub.keysFor('POST', '/v1/dunning-policies')).toHaveLength(1);
    });
    const key = stub.keysFor('POST', '/v1/dunning-policies')[0];
    expect(key).toMatch(/^[0-9a-f-]{36}$/);

    expect(stub.calls.find((call) => call.method === 'POST')?.body).toEqual({
      name: 'Standard',
      stages: [
        {
          stageNumber: 1,
          offsetDays: 7,
          subject: 'Your invoice is overdue',
          body: 'Please pay at your earliest convenience.',
          lateFeeMinor: null,
        },
      ],
    });
  });

  it('links each overdue invoice to its page and says reminders go out on the schedule', async () => {
    installApiStub([
      {
        method: 'GET',
        path: '/v1/dunning-policies',
        reply: () => ({ status: 200, body: { items: [], nextCursor: null } }),
      },
      {
        method: 'GET',
        path: '/v1/reports/aging',
        reply: () => ({
          status: 200,
          body: {
            ...EMPTY_AGING.body,
            rows: [
              {
                contactId: 'c1',
                contactName: 'Jordan Ellis',
                current: '0',
                days1To30: '50000',
                days31To60: '0',
                days61To90: '0',
                days90Plus: '0',
                total: '50000',
                documents: [
                  {
                    documentId: 'inv-1',
                    documentType: 'invoice',
                    documentNumber: 'INV-0007',
                    dueDate: '2026-07-01',
                    daysPastDue: 27,
                    outstanding: '50000',
                    bucket: 'days1To30',
                  },
                ],
              },
            ],
          },
        }),
      },
    ]);
    renderWithQueryClient(<ScreenWithToasts />);

    const link = await screen.findByRole('link', { name: 'Open invoice INV-0007' });
    expect(link).toHaveAttribute('href', '/sales/invoices/inv-1');
    expect(screen.getByText('Jul 1, 2026')).toBeInTheDocument();
    expect(screen.getByText(/Reminders go out automatically/)).toBeInTheDocument();
  });

  it('asks before deactivating a policy and toasts afterwards', async () => {
    const stub = installApiStub([
      {
        method: 'POST',
        path: '/v1/dunning-policies/:policyId/deactivate',
        reply: () => ({ status: 200, body: policy('p1', 'Standard', false, [stage(1, 7)]) }),
      },
      ...baseRoutes([policy('p1', 'Standard', true, [stage(1, 7)])]),
    ]);
    const user = userEvent.setup();
    renderWithQueryClient(<ScreenWithToasts />);

    await user.click(await screen.findByRole('button', { name: 'More actions for Standard' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Deactivate…' }));

    const dialog = await screen.findByRole('dialog', { name: 'Deactivate this reminder policy?' });
    expect(stub.calls.some((call) => call.method === 'POST')).toBe(false);
    await user.click(within(dialog).getByRole('button', { name: 'Deactivate' }));

    await waitFor(() => {
      expect(stub.calls.some((call) => call.path.endsWith('/deactivate'))).toBe(true);
    });
    expect(await screen.findByText('Reminder policy deactivated')).toBeVisible();
  });
});
