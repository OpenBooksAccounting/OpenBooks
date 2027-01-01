import { describe, expect, it } from 'vitest';

import { planReceipt } from './plan';
import type { CreditOffer, PlanInput } from './plan';
import type { PanelInvoice } from './receive-panel';

function invoice(id: string, outstanding: string, dueDate: string): PanelInvoice {
  return {
    invoiceId: id,
    contactId: 'c',
    customerName: 'Acme',
    documentNumber: id,
    dueDate,
    outstanding,
  };
}

const credit = (id: string, outstanding: string, issueDate = '2026-11-01'): CreditOffer => ({
  creditNoteId: id,
  issueDate,
  outstanding,
});

const OLD = invoice('INV-1', '10000', '2026-11-01');
const NEW = invoice('INV-2', '20000', '2026-12-01');

function plan(patch: Partial<PlanInput> = {}): ReturnType<typeof planReceipt> {
  return planReceipt({
    contactId: 'c',
    invoices: [NEW, OLD],
    credits: [],
    useCredit: true,
    typed: undefined,
    reference: '',
    ...patch,
  });
}

describe('planReceipt', () => {
  it('pays the oldest due first and leaves the rest owed', () => {
    const result = plan({ typed: '15000' });
    expect(result.allocations).toEqual([
      { invoiceId: 'INV-1', amount: '10000' },
      { invoiceId: 'INV-2', amount: '5000' },
    ]);
    expect(result.lines.map((line) => line.left)).toEqual(['0', '15000']);
    expect(result.leftover).toBe('0');
  });

  it('spends the oldest, then smallest, credit first and splits it across invoices', () => {
    const result = plan({
      credits: [
        credit('late', '1000', '2026-12-20'),
        credit('big', '9000'),
        credit('small', '4000'),
      ],
    });
    expect(result.credits).toEqual([
      { creditNoteId: 'small', invoiceId: 'INV-1', amount: '4000' },
      { creditNoteId: 'big', invoiceId: 'INV-1', amount: '6000' },
      { creditNoteId: 'big', invoiceId: 'INV-2', amount: '3000' },
      { creditNoteId: 'late', invoiceId: 'INV-2', amount: '1000' },
    ]);
    expect(result.amount).toBe('16000');
    expect(result.allocations).toEqual([{ invoiceId: 'INV-2', amount: '16000' }]);
  });

  it('never uses more credit than is owed', () => {
    const result = plan({ credits: [credit('k', '50000')] });
    expect(result.creditOffered).toBe('30000');
    expect(result.amount).toBe('0');
    expect(result.problem).toBeNull();
    expect(result.receipt).toMatchObject({ amount: '0', allocations: [] });
  });

  it('follows the credit tick until an amount is typed', () => {
    const credits = [credit('k', '5000')];
    expect(plan({ credits }).amount).toBe('25000');
    expect(plan({ credits, useCredit: false }).amount).toBe('30000');
    expect(plan({ credits, useCredit: false, typed: '100' }).amount).toBe('100');
  });

  it('keeps money beyond what is owed as credit, in exact cents', () => {
    const result = plan({ typed: '900719925474099300' });
    expect(result.leftover).toBe('900719925474069300');
    expect(result.problem).toBeNull();
  });

  it('refuses an empty amount, and a zero one that settles nothing', () => {
    expect(plan({ typed: null }).problem).toBe('missing');
    expect(plan({ typed: '0' }).problem).toBe('zero');
    expect(plan({ typed: '0' }).receipt).toBeNull();
    expect(plan({ invoices: [] }).problem).toBe('missing');
  });

  it('builds the receipt without the parts that are empty', () => {
    expect(plan({ invoices: [OLD], reference: '  Check 7 ' }).receipt).toEqual({
      contactId: 'c',
      amount: '10000',
      reference: 'Check 7',
      allocations: [{ invoiceId: 'INV-1', amount: '10000' }],
    });
  });
});
