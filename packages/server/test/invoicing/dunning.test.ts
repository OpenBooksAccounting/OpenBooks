import { describe, expect, it } from 'vitest';

import { uuidToBuffer } from '../../src/db';
import { approveInvoice, createInvoice } from '../../src/modules/invoices';
import {
  createDunningPolicy,
  getDunningPolicy,
  listDunningPolicies,
  updateDunningPolicy,
} from '../../src/modules/invoicing/dunning/dunning.service';
import { runDunning } from '../../src/modules/invoicing/dunning/engine';
import { recordPayment } from '../../src/modules/payments';
import { captureEmail } from '../members/support';

import type { DunningScene } from './support';
import { dunningScene, useServiceDatabase, withContext } from './support';

/**
 * The dunning sweep against real MySQL (spec §11 — never SQLite, never mocks).
 *
 * `runDunning` is called directly, with a hand-built context — exactly the
 * shape production reaches it in from `worker.ts`'s `runAsAutomation`, minus
 * the queue and the scheduler (`modules/scheduling`, OB-127) neither of which
 * this suite needs: `runDunning` itself carries no dependency on either, see
 * `engine.ts`'s header.
 *
 * `captureEmail` is imported from `test/members/support.ts` rather than
 * duplicated — the real `log` email adapter over a capture stream is the one
 * deliberately shared test seam (that file's header), reached the same way by
 * `test/enforcement/*` and `test/transport/v1-m2.test.ts`.
 */
const db = useServiceDatabase();
const capture = captureEmail();

async function approvedOverdueInvoice(
  scene: DunningScene,
  issueDate: string,
  dueDate: string,
): Promise<string> {
  return withContext(scene.actor.ctx, async () => {
    const invoice = await createInvoice({
      contactId: scene.contact,
      issueDate,
      dueDate,
      taxMode: 'exclusive',
      lines: [
        {
          description: 'Consulting',
          quantity: '1',
          unitAmount: '10000',
          accountId: scene.income,
        },
      ],
    });
    const approved = await approveInvoice(invoice.id);
    return approved.id;
  });
}

async function sentRows(orgId: Buffer, invoiceId: Buffer) {
  return db.app
    .selectFrom('dunning_sends')
    .select(['id', 'status', 'recipient_email'])
    .where('org_id', '=', orgId)
    .where('invoice_id', '=', invoiceId)
    .execute();
}

describe('runDunning', () => {
  it('sends the due stage for an overdue invoice and records the send', async () => {
    const scene = await dunningScene(db);
    const invoiceId = await approvedOverdueInvoice(scene, '2026-01-05', '2026-01-15');

    await withContext(scene.actor.ctx, async () => {
      await createDunningPolicy({
        name: 'Standard',
        stages: [
          {
            stageNumber: 1,
            offsetDays: 0,
            subject: 'Your invoice is overdue',
            body: 'Please settle your outstanding invoice at your earliest convenience.',
          },
        ],
      });

      // 17 days after the due date — well past a zero-offset stage.
      await runDunning('2026-02-01', scene.actor.ctx);
    });

    const message = capture.to(scene.contactEmail);
    expect(message.subject).toBe('Your invoice is overdue');
    expect(message.text).toBe(
      'Please settle your outstanding invoice at your earliest convenience.',
    );

    const rows = await sentRows(scene.actor.orgId, uuidToBuffer(invoiceId));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: 'sent', recipient_email: scene.contactEmail });
  });

  it('does not send the same stage twice on a second sweep', async () => {
    const scene = await dunningScene(db);
    const invoiceId = await approvedOverdueInvoice(scene, '2026-01-05', '2026-01-15');

    await withContext(scene.actor.ctx, async () => {
      await createDunningPolicy({
        name: 'Standard',
        stages: [{ stageNumber: 1, offsetDays: 0, subject: 'Reminder', body: 'Please pay.' }],
      });

      await runDunning('2026-02-01', scene.actor.ctx);
      // A second sweep on a later date: the stage already sent must not resend,
      // even though it is still (of course) due.
      await runDunning('2026-02-15', scene.actor.ctx);
    });

    expect(capture.sent().filter((message) => message.to === scene.contactEmail)).toHaveLength(1);

    const rows = await sentRows(scene.actor.orgId, uuidToBuffer(invoiceId));
    expect(rows).toHaveLength(1);
  });

  it('does not dun a fully paid invoice', async () => {
    const scene = await dunningScene(db);
    const invoiceId = await approvedOverdueInvoice(scene, '2026-01-05', '2026-01-15');

    await withContext(scene.actor.ctx, async () => {
      const cash = await db.factories.account({
        orgId: scene.actor.orgId,
        name: 'Cash',
        type: 'asset',
        normalBalance: 'debit',
      });

      await recordPayment({
        direction: 'received',
        contactId: scene.contact,
        date: '2026-01-20',
        amount: '10000',
        accountId: cash.uuid,
        allocations: [{ targetType: 'invoice', targetId: invoiceId, amount: '10000' }],
      });

      await createDunningPolicy({
        name: 'Standard',
        stages: [{ stageNumber: 1, offsetDays: 0, subject: 'Reminder', body: 'Please pay.' }],
      });

      await runDunning('2026-02-01', scene.actor.ctx);
    });

    expect(capture.sent().filter((message) => message.to === scene.contactEmail)).toHaveLength(0);

    const rows = await sentRows(scene.actor.orgId, uuidToBuffer(invoiceId));
    expect(rows).toHaveLength(0);
  });
});

const LADDER = [7, 21, 45].map((offsetDays, index) => ({
  stageNumber: index + 1,
  offsetDays,
  subject: `Reminder at ${String(offsetDays)}`,
  body: 'Please pay.',
}));

function subjectsTo(email: string): readonly string[] {
  return capture
    .sent()
    .filter((message) => message.to === email)
    .map((message) => message.subject);
}

describe('runDunning: up the schedule, never back down', () => {
  it('does not follow the last reminder with the gentler ones it skipped', async () => {
    const scene = await dunningScene(db);
    await approvedOverdueInvoice(scene, '2026-01-01', '2026-01-10');

    await withContext(scene.actor.ctx, async () => {
      await createDunningPolicy({ name: 'Standard', stages: LADDER });
      // First switched on when the invoice is already past every step.
      for (const date of ['2026-03-20', '2026-03-21', '2026-03-22']) {
        await runDunning(date, scene.actor.ctx);
      }
    });

    expect(subjectsTo(scene.contactEmail)).toEqual(['Reminder at 45']);
  });

  it('sends each reminder once as the invoice gets later', async () => {
    const scene = await dunningScene(db);
    await approvedOverdueInvoice(scene, '2026-01-01', '2026-01-10');

    await withContext(scene.actor.ctx, async () => {
      await createDunningPolicy({ name: 'Standard', stages: LADDER });
      for (const date of ['2026-01-16', '2026-01-17', '2026-01-18', '2026-01-31', '2026-02-24']) {
        await runDunning(date, scene.actor.ctx);
      }
    });

    expect(subjectsTo(scene.contactEmail)).toEqual([
      'Reminder at 7',
      'Reminder at 21',
      'Reminder at 45',
    ]);
  });
});

describe('changing a schedule that has already sent reminders', () => {
  it('saves new wording, and does not send the same reminder again', async () => {
    const scene = await dunningScene(db);
    await approvedOverdueInvoice(scene, '2026-01-01', '2026-01-10');

    await withContext(scene.actor.ctx, async () => {
      const policy = await createDunningPolicy({ name: 'Standard', stages: LADDER });
      await runDunning('2026-01-20', scene.actor.ctx);

      const updated = await updateDunningPolicy(policy.id, {
        stages: LADDER.map((stage) => ({ ...stage, subject: `New ${String(stage.offsetDays)}` })),
      });
      expect(updated.stages.map((stage) => stage.subject)).toEqual(['New 7', 'New 21', 'New 45']);

      await runDunning('2026-01-21', scene.actor.ctx);
      await runDunning('2026-02-01', scene.actor.ctx);
    });

    expect(subjectsTo(scene.contactEmail)).toEqual(['Reminder at 7', 'New 21']);
  });

  it('takes a reminder that has been sent off the schedule and keeps the record of it', async () => {
    const scene = await dunningScene(db);
    const invoiceId = await approvedOverdueInvoice(scene, '2026-01-01', '2026-01-10');

    await withContext(scene.actor.ctx, async () => {
      const policy = await createDunningPolicy({ name: 'Standard', stages: LADDER });
      await runDunning('2026-01-20', scene.actor.ctx);

      const [, second, third] = LADDER;
      if (second === undefined || third === undefined) throw new Error('unreachable');
      await updateDunningPolicy(policy.id, {
        stages: [
          { ...second, stageNumber: 1 },
          { ...third, stageNumber: 2 },
        ],
      });
      const read = await getDunningPolicy(policy.id);
      expect(read.stages.map((stage) => [stage.stageNumber, stage.offsetDays])).toEqual([
        [1, 21],
        [2, 45],
      ]);

      await runDunning('2026-02-01', scene.actor.ctx);
    });

    expect(subjectsTo(scene.contactEmail)).toEqual(['Reminder at 7', 'Reminder at 21']);
    expect(await sentRows(scene.actor.orgId, uuidToBuffer(invoiceId))).toHaveLength(2);
  });

  it('can be reordered and added to in one save', async () => {
    const scene = await dunningScene(db);
    await approvedOverdueInvoice(scene, '2026-01-01', '2026-01-10');

    await withContext(scene.actor.ctx, async () => {
      const policy = await createDunningPolicy({ name: 'Standard', stages: LADDER });
      await runDunning('2026-02-01', scene.actor.ctx);
      const updated = await updateDunningPolicy(policy.id, {
        stages: [3, 7, 21, 45].map((offsetDays, index) => ({
          stageNumber: index + 1,
          offsetDays,
          subject: `Step ${String(offsetDays)}`,
          body: 'Please pay.',
        })),
      });
      expect(updated.stages.map((stage) => stage.offsetDays)).toEqual([3, 7, 21, 45]);
      await runDunning('2026-02-02', scene.actor.ctx);
    });

    expect(subjectsTo(scene.contactEmail)).toEqual(['Reminder at 21']);
  });

  it('refuses two reminders on the same day', async () => {
    const scene = await dunningScene(db);
    await withContext(scene.actor.ctx, async () => {
      await expect(
        createDunningPolicy({
          name: 'Twice',
          stages: [
            { stageNumber: 1, offsetDays: 7, subject: 'A', body: 'A' },
            { stageNumber: 2, offsetDays: 7, subject: 'B', body: 'B' },
          ],
        }),
      ).rejects.toMatchObject({ details: { issues: [{ path: 'stages.1.offsetDays' }] } });
    });
  });
});

describe('one schedule at a time', () => {
  const only = (subject: string) => [
    { stageNumber: 1, offsetDays: 1, subject, body: 'Please pay.' },
  ];

  it('creating or turning one on turns the others off', async () => {
    const scene = await dunningScene(db);
    await withContext(scene.actor.ctx, async () => {
      const first = await createDunningPolicy({ name: 'First', stages: only('First') });
      const second = await createDunningPolicy({ name: 'Second', stages: only('Second') });
      const active = async () =>
        (await listDunningPolicies({})).items.filter((p) => p.isActive).map((p) => p.id);

      expect(await active()).toEqual([second.id]);
      await updateDunningPolicy(first.id, { isActive: true });
      expect(await active()).toEqual([first.id]);
      // Editing one that is off leaves the one that is on alone.
      await updateDunningPolicy(second.id, { name: 'Renamed' });
      expect(await active()).toEqual([first.id]);
    });
  });

  it('a customer gets one email even if two were left active from before', async () => {
    const scene = await dunningScene(db);
    await approvedOverdueInvoice(scene, '2026-01-01', '2026-01-10');

    await withContext(scene.actor.ctx, async () => {
      await createDunningPolicy({ name: 'Old', stages: only('Old') });
      await createDunningPolicy({ name: 'New', stages: only('New') });
      await db.app
        .updateTable('dunning_policies')
        .set({ is_active: 1 })
        .where('org_id', '=', scene.actor.orgId)
        .execute();
      await runDunning('2026-02-01', scene.actor.ctx);
    });

    expect(subjectsTo(scene.contactEmail)).toEqual(['New']);
  });

  it('replacing the schedule does not remind someone again for a step they have passed', async () => {
    const scene = await dunningScene(db);
    await approvedOverdueInvoice(scene, '2026-01-01', '2026-01-10');

    await withContext(scene.actor.ctx, async () => {
      await createDunningPolicy({ name: 'Old', stages: LADDER });
      await runDunning('2026-02-01', scene.actor.ctx);
      await createDunningPolicy({ name: 'New', stages: LADDER });
      await runDunning('2026-02-02', scene.actor.ctx);
    });

    expect(subjectsTo(scene.contactEmail)).toEqual(['Reminder at 21']);
  });
});
