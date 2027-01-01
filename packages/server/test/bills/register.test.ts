import type { BillRegisterRow, ListBillRegisterQuery } from '@openbooks/shared-types';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  approveBill,
  billsSummary,
  createBill,
  getBill,
  listBillRegister,
  voidBill,
} from '../../src/modules/bills';
import { buildPendingPayment } from '../../src/modules/pay-bills';
import { recordPayment } from '../../src/modules/payments';
import { bufferToUuid } from '../db';
import {
  serviceSceneIn,
  useServiceDatabase,
  vendorIn,
  withContext,
  type ServiceScene,
} from '../pay-bills/support';

/**
 * The register restates in SQL what the bill services derive in TypeScript, so the
 * first thing held here is that they agree. The second is the paging: every sort, read
 * a page at a time in both directions, returns each bill once and in order.
 */
const db = useServiceDatabase();

const AS_OF = '2026-06-15';

let s: ServiceScene;
/** Bill ids by the name the tests use for them. */
let ids: Map<string, string>;

async function bill(
  name: string,
  input: { vendor?: string; due: string; amount: string; draft?: boolean },
): Promise<string> {
  const created = await createBill(
    {
      contactId: input.vendor ?? s.vendorUuid,
      issueDate: s.date,
      dueDate: input.due,
      reference: name,
      taxMode: 'exclusive',
      lines: [
        { description: name, quantity: '1', unitAmount: input.amount, accountId: s.expense.uuid },
      ],
    },
    s.ctx,
  );
  if (input.draft !== true) await approveBill(created.id, s.ctx);
  ids.set(name, created.id);
  return created.id;
}

async function pay(billId: string, amount: string, vendor = s.vendorUuid): Promise<void> {
  await recordPayment(
    {
      direction: 'made',
      contactId: vendor,
      date: s.date,
      amount,
      accountId: s.bank.uuid,
      allocations: [{ targetType: 'bill', targetId: billId, amount }],
    },
    s.ctx,
  );
}

const list = (query: ListBillRegisterQuery = {}) =>
  withContext(s.ctx, () => listBillRegister({ asOf: AS_OF, ...query }, s.ctx));

const names = (rows: readonly BillRegisterRow[]) => rows.map((row) => row.reference);

beforeEach(async () => {
  s = await serviceSceneIn(db);
  ids = new Map();
  await withContext(s.ctx, async () => {
    const zenith = bufferToUuid(await vendorIn(db, s.orgId, 'Zenith 100%_Paper'));
    await bill('LATE', { due: '2026-06-01', amount: '30000' });
    await bill('SOON', { due: '2026-06-20', amount: '50000', vendor: zenith });
    await bill('TODAY', { due: AS_OF, amount: '10000' });
    await pay(await bill('PART', { due: '2026-07-01', amount: '40000' }), '15000');
    await pay(await bill('PAID', { due: '2026-05-01', amount: '20000' }), '20000');
    await bill('DRAFT', { due: '2026-06-05', amount: '99000', draft: true });
    await voidBill(
      await bill('VOID', { due: '2026-05-02', amount: '70000' }),
      { date: s.date },
      s.ctx,
    );
    const queued = await bill('QUEUED', { due: '2026-06-02', amount: '60000' });
    await buildPendingPayment(
      {
        contactId: s.vendorUuid,
        bankAccountId: s.bankAccountUuid,
        rail: 'ach',
        intents: [{ billId: queued, payAmount: '60000' }],
      },
      s.ctx,
    );
  });
});

describe('listBillRegister', () => {
  it('leads with what can be paid now, then drafts, waiting, paid and void', async () => {
    const page = await list();

    expect(names(page.items)).toEqual([
      'LATE',
      'TODAY',
      'SOON',
      'PART',
      'DRAFT',
      'QUEUED',
      'PAID',
      'VOID',
    ]);
    expect(page.total).toBe(8);
    expect(page.nextCursor).toBeNull();
    expect(Object.fromEntries(page.items.map((row) => [row.reference, row.state]))).toEqual({
      LATE: 'overdue',
      // Due today is not overdue, the line the summary cards draw too.
      TODAY: 'unpaid',
      SOON: 'unpaid',
      PART: 'part_paid',
      DRAFT: 'draft',
      QUEUED: 'overdue',
      PAID: 'paid',
      VOID: 'void',
    });
  });

  it('agrees with the bill itself and with the summary cards', async () => {
    const { items } = await list();

    for (const row of items) {
      const single = await withContext(s.ctx, () => getBill(row.id, s.ctx));
      expect(row.gross).toBe(single.totals.gross);
      expect(row.outstanding).toBe(single.settlement.outstanding);
      expect(row.committed).toBe(single.committed);
      expect(row.documentNumber).toBe(single.documentNumber);
    }

    const summary = await withContext(s.ctx, () => billsSummary({ asOf: AS_OF }, s.ctx));
    const owed = (rows: readonly BillRegisterRow[]) =>
      rows.reduce((total, row) => total + BigInt(row.outstanding), 0n).toString();
    const open = await list({ state: 'open' });
    const overdue = await list({ state: 'overdue' });
    expect([open.total, owed(open.items)]).toEqual([summary.openCount, summary.totalUnpaid]);
    expect([overdue.total, owed(overdue.items)]).toEqual([
      summary.overdueCount,
      summary.totalOverdue,
    ]);
  });

  it('shows what a waiting payment leaves to pay', async () => {
    const queued = (await list({ q: 'QUEUED' })).items[0];
    expect(queued).toMatchObject({
      outstanding: '60000',
      committed: '60000',
      availableToPay: '0',
    });
  });

  const SORTED = {
    due: ['PAID', 'VOID', 'LATE', 'QUEUED', 'DRAFT', 'TODAY', 'SOON', 'PART'],
    owed: [0, 0, 10_000, 25_000, 30_000, 50_000, 60_000, 99_000],
    state: ['overdue', 'overdue', 'unpaid', 'unpaid', 'part_paid', 'draft', 'paid', 'void'],
  } as const;

  it.each(['asc', 'desc'] as const)('sorts by each column %s', async (order) => {
    const expected = <T>(values: readonly T[]): readonly T[] =>
      order === 'asc' ? values : [...values].reverse();

    expect(names((await list({ sort: 'due', order })).items)).toEqual(expected(SORTED.due));
    expect(
      (await list({ sort: 'owed', order })).items.map((row) =>
        Number(row.state === 'draft' ? row.gross : row.outstanding),
      ),
    ).toEqual(expected(SORTED.owed));
    expect((await list({ sort: 'state', order })).items.map((row) => row.state)).toEqual(
      expected(SORTED.state),
    );
    const payees = (await list({ sort: 'payee', order })).items.map((row) => row.payeeName);
    expect(payees.at(order === 'asc' ? -1 : 0)).toBe('Zenith 100%_Paper');
  });

  it.each(['priority', 'payee', 'due', 'state', 'owed'] as const)(
    'pages through %s without skipping or repeating, both ways',
    async (sort) => {
      for (const order of ['asc', 'desc'] as const) {
        const whole = names((await list({ sort, order })).items);
        const paged: (string | null)[] = [];
        let cursor: string | null = null;
        do {
          const page = await list({
            sort,
            order,
            limit: 3,
            ...(cursor === null ? {} : { cursor }),
          });
          expect(page.total).toBe(8);
          paged.push(...names(page.items));
          cursor = page.nextCursor;
        } while (cursor !== null);
        expect(paged).toEqual(whole);
      }
    },
  );

  it('searches the payee, the vendor’s number and ours, treating wildcards as text', async () => {
    expect(names((await list({ q: 'zenith' })).items)).toEqual(['SOON']);
    expect(names((await list({ q: '0%_P' })).items)).toEqual(['SOON']);
    expect((await list({ q: '%' })).total).toBe(1);
    expect(names((await list({ q: 'par' })).items)).toEqual(['PART']);
    const number = (await withContext(s.ctx, () => getBill(ids.get('LATE') ?? '', s.ctx)))
      .documentNumber;
    // Bill 1, and the payee whose name has a 1 in it.
    expect(names((await list({ q: number ?? '' })).items)).toEqual(['LATE', 'SOON']);
  });

  it('filters by vendor, and another org sees none of it', async () => {
    expect((await list({ contactId: s.vendorUuid })).total).toBe(7);

    const other = await serviceSceneIn(db);
    const theirs = await withContext(other.ctx, () =>
      listBillRegister({ contactId: s.vendorUuid }, other.ctx),
    );
    expect(theirs).toEqual({ items: [], nextCursor: null, total: 0 });
  });
});
