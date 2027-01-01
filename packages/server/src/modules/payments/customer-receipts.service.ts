import type {
  CustomerReceipt,
  CustomerReceipts,
  Payment,
  RecordCustomerReceiptsRequest,
} from '@openbooks/shared-types';
import { recordCustomerReceiptsRequestSchema } from '@openbooks/shared-types';

import { getContext } from '../../context';
import type { RequestContext } from '../../context';
import type { TenantDatabase } from '../../db';
import { tryUuidToBuffer } from '../../db';
import type { ValidationIssue } from '../../errors';
import { PreconditionFailedError, ValidationError, assertFound, parseInput } from '../../errors';
import { requirePermission } from '../permissions';

import { applyAllocations, creditRemaining, lockCreditSource } from './allocate';
import { DOCUMENT_RESOURCE, documentIdBytes } from './allocations.repository';
import { amountProblem, requireRecordingUser } from './input';
import { orgScope } from './payments.repository';
import { recordPayment } from './payments.service';

/**
 * Money received from one or more customers, recorded in one go.
 *
 * One transaction for the request (`customerReceiptSchema` argues why), which
 * `recordPayment` joins. Money is recorded by `recordPayment` and nothing here
 * re-implements it; what this adds is the credit notes used alongside.
 *
 * ## Lock order
 *
 * Every credit note the request names is locked first, in ascending id order:
 * `lockTargets`' argument in `allocate.ts`, widened to a whole request. Credit then
 * invoice is also the order `allocateCreditNote` takes, and credit then journal
 * sequence is the order approving or voiding one does. Invoices are not locked up
 * front: `recordPayment` takes the journal sequence before them, and locking them
 * ahead of it would invert that against every other receipt.
 */
export async function recordCustomerReceipts(
  input: RecordCustomerReceiptsRequest,
  ctx: RequestContext = getContext('recordCustomerReceipts()'),
): Promise<CustomerReceipts> {
  await requirePermission(ctx, 'payments_received.write');
  if (usesCredits(input)) {
    await requirePermission(ctx, 'credit_notes.write');
  }

  const request = parseInput(recordCustomerReceiptsRequestSchema, input);
  assertAmounts(request.receipts);
  const author = requireRecordingUser(ctx);

  return orgScope(ctx).transaction(async (trx) => {
    await lockCredits(trx, request.receipts);

    const payments: Payment[] = [];

    for (const receipt of request.receipts) {
      let paymentId: Buffer | undefined;

      if (receipt.amount !== '0') {
        const payment = await recordPayment(
          {
            direction: 'received',
            contactId: receipt.contactId,
            date: request.date,
            amount: receipt.amount,
            accountId: request.accountId,
            reference: receipt.reference ?? null,
            memo: receipt.memo ?? null,
            allocations: receipt.allocations.map((allocation) => ({
              targetType: 'invoice' as const,
              targetId: allocation.invoiceId,
              amount: allocation.amount,
            })),
          },
          ctx,
        );
        payments.push(payment);
        paymentId = assertFound(tryUuidToBuffer(payment.id), 'payment');
      }

      await applyCredits(trx, receipt, request.date, author, paymentId);
    }

    return { payments };
  });
}

/**
 * Read off the unvalidated payload, because authority is settled before parsing
 * and an MCP tool reaches this with no schema in front of it.
 */
function usesCredits(input: unknown): boolean {
  if (typeof input !== 'object' || input === null || !('receipts' in input)) return false;
  const { receipts } = input;
  if (!Array.isArray(receipts)) return false;

  return receipts.some(
    (receipt: unknown) =>
      typeof receipt === 'object' &&
      receipt !== null &&
      'credits' in receipt &&
      Array.isArray(receipt.credits) &&
      receipt.credits.length > 0,
  );
}

/**
 * Every amount in the request, checked before anything is written so the path names
 * the receipt. Left to `recordPayment`, a bad one would be reported against
 * `allocations.0` with nothing saying whose.
 */
function assertAmounts(receipts: readonly CustomerReceipt[]): void {
  const issues: ValidationIssue[] = [];
  const check = (value: string, path: string): void => {
    const problem = amountProblem(value);
    if (problem !== undefined) issues.push({ path, message: problem });
  };

  receipts.forEach((receipt, index) => {
    const path = `receipts.${String(index)}`;

    if (receipt.amount !== '0') {
      check(receipt.amount, `${path}.amount`);
    } else if (receipt.allocations.length > 0) {
      issues.push({
        path: `${path}.allocations`,
        message: 'No money was received, so there is nothing to apply to an invoice.',
      });
    }

    receipt.allocations.forEach((allocation, line) => {
      check(allocation.amount, `${path}.allocations.${String(line)}.amount`);
    });
    receipt.credits?.forEach((credit, line) => {
      check(credit.amount, `${path}.credits.${String(line)}.amount`);
    });
  });

  if (issues.length > 0) {
    throw new ValidationError('These receipts are not well formed.', issues);
  }
}

function creditNoteIdBytes(creditNoteId: string): Buffer {
  return assertFound(documentIdBytes(creditNoteId), DOCUMENT_RESOURCE);
}

async function lockCredits(
  trx: TenantDatabase,
  receipts: readonly CustomerReceipt[],
): Promise<void> {
  const ids = receipts
    .flatMap((receipt) => receipt.credits ?? [])
    .map((credit) => creditNoteIdBytes(credit.creditNoteId))
    .sort((left, right) => Buffer.compare(left, right));

  for (const id of ids) {
    await lockCreditSource(trx, 'receivable', id);
  }
}

/** One batch per credit note, so what it has left is read once per batch. */
async function applyCredits(
  trx: TenantDatabase,
  receipt: CustomerReceipt,
  date: string,
  author: Buffer,
  paymentId: Buffer | undefined,
): Promise<void> {
  const contactId = assertFound(tryUuidToBuffer(receipt.contactId), 'contact');
  const byCreditNote = new Map<string, NonNullable<CustomerReceipt['credits']>>();
  for (const credit of receipt.credits ?? []) {
    const key = credit.creditNoteId.toLowerCase();
    byCreditNote.set(key, [...(byCreditNote.get(key) ?? []), credit]);
  }

  for (const [creditNoteId, credits] of byCreditNote) {
    const id = creditNoteIdBytes(creditNoteId);
    const creditNote = await lockCreditSource(trx, 'receivable', id);

    // `applyAllocations` holds each invoice to the source's contact; this holds
    // the credit note to the receipt's.
    if (!creditNote.contact_id.equals(contactId)) {
      throw new PreconditionFailedError(
        'allocation_contact_mismatch',
        'This credit note belongs to a different contact from the receipt it is used on. A ' +
          'credit can only settle its own customer’s invoices.',
      );
    }

    await applyAllocations(
      trx,
      {
        side: 'receivable',
        kind: 'credit_document',
        id,
        contactId,
        available: await creditRemaining(trx, 'receivable', id),
        label: 'credit note',
        ...(paymentId === undefined ? {} : { issuedWithPaymentId: paymentId }),
      },
      credits.map((credit) => ({
        targetType: 'invoice' as const,
        targetId: credit.invoiceId,
        amount: credit.amount,
      })),
      date,
      author,
    );
  }
}
