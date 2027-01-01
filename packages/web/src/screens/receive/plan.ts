import type { components } from '../../api';
import { sumMinorUnits } from '../pay-bills/amounts';

/**
 * What one customer's money settles, worked out before it is sent.
 *
 * Credit notes go first, up to what is owed here, because credit left unused is the thing
 * people forget; the money then pays whatever remains. Both run oldest due first, and money
 * past what is owed is not refused: it stays with the customer as credit (D-37).
 */

export type CustomerReceiptInput =
  components['schemas']['RecordCustomerReceiptsRequestInput']['receipts'][number];

/** An invoice as the panel needs it: a snapshot of a row, not a live one. */
export interface PanelInvoice {
  readonly invoiceId: string;
  readonly contactId: string;
  readonly customerName: string;
  readonly documentNumber: string | null;
  readonly dueDate: string | null;
  readonly outstanding: string;
}

export interface CreditOffer {
  readonly creditNoteId: string;
  readonly issueDate: string;
  readonly outstanding: string;
}

export interface PlanInput {
  readonly contactId: string;
  readonly invoices: readonly PanelInvoice[];
  readonly credits: readonly CreditOffer[];
  readonly useCredit: boolean;
  /** `undefined` until the user types, so the default follows the credit tick; `null` is emptied. */
  readonly typed: string | null | undefined;
  readonly reference: string;
}

export type ReceiptProblem = 'missing' | 'zero';

export interface PlannedInvoice {
  readonly invoice: PanelInvoice;
  readonly applied: string;
  readonly left: string;
}

export interface ReceiptPlan {
  readonly contactId: string;
  readonly lines: readonly PlannedInvoice[];
  readonly owed: string;
  /** What credit would take off, used or not. Zero means there is nothing to offer. */
  readonly creditOffered: string;
  readonly amount: string | null;
  readonly credits: readonly {
    readonly creditNoteId: string;
    readonly invoiceId: string;
    readonly amount: string;
  }[];
  readonly allocations: readonly { readonly invoiceId: string; readonly amount: string }[];
  /** Money beyond what these invoices owe. */
  readonly leftover: string;
  readonly problem: ReceiptProblem | null;
  /** `null` while there is a problem. */
  readonly receipt: CustomerReceiptInput | null;
}

const least = (a: bigint, b: bigint): bigint => (a < b ? a : b);

function byDue(a: PanelInvoice, b: PanelInvoice): number {
  // No due date sorts last: nothing says it is late.
  return (
    (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') ||
    (a.documentNumber ?? '').localeCompare(b.documentNumber ?? '', undefined, { numeric: true })
  );
}

function oldestSmallest(a: CreditOffer, b: CreditOffer): number {
  const difference = BigInt(a.outstanding) - BigInt(b.outstanding);
  return a.issueDate.localeCompare(b.issueDate) || (difference > 0n ? 1 : difference < 0n ? -1 : 0);
}

export function planReceipt(input: PlanInput): ReceiptPlan {
  const invoices = input.invoices.filter((invoice) => BigInt(invoice.outstanding) > 0n).sort(byDue);
  const owed = BigInt(sumMinorUnits(invoices.map((invoice) => invoice.outstanding)));
  const credits = input.credits
    .filter((credit) => BigInt(credit.outstanding) > 0n)
    .sort(oldestSmallest);
  const offered = least(BigInt(sumMinorUnits(credits.map((credit) => credit.outstanding))), owed);
  const creditUsed = input.useCredit ? offered : 0n;

  const due = owed - creditUsed;
  const amount = input.typed !== undefined ? input.typed : owed === 0n ? null : due.toString();

  const applications: { creditNoteId: string; invoiceId: string; amount: string }[] = [];
  const allocations: { invoiceId: string; amount: string }[] = [];
  const lines: PlannedInvoice[] = [];
  let creditToSpend = creditUsed;
  let cash = amount === null ? 0n : BigInt(amount);
  if (cash < 0n) cash = 0n;
  let next = 0;
  let spentFromNext = 0n;

  for (const invoice of invoices) {
    const outstanding = BigInt(invoice.outstanding);
    let open = outstanding;
    while (open > 0n && creditToSpend > 0n) {
      const credit = credits[next];
      if (credit === undefined) break;
      const remaining = BigInt(credit.outstanding) - spentFromNext;
      const take = least(least(remaining, open), creditToSpend);
      applications.push({
        creditNoteId: credit.creditNoteId,
        invoiceId: invoice.invoiceId,
        amount: take.toString(),
      });
      open -= take;
      creditToSpend -= take;
      spentFromNext += take;
      if (take === remaining) {
        next += 1;
        spentFromNext = 0n;
      }
    }
    const paid = least(cash, open);
    if (paid > 0n) {
      allocations.push({ invoiceId: invoice.invoiceId, amount: paid.toString() });
      cash -= paid;
      open -= paid;
    }
    lines.push({ invoice, applied: (outstanding - open).toString(), left: open.toString() });
  }

  const problem: ReceiptProblem | null =
    amount === null
      ? 'missing'
      : BigInt(amount) < 0n || (BigInt(amount) === 0n && applications.length === 0)
        ? 'zero'
        : null;
  const reference = input.reference.trim();

  return {
    contactId: input.contactId,
    lines,
    owed: owed.toString(),
    creditOffered: offered.toString(),
    amount,
    credits: applications,
    allocations,
    leftover: cash.toString(),
    problem,
    receipt:
      problem !== null || amount === null
        ? null
        : {
            contactId: input.contactId,
            amount,
            ...(reference === '' ? {} : { reference }),
            allocations,
            ...(applications.length === 0 ? {} : { credits: applications }),
          },
  };
}
