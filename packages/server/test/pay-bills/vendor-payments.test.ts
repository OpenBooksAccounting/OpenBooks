import type { ListVendorPaymentsQuery, VendorPayment } from '@openbooks/shared-types';
import { beforeEach, describe, expect, it } from 'vitest';

import { approveBill, createBill } from '../../src/modules/bills';
import {
  buildPendingPayment,
  issuePendingPayment,
  listPendingPayments,
  listVendorPayments,
  setCheckOutput,
} from '../../src/modules/pay-bills';
import { recordPayment, voidPayment } from '../../src/modules/payments';
import { bufferToUuid } from '../db';
import {
  capturingCheckOutput,
  serviceSceneIn,
  useServiceDatabase,
  vendorIn,
  withContext,
  type ServiceScene,
} from './support';

/** The payments-made list: how each was paid, what it paid, and paging under every sort. */
const db = useServiceDatabase();

let s: ServiceScene;
let zenith: string;

async function bill(reference: string, amount: string, vendor = s.vendorUuid): Promise<string> {
  const created = await createBill(
    {
      contactId: vendor,
      issueDate: s.date,
      dueDate: '2026-03-01',
      reference,
      taxMode: 'exclusive',
      lines: [{ description: 'x', quantity: '1', unitAmount: amount, accountId: s.expense.uuid }],
    },
    s.ctx,
  );
  await approveBill(created.id, s.ctx);
  return created.id;
}

async function issue(
  rail: 'check' | 'ach' | 'wire',
  date: string,
  reference: string,
  amount: string,
  vendor = s.vendorUuid,
): Promise<string> {
  const billId = await bill(reference, amount, vendor);
  const pending = await buildPendingPayment(
    {
      contactId: vendor,
      bankAccountId: s.bankAccountUuid,
      rail,
      intents: [{ billId, payAmount: amount }],
    },
    s.ctx,
  );
  const outcome = await issuePendingPayment(pending.id, { date }, s.ctx);
  return outcome.paymentId ?? '';
}

const list = (query: ListVendorPaymentsQuery = {}) =>
  withContext(s.ctx, () => listVendorPayments(query, s.ctx));

const paid = (rows: readonly VendorPayment[]) =>
  rows.map((row) => row.bills.map((entry) => entry.reference).join('+'));

beforeEach(async () => {
  s = await serviceSceneIn(db);
  setCheckOutput(capturingCheckOutput());
  await withContext(s.ctx, async () => {
    zenith = bufferToUuid(await vendorIn(db, s.orgId, 'Zenith Paper'));
    await issue('check', '2026-01-10', 'A-1', '10000');
    await issue('ach', '2026-01-20', 'Z-1', '30000', zenith);
    await issue('wire', '2026-01-15', 'A-2', '20000');
    const voided = await issue('check', '2026-01-12', 'A-3', '50000');
    await voidPayment(voided, { date: '2026-01-13' }, s.ctx);

    const byHand = await bill('A-4', '7000');
    await recordPayment(
      {
        direction: 'made',
        contactId: s.vendorUuid,
        date: '2026-01-05',
        amount: '7000',
        accountId: s.bank.uuid,
        reference: 'CASH-9',
        allocations: [{ targetType: 'bill', targetId: byHand, amount: '7000' }],
      },
      s.ctx,
    );
  });
});

describe('listVendorPayments', () => {
  it('lists newest first with how each was paid and what it paid', async () => {
    const page = await list();

    expect(page.items.map((row) => [row.date, row.rail, row.reference, row.status])).toEqual([
      ['2026-01-20', 'ach', null, 'recorded'],
      ['2026-01-15', 'wire', null, 'recorded'],
      ['2026-01-12', 'check', '2', 'void'],
      ['2026-01-10', 'check', '1', 'recorded'],
      ['2026-01-05', null, 'CASH-9', 'recorded'],
    ]);
    // A void deletes the allocation; what it was issued for is still known.
    expect(paid(page.items)).toEqual(['Z-1', 'A-2', 'A-3', 'A-1', 'A-4']);
    expect(page).toMatchObject({ total: 5, totalAmount: '67000', hasVoided: true });
  });

  it('keeps one day’s payments in the order they were paid', async () => {
    await withContext(s.ctx, async () => {
      for (const reference of ['D-1', 'D-2', 'D-3', 'D-4']) {
        await issue('check', '2026-01-25', reference, '1000');
      }
    });
    expect(paid((await list({ q: 'D-' })).items)).toEqual(['D-4', 'D-3', 'D-2', 'D-1']);
  });

  it('totals the voided ones only when they are what was asked for', async () => {
    expect(await list({ status: 'void' })).toMatchObject({ total: 1, totalAmount: '50000' });
    expect(await list({ status: 'recorded' })).toMatchObject({
      total: 4,
      totalAmount: '67000',
      hasVoided: false,
    });
  });

  it('searches payee, check number and bill number, and filters by method and date', async () => {
    expect(paid((await list({ q: 'zenith' })).items)).toEqual(['Z-1']);
    expect(paid((await list({ q: 'a-3' })).items)).toEqual(['A-3']);
    expect(paid((await list({ q: 'cash' })).items)).toEqual(['A-4']);
    expect(paid((await list({ rail: 'check' })).items)).toEqual(['A-3', 'A-1']);
    expect(paid((await list({ from: '2026-01-11', to: '2026-01-15' })).items)).toEqual([
      'A-2',
      'A-3',
    ]);
  });

  it.each(['date', 'payee', 'rail', 'status', 'amount'] as const)(
    'pages through %s without skipping or repeating, both ways',
    async (sort) => {
      for (const order of ['asc', 'desc'] as const) {
        const whole = (await list({ sort, order })).items.map((row) => row.id);
        const paged: string[] = [];
        let cursor: string | null = null;
        do {
          const page = await list({
            sort,
            order,
            limit: 2,
            ...(cursor === null ? {} : { cursor }),
          });
          paged.push(...page.items.map((row) => row.id));
          cursor = page.nextCursor;
        } while (cursor !== null);
        expect(paged).toEqual(whole);
      }
    },
  );

  it('sorts methods as they read: ACH, check, wire, then the unrecorded', async () => {
    const rails = (await list({ sort: 'rail', order: 'asc' })).items.map((row) => row.rail);
    expect(rails).toEqual(['ach', 'check', 'check', 'wire', null]);
  });

  it('shows another org nothing', async () => {
    const other = await serviceSceneIn(db);
    expect(await withContext(other.ctx, () => listVendorPayments({}, other.ctx))).toEqual({
      items: [],
      nextCursor: null,
      total: 0,
      totalAmount: '0',
      hasVoided: false,
    });
  });
});

it('names the bill and its due date on a waiting payment', async () => {
  await withContext(s.ctx, async () => {
    const billId = await bill('W-1', '5000');
    await buildPendingPayment(
      {
        contactId: s.vendorUuid,
        bankAccountId: s.bankAccountUuid,
        rail: 'check',
        intents: [{ billId, payAmount: '5000' }],
      },
      s.ctx,
    );
    const [waiting] = (await listPendingPayments(s.ctx, { status: 'open' })).pendingPayments;
    expect(waiting?.intents).toMatchObject([
      { billId, billReference: 'W-1', billDueDate: '2026-03-01' },
    ]);
  });
});
