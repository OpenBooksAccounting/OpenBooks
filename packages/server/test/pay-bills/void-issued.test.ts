import { beforeEach, describe, expect, it } from 'vitest';

import { allocateVendorCredit, recordPayment, voidPayment } from '../../src/modules/payments';
import {
  approveBill,
  approveVendorCredit,
  createBill,
  createVendorCredit,
  getBill,
  getVendorCredit,
  voidBill,
} from '../../src/modules/bills';
import {
  buildPendingPayment,
  issuePendingPayment,
  listPayableBills,
  setCheckOutput,
} from '../../src/modules/pay-bills';
import {
  accountBalance,
  capturingCheckOutput,
  countJournals,
  serviceSceneIn,
  useServiceDatabase,
  withContext,
  type ServiceScene,
} from './support';

/**
 * Voiding a payment that Pay Bills issued.
 *
 * Issue settles a bill from up to three sources in one act — the cash, a
 * settlement discount (its own journal, D-112) and a vendor credit — and only the
 * cash carries the payment's id as its source. Voiding used to remove just that
 * one, so a bounced check left the bill short by a discount nobody had earned and
 * a credit that was no longer spent on anything.
 *
 * The control-account assertion is the load-bearing one: dropping the discount's
 * allocation without reversing its journal also makes the bill read as fully owed,
 * and only the ledger shows the difference (C2).
 */
const db = useServiceDatabase();

let s: ServiceScene;

beforeEach(async () => {
  s = await serviceSceneIn(db);
  setCheckOutput(capturingCheckOutput());
});

async function approvedBill(amount: string): Promise<string> {
  const bill = await createBill(
    {
      contactId: s.vendorUuid,
      issueDate: s.date,
      dueDate: s.date,
      taxMode: 'exclusive',
      lines: [
        { description: 'Widgets', quantity: '1', unitAmount: amount, accountId: s.expense.uuid },
      ],
    },
    s.ctx,
  );
  await approveBill(bill.id, s.ctx);
  return bill.id;
}

async function approvedCredit(amount: string): Promise<string> {
  const credit = await createVendorCredit(
    {
      contactId: s.vendorUuid,
      issueDate: s.date,
      taxMode: 'exclusive',
      lines: [
        { description: 'Return', quantity: '1', unitAmount: amount, accountId: s.expense.uuid },
      ],
    },
    s.ctx,
  );
  await approveVendorCredit(credit.id, s.ctx);
  return credit.id;
}

interface IntentInput {
  readonly billId: string;
  readonly payAmount: string;
  readonly discountAmount?: string;
  readonly discountAccountId?: string;
  readonly appliedVendorCreditId?: string;
}

async function issue(intents: IntentInput[]): Promise<string> {
  const pending = await buildPendingPayment(
    { contactId: s.vendorUuid, bankAccountId: s.bankAccountUuid, rail: 'check', intents },
    s.ctx,
  );
  const outcome = await issuePendingPayment(pending.id, { date: s.date }, s.ctx);
  if (outcome.paymentId === null) throw new Error('issue returned no payment');
  return outcome.paymentId;
}

describe('voiding an issued payment', () => {
  it('reverses the settlement discount, so the whole bill is owed again', async () => {
    await withContext(s.ctx, async () => {
      const billId = await approvedBill('100000');
      const paymentId = await issue([
        {
          billId,
          payAmount: '97000',
          discountAmount: '3000',
          discountAccountId: s.discountReceived.uuid,
        },
      ]);
      expect((await getBill(billId, s.ctx)).status).toBe('paid');

      await voidPayment(paymentId, { date: s.date }, s.ctx);

      const bill = await getBill(billId, s.ctx);
      expect(bill.settlement).toEqual({ allocated: '0', outstanding: '100000' });
      expect(bill.status).toBe('approved');
      expect(bill.allocations).toEqual([]);

      expect(await accountBalance(db.app, s.bank.id)).toBe(0n);
      expect(await accountBalance(db.app, s.discountReceived.id)).toBe(0n);
      expect(await accountBalance(db.app, s.payable.id)).toBe(-100_000n);
    });
  });

  it('releases the vendor credit, leaving it available and its own journal alone', async () => {
    await withContext(s.ctx, async () => {
      const billId = await approvedBill('60000');
      const creditId = await approvedCredit('50000');
      const paymentId = await issue([
        { billId, payAmount: '10000', appliedVendorCreditId: creditId },
      ]);
      expect((await getVendorCredit(creditId, s.ctx)).settlement.outstanding).toBe('0');

      await voidPayment(paymentId, { date: s.date }, s.ctx);

      expect((await getBill(billId, s.ctx)).settlement.outstanding).toBe('60000');
      const credit = await getVendorCredit(creditId, s.ctx);
      expect(credit.status).toBe('approved');
      expect(credit.settlement).toEqual({ allocated: '0', outstanding: '50000' });
      // 600.00 owed less the 500.00 credit, which is still real.
      expect(await accountBalance(db.app, s.payable.id)).toBe(-10_000n);
    });
  });

  it('unwinds every bill the payment covered, and each can be paid or voided again', async () => {
    await withContext(s.ctx, async () => {
      const first = await approvedBill('100000');
      const second = await approvedBill('60000');
      const creditId = await approvedCredit('50000');
      const intents: IntentInput[] = [
        {
          billId: first,
          payAmount: '97000',
          discountAmount: '3000',
          discountAccountId: s.discountReceived.uuid,
        },
        {
          billId: second,
          payAmount: '9000',
          discountAmount: '1000',
          discountAccountId: s.discountReceived.uuid,
          appliedVendorCreditId: creditId,
        },
      ];

      await voidPayment(await issue(intents), { date: s.date }, s.ctx);

      const payable = (await listPayableBills(s.ctx)).bills;
      expect(new Map(payable.map((bill) => [bill.billId, bill.availableToPay]))).toEqual(
        new Map([
          [first, '100000'],
          [second, '60000'],
        ]),
      );

      // The same payment again: a replacement check, settling both in full.
      const replacement = await issue(intents);
      expect((await getBill(first, s.ctx)).status).toBe('paid');
      expect((await getBill(second, s.ctx)).status).toBe('paid');
      expect(await accountBalance(db.app, s.discountReceived.id)).toBe(-4_000n);

      await voidPayment(replacement, { date: s.date }, s.ctx);
      // Refused while any allocation stands, so this is the proof none was left.
      expect((await voidBill(first, { date: s.date }, s.ctx)).status).toBe('void');
      expect(await accountBalance(db.app, s.discountReceived.id)).toBe(0n);
    });
  });

  it('leaves alone what other payments and a separate credit application settled', async () => {
    await withContext(s.ctx, async () => {
      const billId = await approvedBill('100000');
      const creditId = await approvedCredit('50000');

      // Same bill, same credit, same day, same discount amount — everything an
      // unwind that guessed by matching would confuse with the voided payment's own.
      await allocateVendorCredit(
        creditId,
        { allocations: [{ targetType: 'bill', targetId: billId, amount: '20000' }] },
        s.ctx,
      );
      const discount = { discountAmount: '1000', discountAccountId: s.discountReceived.uuid };
      await issue([{ billId, payAmount: '30000', ...discount }]);
      const voided = await issue([
        { billId, payAmount: '27000', ...discount, appliedVendorCreditId: creditId },
      ]);
      expect((await getBill(billId, s.ctx)).status).toBe('paid');

      await voidPayment(voided, { date: s.date }, s.ctx);

      const bill = await getBill(billId, s.ctx);
      // 200.00 credit + 300.00 cash + 10.00 discount survive.
      expect(bill.settlement).toEqual({ allocated: '51000', outstanding: '49000' });
      expect(bill.allocations.map((a) => `${a.sourceType}:${a.amount}`).sort()).toEqual([
        'discount:1000',
        'payment:30000',
        'vendor_credit:20000',
      ]);
      expect((await getVendorCredit(creditId, s.ctx)).settlement.outstanding).toBe('30000');
      expect(await accountBalance(db.app, s.discountReceived.id)).toBe(-1_000n);
    });
  });

  it('posts exactly one reversal for a payment with no discount', async () => {
    await withContext(s.ctx, async () => {
      const billId = await approvedBill('10000');
      const payment = await recordPayment(
        {
          direction: 'made',
          contactId: s.vendorUuid,
          date: s.date,
          amount: '10000',
          accountId: s.bank.uuid,
          allocations: [{ targetType: 'bill', targetId: billId, amount: '10000' }],
        },
        s.ctx,
      );
      const before = await countJournals(db.app, s.orgId);

      await voidPayment(payment.id, { date: s.date }, s.ctx);

      expect(await countJournals(db.app, s.orgId)).toBe(before + 1);
      expect((await getBill(billId, s.ctx)).settlement.outstanding).toBe('10000');
    });
  });
});
