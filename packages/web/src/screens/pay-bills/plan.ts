import { isZeroAmount, sumMinorUnits } from './amounts';
import type { CreatePendingPaymentRequest, PendingPaymentIntentInput, Rail } from './queries';

/**
 * What a run of bill payments comes to, worked out before it is sent.
 *
 * ## How much of a bill is cash
 *
 * The user says how much of a bill to settle. A discount and a vendor credit come off that,
 * and the rest is the payment. Both only apply when the bill is settled in full: a discount is
 * earned by paying the bill, and the server applies a credit as "whatever this bill still
 * owes after the payment" — against a part payment that would quietly be the whole remainder.
 *
 * ## Which bill a credit goes against
 *
 * A payment line carries one credit and must still pay something, so a credit needs a bill
 * that owes more than the credit is worth. Each credit, largest first, takes the largest such
 * bill that has none yet. One that fits no bill is reported, not dropped: the user can see it
 * exists, and applying it directly is the way to use it.
 */
export interface PanelBill {
  readonly billId: string;
  readonly contactId: string;
  readonly payeeName: string;
  readonly reference: string | null;
  readonly documentNumber: string | null;
  /** What is still owed, with nothing waiting against it. */
  readonly outstanding: string;
}

export interface DiscountOffer {
  readonly amount: string;
  readonly accountId: string;
}

export interface CreditOffer {
  readonly id: string;
  readonly number: string | null;
  readonly outstanding: string;
}

export interface LineInput {
  readonly bill: PanelBill;
  /** How much of the bill to settle; `null` while the field is empty or unreadable. */
  readonly settle: string | null;
  /** The discount on offer for the payment date, if any. */
  readonly offer: DiscountOffer | null;
  readonly takeDiscount: boolean;
}

export type LineProblem = 'missing' | 'zero' | 'too_much';

export interface PlannedLine {
  readonly bill: PanelBill;
  readonly problem: LineProblem | null;
  /** Whether the discount could be taken, so its checkbox can show at all. */
  readonly discountAvailable: boolean;
  readonly discount: string;
  readonly credit: CreditOffer | null;
  readonly cash: string;
}

export interface PayeePlan {
  readonly lines: readonly PlannedLine[];
  /** Credits that fit a bill in this run, used or not. */
  readonly usableCredits: readonly CreditOffer[];
  /** Credits worth at least as much as every bill here. */
  readonly tooLarge: readonly CreditOffer[];
  readonly cash: string;
}

export function planPayee(
  inputs: readonly LineInput[],
  credits: readonly CreditOffer[],
  declined: ReadonlySet<string>,
): PayeePlan {
  const drafts = inputs.map((input) => {
    const problem = problemWith(input);
    const settle = problem === null ? BigInt(input.settle ?? '0') : 0n;
    const inFull = problem === null && settle === BigInt(input.bill.outstanding);
    const offered = input.offer === null ? 0n : BigInt(input.offer.amount);
    const discountAvailable = inFull && offered > 0n && offered < settle;
    const discount = discountAvailable && input.takeDiscount ? offered : 0n;
    return {
      bill: input.bill,
      problem,
      inFull,
      discountAvailable,
      discount,
      due: settle - discount,
    };
  });

  const assigned = new Map<string, CreditOffer>();
  const usable: CreditOffer[] = [];
  const tooLarge: CreditOffer[] = [];
  const largestFirst = [...credits].sort((a, b) => compare(b.outstanding, a.outstanding));

  for (const credit of largestFirst) {
    const worth = BigInt(credit.outstanding);
    if (worth <= 0n) continue;
    const roomy = drafts.filter((line) => line.inFull && line.due > worth);
    if (roomy.length === 0) {
      tooLarge.push(credit);
      continue;
    }
    const free = roomy
      .filter((line) => !assigned.has(line.bill.billId))
      .sort((a, b) => (b.due > a.due ? 1 : b.due < a.due ? -1 : 0))[0];
    if (declined.has(credit.id)) {
      usable.push(credit);
    } else if (free !== undefined) {
      usable.push(credit);
      assigned.set(free.bill.billId, credit);
    }
  }

  const lines = drafts.map((line): PlannedLine => {
    const credit = assigned.get(line.bill.billId) ?? null;
    return {
      bill: line.bill,
      problem: line.problem,
      discountAvailable: line.discountAvailable,
      discount: line.discount.toString(),
      credit,
      cash: (line.due - BigInt(credit?.outstanding ?? '0')).toString(),
    };
  });

  return {
    lines,
    usableCredits: usable,
    tooLarge,
    cash: sumMinorUnits(lines.map((line) => line.cash)),
  };
}

function problemWith(input: LineInput): LineProblem | null {
  if (input.settle === null) return 'missing';
  const settle = BigInt(input.settle);
  if (settle <= 0n) return 'zero';
  return settle > BigInt(input.bill.outstanding) ? 'too_much' : null;
}

function compare(a: string, b: string): number {
  const difference = BigInt(a) - BigInt(b);
  return difference > 0n ? 1 : difference < 0n ? -1 : 0;
}

/** The bills grouped by who is paid, in the order they were picked. */
export function groupByPayee(bills: readonly PanelBill[]): readonly (readonly PanelBill[])[] {
  const groups = new Map<string, PanelBill[]>();
  for (const bill of bills) {
    const group = groups.get(bill.contactId);
    if (group === undefined) groups.set(bill.contactId, [bill]);
    else group.push(bill);
  }
  return [...groups.values()];
}

/** One payee's plan as the request that queues it. */
export function requestFor(
  plan: PayeePlan,
  offers: ReadonlyMap<string, DiscountOffer>,
  settings: { readonly bankAccountId: string; readonly rail: Rail; readonly memo: string },
): CreatePendingPaymentRequest | null {
  const contactId = plan.lines[0]?.bill.contactId;
  if (contactId === undefined || plan.lines.some((line) => line.problem !== null)) return null;

  const memo = settings.memo.trim();
  return {
    contactId,
    bankAccountId: settings.bankAccountId,
    rail: settings.rail,
    ...(memo === '' ? {} : { memo }),
    intents: plan.lines.map((line): PendingPaymentIntentInput => {
      const offer = offers.get(line.bill.billId);
      return {
        billId: line.bill.billId,
        payAmount: line.cash,
        ...(offer === undefined || isZeroAmount(line.discount)
          ? {}
          : { discountAmount: line.discount, discountAccountId: offer.accountId }),
        ...(line.credit === null ? {} : { appliedVendorCreditId: line.credit.id }),
      };
    }),
  };
}
