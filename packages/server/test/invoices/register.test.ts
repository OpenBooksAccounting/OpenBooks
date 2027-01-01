import type { InvoiceRegisterRow, ListInvoiceRegisterQuery } from '@openbooks/shared-types';
import { beforeEach, describe, expect, it } from 'vitest';

import { PermissionDeniedError } from '../../src/errors';
import {
  approveInvoice,
  createInvoice,
  getInvoice,
  listInvoices,
  voidInvoice,
} from '../../src/modules/invoices';
import { listInvoiceRegister } from '../../src/modules/invoices/register.service';
import { recordPayment } from '../../src/modules/payments';
import { bufferToUuid, newUuidBuffer } from '../db';

import { contactIn, scene, useServiceDatabase, withContext, type Scene } from './support';

/**
 * The register restates in SQL what the invoice services derive in TypeScript, so the
 * first thing held here is that they agree. The second is the paging.
 */
const db = useServiceDatabase();

const AS_OF = '2026-06-15';

let s: Scene;
let bank: string;
/** Invoice ids by the name the tests use for them. */
let ids: Map<string, string>;

async function invoice(
  name: string,
  input: { customer?: string; due: string; amount: string; draft?: boolean },
): Promise<string> {
  const created = await createInvoice(
    {
      contactId: input.customer ?? s.contact,
      issueDate: s.date,
      dueDate: input.due,
      reference: name,
      taxMode: 'exclusive',
      lines: [{ description: name, quantity: '1', unitAmount: input.amount, accountId: s.income }],
    },
    s.actor.ctx,
  );
  if (input.draft !== true) await approveInvoice(created.id, s.actor.ctx);
  ids.set(name, created.id);
  return created.id;
}

async function receive(invoiceId: string, amount: string): Promise<void> {
  await recordPayment(
    {
      direction: 'received',
      contactId: s.contact,
      date: s.date,
      amount,
      accountId: bank,
      allocations: [{ targetType: 'invoice', targetId: invoiceId, amount }],
    },
    s.actor.ctx,
  );
}

const idOf = (name: string) => ids.get(name) ?? '';

const list = (query: ListInvoiceRegisterQuery = {}) =>
  withContext(s.actor.ctx, () => listInvoiceRegister({ asOf: AS_OF, ...query }, s.actor.ctx));

const names = (rows: readonly InvoiceRegisterRow[]) => rows.map((row) => row.reference);

const row = async (name: string) => (await list({ q: name })).items[0];

beforeEach(async () => {
  s = await scene(db);
  ids = new Map();
  bank = (
    await db.factories.account({ orgId: s.actor.orgId, type: 'asset', normalBalance: 'debit' })
  ).uuid;
  await withContext(s.actor.ctx, async () => {
    const zenithId = await contactIn(db, s.actor.orgId, 'Zenith 100%_Paper');
    await db.app
      .updateTable('contacts')
      .set({ email: 'pay@zenith.test' })
      .where('id', '=', zenithId)
      .execute();
    await invoice('LATE', { due: '2026-06-01', amount: '30000' });
    await invoice('SOON', {
      due: '2026-06-20',
      amount: '50000',
      customer: bufferToUuid(zenithId),
    });
    await invoice('TODAY', { due: AS_OF, amount: '10000' });
    await receive(await invoice('PART', { due: '2026-07-01', amount: '40000' }), '15000');
    await receive(await invoice('PAID', { due: '2026-05-01', amount: '20000' }), '20000');
    await invoice('DRAFT', { due: '2026-06-05', amount: '99000', draft: true });
    await voidInvoice(
      await invoice('VOID', { due: '2026-05-02', amount: '70000' }),
      { date: s.date },
      s.actor.ctx,
    );
    // Ties on every sort key but the id.
    await invoice('TWIN', { due: '2026-06-01', amount: '30000' });
  });
});

describe('listInvoiceRegister', () => {
  it('leads with what is owed, then drafts, paid and void', async () => {
    const page = await list();

    expect(new Set(names(page.items).slice(0, 2))).toEqual(new Set(['LATE', 'TWIN']));
    expect(names(page.items).slice(2)).toEqual(['TODAY', 'SOON', 'PART', 'DRAFT', 'PAID', 'VOID']);
    expect(page.total).toBe(8);
    expect(page.nextCursor).toBeNull();
    expect(Object.fromEntries(page.items.map((item) => [item.reference, item.state]))).toEqual({
      LATE: 'overdue',
      TWIN: 'overdue',
      // Due today is not overdue.
      TODAY: 'unpaid',
      SOON: 'unpaid',
      PART: 'part_paid',
      DRAFT: 'draft',
      PAID: 'paid',
      VOID: 'void',
    });
    expect((await list({ asOf: '2026-06-16', q: 'TODAY' })).items[0]?.state).toBe('overdue');
  });

  it('agrees with the invoice itself and with the invoice feed', async () => {
    const { items } = await list();
    const feed = await withContext(s.actor.ctx, () => listInvoices({}, s.actor.ctx));

    for (const item of items) {
      const single = await withContext(s.actor.ctx, () => getInvoice(item.id, s.actor.ctx));
      const summary = feed.items.find((entry) => entry.id === item.id);
      expect(item.gross).toBe(single.totals.gross);
      expect(item.documentNumber).toBe(single.documentNumber);
      expect(item.outstanding).toBe(item.state === 'draft' ? '0' : single.settlement.outstanding);
      expect(item.outstanding).toBe(item.state === 'draft' ? '0' : summary?.settlement.outstanding);
      const status = { unpaid: 'approved', overdue: 'approved' } as Record<string, string>;
      expect(summary?.status).toBe(status[item.state] ?? item.state);
    }
    expect(await row('SOON')).toMatchObject({
      customerName: 'Zenith 100%_Paper',
      customerEmail: 'pay@zenith.test',
    });
    expect((await row('LATE'))?.customerEmail).toBeNull();
  });

  it('filters by state, and `open` is everything still owed', async () => {
    expect((await list({ state: 'open' })).total).toBe(5);
    expect(new Set(names((await list({ state: 'overdue' })).items))).toEqual(
      new Set(['LATE', 'TWIN']),
    );
    expect(names((await list({ state: 'part_paid' })).items)).toEqual(['PART']);
  });

  it.each(['asc', 'desc'] as const)('sorts by each column %s', async (order) => {
    const expected = <T>(values: readonly T[]): readonly T[] =>
      order === 'asc' ? values : [...values].reverse();

    expect((await list({ sort: 'due', order })).items.map((item) => item.dueDate)).toEqual(
      expected([
        '2026-05-01',
        '2026-05-02',
        '2026-06-01',
        '2026-06-01',
        '2026-06-05',
        AS_OF,
        '2026-06-20',
        '2026-07-01',
      ]),
    );
    expect(
      (await list({ sort: 'owed', order })).items.map((item) =>
        Number(item.state === 'draft' ? item.gross : item.outstanding),
      ),
    ).toEqual(expected([0, 0, 10_000, 25_000, 30_000, 30_000, 50_000, 99_000]));
    expect((await list({ sort: 'state', order })).items.map((item) => item.state)).toEqual(
      expected(['overdue', 'overdue', 'unpaid', 'unpaid', 'part_paid', 'draft', 'paid', 'void']),
    );
    const customers = (await list({ sort: 'customer', order })).items.map(
      (item) => item.customerName,
    );
    expect(customers.at(order === 'asc' ? -1 : 0)).toBe('Zenith 100%_Paper');
  });

  it.each(['priority', 'customer', 'due', 'state', 'owed'] as const)(
    'pages through %s without skipping or repeating, both ways',
    async (sort) => {
      for (const order of ['asc', 'desc'] as const) {
        const whole = (await list({ sort, order })).items.map((item) => item.id);
        const paged: string[] = [];
        let cursor: string | null = null;
        do {
          const page = await list({
            sort,
            order,
            limit: 1,
            ...(cursor === null ? {} : { cursor }),
          });
          expect(page.total).toBe(8);
          paged.push(...page.items.map((item) => item.id));
          cursor = page.nextCursor;
        } while (cursor !== null);
        expect(paged).toEqual(whole);
        expect(new Set(paged).size).toBe(8);
      }
    },
  );

  it('searches the customer and reference, treating wildcards as text', async () => {
    expect(names((await list({ q: 'zenith' })).items)).toEqual(['SOON']);
    expect(names((await list({ q: '0%_P' })).items)).toEqual(['SOON']);
    expect((await list({ q: '%' })).total).toBe(1);
    expect((await list({ q: '_' })).total).toBe(1);
    expect(names((await list({ q: 'par' })).items)).toEqual(['PART']);
  });

  it('finds an invoice by its number however it is typed', async () => {
    const number =
      (await withContext(s.actor.ctx, () => getInvoice(idOf('TODAY'), s.actor.ctx)))
        .documentNumber ?? '';

    for (const q of [`#${number}`, `INV-${number}`, `inv-000${number}`]) {
      expect(names((await list({ q })).items), q).toEqual(['TODAY']);
    }
    expect(names((await list({ q: number })).items)).toContain('TODAY');
  });

  describe('lastRemindedAt', () => {
    async function scheduled(name: string, sentAt: string, status = 'sent'): Promise<void> {
      const org_id = s.actor.orgId;
      const policy = newUuidBuffer();
      const stage = newUuidBuffer();
      await db.app
        .insertInto('dunning_policies')
        .values({ id: policy, org_id, name: 'Reminders' })
        .execute();
      await db.app
        .insertInto('dunning_stages')
        .values({
          id: stage,
          org_id,
          policy_id: policy,
          stage_number: 1,
          offset_days: 1,
          subject: 'x',
          body: 'x',
        })
        .execute();
      await db.app
        .insertInto('dunning_sends')
        .values({
          id: newUuidBuffer(),
          org_id,
          invoice_id: await invoiceBytes(name),
          stage_id: stage,
          recipient_email: 'a@example.test',
          status,
          sent_at: new Date(sentAt),
        })
        .execute();
    }

    async function delivered(name: string, sentAt: string, status = 'sent'): Promise<void> {
      await db.app
        .insertInto('invoice_deliveries')
        .values({
          id: newUuidBuffer(),
          org_id: s.actor.orgId,
          invoice_id: await invoiceBytes(name),
          recipient_email: 'a@example.test',
          artifact_storage_key: 'k',
          key_prefix: 'p',
          token_hash: Buffer.alloc(32),
          status,
          sent_at: new Date(sentAt),
        })
        .execute();
    }

    async function invoiceBytes(name: string): Promise<Buffer> {
      const found = await db.app
        .selectFrom('ar_documents')
        .select('id')
        .where('org_id', '=', s.actor.orgId)
        .where('reference', '=', name)
        .executeTakeFirstOrThrow();
      return found.id;
    }

    const reminded = async (name: string) => (await row(name))?.lastRemindedAt;

    it('is null when nothing chased the invoice', async () => {
      // Sent before and on the due date: delivering it, not reminding.
      await delivered('LATE', '2026-05-20T10:00:00.000Z');
      await delivered('LATE', '2026-06-01T23:00:00.000Z');
      await delivered('LATE', '2026-06-09T10:00:00.000Z', 'failed');
      await scheduled('LATE', '2026-06-09T10:00:00.000Z', 'failed');

      expect(await reminded('LATE')).toBeNull();
    });

    it('takes the later of a scheduled reminder and a late send', async () => {
      await scheduled('LATE', '2026-06-03T08:00:00.000Z');
      expect(await reminded('LATE')).toBe('2026-06-03T08:00:00.000Z');
      await delivered('LATE', '2026-06-08T09:30:00.123Z');
      expect(await reminded('LATE')).toBe('2026-06-08T09:30:00.123Z');

      await delivered('TWIN', '2026-06-02T09:00:00.000Z');
      expect(await reminded('TWIN')).toBe('2026-06-02T09:00:00.000Z');
      await scheduled('TWIN', '2026-06-04T09:00:00.000Z');
      expect(await reminded('TWIN')).toBe('2026-06-04T09:00:00.000Z');
    });

    it('is null once nothing is owed', async () => {
      await scheduled('PAID', '2026-05-03T08:00:00.000Z');
      await delivered('VOID', '2026-05-09T08:00:00.000Z');

      expect(await reminded('PAID')).toBeNull();
      expect(await reminded('VOID')).toBeNull();
    });
  });

  it('filters by customer, and another org sees none of it', async () => {
    expect((await list({ contactId: s.contact })).total).toBe(7);

    const other = await scene(db);
    for (const query of [{}, { contactId: s.contact }]) {
      const theirs = await withContext(other.actor.ctx, () =>
        listInvoiceRegister(query, other.actor.ctx),
      );
      expect(theirs).toEqual({ items: [], nextCursor: null, total: 0 });
    }
  });

  it('refuses a caller without invoices.read', async () => {
    const apOnly = await scene(db, 'apOnly');
    await expect(
      withContext(apOnly.actor.ctx, () => listInvoiceRegister({}, apOnly.actor.ctx)),
    ).rejects.toThrow(PermissionDeniedError);
  });
});
