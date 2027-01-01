import type { CustomerPayment, ListCustomerPaymentsQuery } from '@openbooks/shared-types';
import { beforeEach, describe, expect, it } from 'vitest';

import { PermissionDeniedError } from '../../src/errors';
import { recordPayment, voidPayment } from '../../src/modules/payments';
import { listCustomerPayments } from '../../src/modules/payments/customer-payments.service';

import {
  documentIn,
  sceneIn,
  useServiceDatabase,
  withContext,
  type DocumentFixture,
  type Scene,
} from './support';

/** The payments-received list: what each was applied to, what is left, and paging. */
const db = useServiceDatabase();

let s: Scene;
let first: DocumentFixture;
let second: DocumentFixture;
let numbers: Map<string, string>;

async function receive(
  reference: string,
  input: {
    date: string;
    amount: string;
    contact?: string;
    applied?: readonly [DocumentFixture, string][];
  },
): Promise<string> {
  const payment = await recordPayment(
    {
      direction: 'received',
      contactId: input.contact ?? s.contact.uuid,
      date: input.date,
      amount: input.amount,
      accountId: s.bank.uuid,
      reference,
      allocations: (input.applied ?? []).map(([target, amount]) => ({
        targetType: 'invoice' as const,
        targetId: target.uuid,
        amount,
      })),
    },
    s.ctx,
  );
  return payment.id;
}

const list = (query: ListCustomerPaymentsQuery = {}) =>
  withContext(s.ctx, () => listCustomerPayments(query, s.ctx));

const refs = (rows: readonly CustomerPayment[]) => rows.map((row) => row.reference);

async function numberOf(document: DocumentFixture): Promise<string> {
  const found = await db.app
    .selectFrom('ar_documents')
    .select('sequence_number')
    .where('org_id', '=', s.orgId)
    .where('id', '=', document.id)
    .executeTakeFirstOrThrow();
  return String(found.sequence_number);
}

beforeEach(async () => {
  s = await sceneIn(db);
  first = await documentIn(db, s, 'invoice', { amountMinor: 30_000n });
  second = await documentIn(db, s, 'invoice', { amountMinor: 20_000n });
  const theirs = await documentIn(db, s, 'invoice', { contactId: s.other.id });
  numbers = new Map([
    ['first', await numberOf(first)],
    ['second', await numberOf(second)],
  ]);
  await withContext(s.ctx, async () => {
    await receive('FULL', {
      date: '2026-01-20',
      amount: '25000',
      // Out of number order, to be listed in it.
      applied: [
        [second, '20000'],
        [first, '5000'],
      ],
    });
    await receive('PART', { date: '2026-01-15', amount: '30000', applied: [[first, '10000']] });
    await receive('LOOSE_1%', { date: '2026-01-10', amount: '25000', contact: s.other.uuid });
    const voided = await receive('GONE', {
      date: '2026-01-12',
      amount: '50000',
      contact: s.other.uuid,
      applied: [[theirs, '10000']],
    });
    await voidPayment(voided, { date: '2026-01-13' }, s.ctx);
    // Ties with PART on date, customer, state and amount.
    await receive('TWIN', { date: '2026-01-15', amount: '30000' });
  });
});

describe('listCustomerPayments', () => {
  it('lists newest first with what is applied and what is left', async () => {
    const page = await list();

    expect(refs(page.items)).toEqual(['FULL', 'TWIN', 'PART', 'GONE', 'LOOSE_1%']);
    expect(page.items.map((row) => [row.state, row.unapplied])).toEqual([
      ['applied', '0'],
      ['to_apply', '30000'],
      ['to_apply', '20000'],
      ['void', '0'],
      ['to_apply', '25000'],
    ]);
    expect(page.items[0]?.invoices).toEqual([
      { invoiceId: first.uuid, documentNumber: numbers.get('first') },
      { invoiceId: second.uuid, documentNumber: numbers.get('second') },
    ]);
    expect(page.items[3]?.invoices).toEqual([]);
    expect(page).toMatchObject({ total: 5, totalAmount: '110000', hasVoided: true });
  });

  it('totals the voided ones only when they are what was asked for', async () => {
    expect(await list({ state: 'void' })).toMatchObject({ total: 1, totalAmount: '50000' });
    expect(await list({ state: 'to_apply' })).toMatchObject({
      total: 3,
      totalAmount: '85000',
      hasVoided: false,
    });
    expect(refs((await list({ state: 'applied' })).items)).toEqual(['FULL']);
  });

  it('searches the customer, reference and applied invoice numbers', async () => {
    expect(refs((await list({ q: 'beta' })).items)).toEqual(['GONE', 'LOOSE_1%']);
    expect(refs((await list({ q: 'twi' })).items)).toEqual(['TWIN']);
    expect(refs((await list({ q: '_1%' })).items)).toEqual(['LOOSE_1%']);
    expect((await list({ q: '%' })).total).toBe(1);
    const number = numbers.get('second') ?? '';
    for (const q of [`#${number}`, `INV-${number}`]) {
      expect(refs((await list({ q })).items), q).toEqual(['FULL']);
    }
    expect(refs((await list({ q: number })).items)).toContain('FULL');
  });

  it('filters by customer and date', async () => {
    expect(refs((await list({ contactId: s.other.uuid })).items)).toEqual(['GONE', 'LOOSE_1%']);
    expect(refs((await list({ from: '2026-01-11', to: '2026-01-15' })).items)).toEqual([
      'TWIN',
      'PART',
      'GONE',
    ]);
  });

  it.each(['date', 'customer', 'state', 'amount'] as const)(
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
            limit: 1,
            ...(cursor === null ? {} : { cursor }),
          });
          paged.push(...page.items.map((row) => row.id));
          cursor = page.nextCursor;
        } while (cursor !== null);
        expect(paged).toEqual(whole);
        expect(new Set(paged).size).toBe(5);
      }
    },
  );

  it('sorts states and amounts', async () => {
    expect((await list({ sort: 'state', order: 'asc' })).items.map((row) => row.state)).toEqual([
      'applied',
      'to_apply',
      'to_apply',
      'to_apply',
      'void',
    ]);
    expect((await list({ sort: 'amount', order: 'asc' })).items.map((row) => row.amount)).toEqual([
      '25000',
      '25000',
      '30000',
      '30000',
      '50000',
    ]);
  });

  it('shows another org nothing', async () => {
    const other = await sceneIn(db);
    for (const query of [{}, { contactId: s.contact.uuid }]) {
      expect(await withContext(other.ctx, () => listCustomerPayments(query, other.ctx))).toEqual({
        items: [],
        nextCursor: null,
        total: 0,
        totalAmount: '0',
        hasVoided: false,
      });
    }
  });

  it('refuses a caller without payments_received.read', async () => {
    const apOnly = await sceneIn(db, 'apOnly');
    await expect(
      withContext(apOnly.ctx, () => listCustomerPayments({}, apOnly.ctx)),
    ).rejects.toThrow(PermissionDeniedError);
  });
});
