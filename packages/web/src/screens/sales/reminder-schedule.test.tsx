import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';

import { ToastProvider, Toaster } from '../../components';
import { apiError, installApiStub, renderWithQueryClient } from '../pay-bills/test-support';
import type { ApiStub, StubRoute } from '../pay-bills/test-support';
import type { DunningPolicy, DunningStage } from '../dunning/queries';

// After the stub server has replaced `fetch`, which the API client captures on import.
const { ReminderSchedule } = await import('./reminder-schedule');

/** One schedule per company: which one is shown, and exactly what saving it sends. */
function Harness(): ReactElement {
  const [open, setOpen] = useState(false);
  return (
    <ToastProvider>
      <ReminderSchedule open={open} onOpenChange={setOpen} />
      <Toaster />
    </ToastProvider>
  );
}

function stage(
  stageNumber: number,
  offsetDays: number,
  lateFeeMinor: string | null = null,
): DunningStage {
  return {
    stageNumber,
    offsetDays,
    subject: `Subject ${String(offsetDays)}`,
    body: `Body ${String(offsetDays)}`,
    lateFeeMinor,
  };
}

function policy(id: string, isActive: boolean, stages: DunningStage[]): DunningPolicy {
  return { id, name: id, isActive, stages };
}

function open(
  policies: readonly DunningPolicy[],
  routes: readonly StubRoute[] = [],
  permissions: readonly string[] = ['invoices.read', 'invoices.send'],
): ApiStub {
  const saved: StubRoute['reply'] = () => ({ status: 200, body: policy('p', true, []) });
  const stub = installApiStub([
    ...routes,
    {
      method: 'GET',
      path: '/v1/auth/me',
      reply: () => ({
        status: 200,
        body: {
          user: { id: 'u', email: 'pat@example.test', displayName: 'Pat' },
          activeOrgId: 'o',
          permissions,
          memberships: [],
        },
      }),
    },
    {
      method: 'GET',
      path: '/v1/dunning-policies',
      reply: () => ({ status: 200, body: { items: policies, nextCursor: null } }),
    },
    { method: 'POST', path: '/v1/dunning-policies', reply: saved },
    { method: 'PATCH', path: '/v1/dunning-policies/:policyId', reply: saved },
  ]);
  renderWithQueryClient(<Harness />);
  return stub;
}

const writes = (stub: ApiStub) => stub.calls.filter((call) => call.method !== 'GET');

/** The nth reminder's day field. */
function dayField(panel: HTMLElement, index: number): HTMLElement {
  const field = within(panel).getAllByLabelText(/^Days after the due date/)[index];
  if (field === undefined) throw new Error(`There is no reminder ${String(index + 1)}.`);
  return field;
}

async function openPanel(name: 'Change' | 'Set up') {
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name }));
  const panel = await screen.findByRole('dialog', { name: 'Payment reminders' });
  return { user, panel };
}

describe('the reminder strip', () => {
  it('describes the last active schedule', async () => {
    open([
      policy('old', true, [stage(1, 3)]),
      policy('current', true, [stage(1, 7), stage(2, 21), stage(3, 45)]),
      policy('paused', false, [stage(1, 90)]),
    ]);

    expect(await screen.findByText('Reminders are on.')).toBeInTheDocument();
    expect(
      screen.getByText(/Late invoices get an email 7, 21 and 45 days after the due date\./),
    ).toBeInTheDocument();
  });

  it('says reminders are off and offers to set them up', async () => {
    open([]);
    expect(await screen.findByText('Reminders are off.')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Set up' })).toBeInTheDocument();
  });

  it('offers no change without permission to send', async () => {
    open([policy('p', true, [stage(1, 7)])], [], ['invoices.read']);
    expect(await screen.findByText('Reminders are on.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Change' })).toBeNull();
  });

  it('reports a failed load with a retry', async () => {
    open(
      [],
      [
        {
          method: 'GET',
          path: '/v1/dunning-policies',
          reply: () => ({ status: 500, body: apiError('internal_error', 'No.') }),
        },
      ],
    );
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});

describe('the reminder panel', () => {
  it('creates the three default reminders, numbered in day order, with one key', async () => {
    const stub = open([]);
    const { user, panel } = await openPanel('Set up');
    await user.click(within(panel).getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Reminders saved')).toBeVisible();
    const [post] = writes(stub);
    expect(post?.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
    const body = post?.body as { name: string; stages: DunningStage[] };
    expect(body.name).toBe('Payment reminders');
    expect(body.stages.map((entry) => [entry.stageNumber, entry.offsetDays])).toEqual([
      [1, 7],
      [2, 21],
      [3, 45],
    ]);
  });

  it('creates nothing while the tick is off on a new schedule', async () => {
    const stub = open([]);
    const { user, panel } = await openPanel('Set up');
    await user.click(
      within(panel).getByRole('checkbox', { name: 'Email reminders automatically' }),
    );

    expect(within(panel).getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(within(panel).getByText(/to turn reminders on/)).toBeInTheDocument();
    expect(writes(stub)).toHaveLength(0);
  });

  it('sorts by day on save and sends a late fee back unchanged', async () => {
    const stub = open([policy('p1', true, [stage(1, 7, '500'), stage(2, 30)])]);
    const { user, panel } = await openPanel('Change');
    await user.clear(dayField(panel, 0));
    await user.type(dayField(panel, 0), '60');
    await user.click(within(panel).getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(writes(stub)).toHaveLength(1);
    });
    expect(writes(stub)[0]?.method).toBe('PATCH');
    expect(writes(stub)[0]?.body).toEqual({
      isActive: true,
      stages: [stage(1, 30), { ...stage(2, 7, '500'), offsetDays: 60 }],
    });
  });

  it('turns reminders off', async () => {
    const stub = open([policy('p1', true, [stage(1, 7)])]);
    const { user, panel } = await openPanel('Change');
    await user.click(
      within(panel).getByRole('checkbox', { name: 'Email reminders automatically' }),
    );
    await user.click(within(panel).getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Reminders turned off')).toBeVisible();
    expect(writes(stub)[0]?.body).toEqual({ isActive: false, stages: [stage(1, 7)] });
  });

  it('keeps a saved before-due reminder but refuses a new one, and repeated days', async () => {
    const stub = open([policy('p1', true, [stage(1, -3), stage(2, 7)])]);
    const { user, panel } = await openPanel('Change');
    const late = dayField(panel, 1);
    expect(dayField(panel, 0)).toHaveValue('-3');

    await user.clear(late);
    await user.type(late, '0');
    await user.click(within(panel).getByRole('button', { name: 'Save' }));
    expect(within(panel).getByText(/Enter a whole number from 1/)).toBeInTheDocument();
    expect(writes(stub)).toHaveLength(0);

    await user.clear(late);
    await user.type(late, '7');
    await user.click(within(panel).getByRole('button', { name: 'Add a reminder' }));
    const added = dayField(panel, 2);
    expect(added).toHaveValue('21');
    await user.clear(added);
    await user.type(added, '7');
    expect(within(panel).getByText(/already goes out on that day/)).toBeInTheDocument();

    await user.click(within(panel).getByRole('button', { name: 'Remove reminder 3' }));
    await user.click(within(panel).getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(writes(stub)).toHaveLength(1);
    });
    expect(writes(stub)[0]?.body).toEqual({
      isActive: true,
      stages: [stage(1, -3), stage(2, 7)],
    });
  });

  it('requires a message and shows a refusal in the panel', async () => {
    const stub = open(
      [policy('p1', true, [stage(1, 7)])],
      [
        {
          method: 'PATCH',
          path: '/v1/dunning-policies/:policyId',
          reply: () => ({ status: 403, body: apiError('permission_denied', 'Not allowed.') }),
        },
      ],
    );
    const { user, panel } = await openPanel('Change');
    const message = within(panel).getByLabelText(/^Message/);
    await user.clear(message);
    await user.click(within(panel).getByRole('button', { name: 'Save' }));
    expect(within(panel).getByText('Enter a message.')).toBeInTheDocument();
    expect(writes(stub)).toHaveLength(0);

    await user.type(message, 'Please pay.');
    await user.click(within(panel).getByRole('button', { name: 'Save' }));
    expect(await within(panel).findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Payment reminders' })).toBeInTheDocument();
  });
});
