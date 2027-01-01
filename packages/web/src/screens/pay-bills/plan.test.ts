import { describe, expect, it } from 'vitest';

import { groupByPayee, planPayee, requestFor } from './plan';
import type { CreditOffer, LineInput, PanelBill } from './plan';

function bill(billId: string, outstanding: string, contactId = 'acme'): PanelBill {
  return {
    billId,
    contactId,
    payeeName: contactId,
    reference: billId,
    documentNumber: '1',
    outstanding,
  };
}

function line(target: PanelBill, patch: Partial<LineInput> = {}): LineInput {
  return { bill: target, settle: target.outstanding, offer: null, takeDiscount: true, ...patch };
}

const credit = (id: string, outstanding: string): CreditOffer => ({
  id,
  number: id,
  outstanding,
});

const NONE: ReadonlySet<string> = new Set();

describe('planPayee', () => {
  it('pays what is owed when nothing comes off', () => {
    const plan = planPayee([line(bill('A', '128450')), line(bill('B', '64200'))], [], NONE);
    expect(plan.cash).toBe('192650');
  });

  it('takes a discount and a credit off the cash, and the parts still make the bill', () => {
    const plan = planPayee(
      [line(bill('A', '100000'), { offer: { amount: '2000', accountId: 'disc' } })],
      [credit('CM-1', '15000')],
      NONE,
    );
    const [only] = plan.lines;
    expect(only).toMatchObject({ discount: '2000', cash: '83000' });
    expect(only?.credit?.id).toBe('CM-1');
  });

  it('offers neither on a part payment', () => {
    const plan = planPayee(
      [
        line(bill('A', '100000'), {
          settle: '50000',
          offer: { amount: '2000', accountId: 'disc' },
        }),
      ],
      [credit('CM-1', '15000')],
      NONE,
    );
    expect(plan.lines[0]).toMatchObject({
      discountAvailable: false,
      discount: '0',
      credit: null,
      cash: '50000',
    });
    expect(plan.usableCredits).toEqual([]);
  });

  it('leaves a declined credit on offer without using it', () => {
    const plan = planPayee(
      [line(bill('A', '100000'))],
      [credit('CM-1', '15000')],
      new Set(['CM-1']),
    );
    expect(plan.cash).toBe('100000');
    expect(plan.usableCredits.map((entry) => entry.id)).toEqual(['CM-1']);
  });

  it('puts each credit on a bill of its own, the largest on the largest', () => {
    const plan = planPayee(
      [line(bill('SMALL', '20000')), line(bill('BIG', '90000'))],
      [credit('ten', '10000'), credit('fifty', '50000')],
      NONE,
    );
    expect(plan.lines.map((entry) => [entry.bill.billId, entry.credit?.id, entry.cash])).toEqual([
      ['SMALL', 'ten', '10000'],
      ['BIG', 'fifty', '40000'],
    ]);
  });

  it('never leaves a payment of nothing: a credit worth the whole bill is set aside', () => {
    const plan = planPayee([line(bill('A', '15000'))], [credit('CM-1', '15000')], NONE);
    expect(plan.cash).toBe('15000');
    expect(plan.tooLarge.map((entry) => entry.id)).toEqual(['CM-1']);
  });

  it.each([
    [null, 'missing'],
    ['0', 'zero'],
    ['100001', 'too_much'],
  ] as const)('refuses to settle %s of a 1,000.00 bill', (settle, problem) => {
    const plan = planPayee([line(bill('A', '100000'), { settle })], [], NONE);
    expect(plan.lines[0]?.problem).toBe(problem);
    expect(requestFor(plan, new Map(), { bankAccountId: 'b', rail: 'check', memo: '' })).toBeNull();
  });
});

describe('requestFor', () => {
  it('names the discount’s account and the credit on the line they belong to', () => {
    const offer = { amount: '2000', accountId: 'disc' };
    const plan = planPayee(
      [line(bill('A', '100000'), { offer }), line(bill('B', '60000'))],
      [credit('CM-1', '15000')],
      NONE,
    );
    expect(
      requestFor(plan, new Map([['A', offer]]), {
        bankAccountId: 'bank',
        rail: 'ach',
        memo: ' Dec ',
      }),
    ).toEqual({
      contactId: 'acme',
      bankAccountId: 'bank',
      rail: 'ach',
      memo: 'Dec',
      intents: [
        {
          billId: 'A',
          payAmount: '83000',
          discountAmount: '2000',
          discountAccountId: 'disc',
          appliedVendorCreditId: 'CM-1',
        },
        { billId: 'B', payAmount: '60000' },
      ],
    });
  });
});

it('groups bills by payee in the order they were picked', () => {
  const groups = groupByPayee([bill('A', '1', 'x'), bill('B', '1', 'y'), bill('C', '1', 'x')]);
  expect(groups.map((group) => group.map((entry) => entry.billId))).toEqual([['A', 'C'], ['B']]);
});
