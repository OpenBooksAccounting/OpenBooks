import type { CustomerReceipt, RecordCustomerReceiptsRequest } from '@openbooks/shared-types';
import { sql } from 'kysely';
import { beforeEach, describe, expect, it } from 'vitest';

import type { RequestContext } from '../../src/context';
import { withIdempotency } from '../../src/modules/idempotency';
import {
  allocateCreditNote,
  recordCustomerReceipts,
  voidPayment,
} from '../../src/modules/payments';
import { newUuid, uuidToBuffer } from '../db';
import { customRole } from '../periods/support';
import type { DocumentFixture, Scene } from './support';
import {
  accountBalance,
  contextFor,
  documentIn,
  memberIn,
  outstandingOf,
  readLedgerState,
  sceneIn,
  useServiceDatabase,
  withContext,
} from './support';

/**
 * Money received from customers, recorded in one request: all of it or none of it,
 * and a credit note used with a payment comes back when the payment is voided.
 */
const db = useServiceDatabase();

let s: Scene;

beforeEach(async () => {
  s = await sceneIn(db);
});

const invoiceOf = (amountMinor: bigint, contactId = s.contact.id) =>
  documentIn(db, s, 'invoice', { amountMinor, contactId });
const creditOf = (amountMinor: bigint, extra: Parameters<typeof documentIn>[3] = {}) =>
  documentIn(db, s, 'credit_note', { amountMinor, ...extra });

function settle(document: DocumentFixture, amount: string) {
  return { invoiceId: document.uuid, amount };
}

function use(credit: DocumentFixture, invoice: DocumentFixture, amount: string) {
  return { creditNoteId: credit.uuid, invoiceId: invoice.uuid, amount };
}

function receipt(amount: string, overrides: Partial<CustomerReceipt> = {}): CustomerReceipt {
  return { contactId: s.contact.uuid, amount, allocations: [], ...overrides };
}

function request(receipts: CustomerReceipt[], date = s.date): RecordCustomerReceiptsRequest {
  return { date, accountId: s.bank.uuid, receipts };
}

function record(receipts: CustomerReceipt[], ctx: RequestContext = s.ctx, date = s.date) {
  return withContext(ctx, () => recordCustomerReceipts(request(receipts, date), ctx));
}

const outstanding = (invoice: DocumentFixture) => outstandingOf(db.app, 'invoice', invoice.id);

/** Every counter a refused request could have advanced. */
async function counters(): Promise<unknown> {
  const documents = await sql`
    SELECT document_type, next_value FROM document_sequences
    WHERE org_id = ${s.orgId} ORDER BY document_type
  `.execute(db.app);
  const journals = await sql`
    SELECT next_value FROM journal_sequences WHERE org_id = ${s.orgId}
  `.execute(db.app);
  return { documents: documents.rows, journals: journals.rows };
}

describe('recording receipts', () => {
  it('settles several invoices, in full and in part', async () => {
    const first = await invoiceOf(5000n);
    const second = await invoiceOf(8000n);

    const { payments } = await record([
      receipt('7000', {
        reference: 'TRF-1',
        memo: 'March',
        allocations: [settle(first, '5000'), settle(second, '2000')],
      }),
    ]);

    expect(payments).toHaveLength(1);
    expect(payments[0]).toMatchObject({
      direction: 'received',
      amount: '7000',
      reference: 'TRF-1',
      memo: 'March',
      settlement: { allocated: '7000', outstanding: '0' },
    });
    expect(await outstanding(first)).toBe(0n);
    expect(await outstanding(second)).toBe(6000n);
  });

  it('leaves an overpayment as credit', async () => {
    const invoice = await invoiceOf(5000n);

    const { payments } = await record([
      receipt('6000', { allocations: [settle(invoice, '5000')] }),
    ]);

    expect(payments[0]?.settlement).toEqual({ allocated: '5000', outstanding: '1000' });
  });

  it('records two customers at once, in request order', async () => {
    const theirs = await invoiceOf(3000n, s.other.id);
    const ours = await invoiceOf(5000n);

    const { payments } = await record([
      receipt('3000', { contactId: s.other.uuid, allocations: [settle(theirs, '3000')] }),
      receipt('5000', { allocations: [settle(ours, '5000')] }),
    ]);

    expect(payments.map((p) => p.contactId)).toEqual([s.other.uuid, s.contact.uuid]);
    expect(await outstanding(theirs)).toBe(0n);
    expect(await outstanding(ours)).toBe(0n);
  });
});

describe('all or nothing', () => {
  async function refusedBatch() {
    const ours = await invoiceOf(5000n);
    const theirs = await invoiceOf(3000n, s.other.id);
    const credit = await creditOf(1000n);
    const receipts = [
      receipt('4000', {
        allocations: [settle(ours, '4000')],
        credits: [use(credit, ours, '1000')],
      }),
      receipt('4000', { contactId: s.other.uuid, allocations: [settle(theirs, '4000')] }),
    ];
    return { ours, theirs, receipts };
  }

  it('writes nothing when a later receipt is refused', async () => {
    const { ours, receipts } = await refusedBatch();
    const before = await readLedgerState(db.app, s.orgId);
    const countersBefore = await counters();

    await expect(record(receipts)).rejects.toMatchObject({
      details: { precondition: 'document_over_allocated' },
    });

    expect(await readLedgerState(db.app, s.orgId)).toEqual(before);
    expect(await counters()).toEqual(countersBefore);
    expect(await outstanding(ours)).toBe(5000n);
  });

  it('writes nothing through withIdempotency, as the route runs it', async () => {
    const { receipts } = await refusedBatch();
    const ctx = { ...s.ctx, idempotencyKey: 'receipts-refused' };
    const before = await readLedgerState(db.app, s.orgId);
    const countersBefore = await counters();

    await expect(
      withContext(ctx, () =>
        withIdempotency({ endpoint: 'recordCustomerReceipts', request: request(receipts) }, () =>
          recordCustomerReceipts(request(receipts), ctx),
        ),
      ),
    ).rejects.toMatchObject({ details: { precondition: 'document_over_allocated' } });

    expect(await readLedgerState(db.app, s.orgId)).toEqual(before);
    expect(await counters()).toEqual(countersBefore);
  });

  it('records once when the same request is replayed', async () => {
    const invoice = await invoiceOf(5000n);
    const body = request([receipt('5000', { allocations: [settle(invoice, '5000')] })]);
    const ctx = { ...s.ctx, idempotencyKey: 'receipts-replay' };
    const send = () =>
      withContext(ctx, () =>
        withIdempotency({ endpoint: 'recordCustomerReceipts', request: body }, () =>
          recordCustomerReceipts(body, ctx),
        ),
      );

    const first = await send();
    const after = await readLedgerState(db.app, s.orgId);
    const second = await send();

    expect(second.body).toEqual(first.body);
    expect(await readLedgerState(db.app, s.orgId)).toEqual(after);
    expect(after.payments).toBe(1);
  });
});

describe('using a credit note', () => {
  it('applies it with the payment', async () => {
    const invoice = await invoiceOf(5000n);
    const credit = await creditOf(2000n);

    const { payments } = await record([
      receipt('3000', {
        allocations: [settle(invoice, '3000')],
        credits: [use(credit, invoice, '2000')],
      }),
    ]);

    expect(payments).toHaveLength(1);
    expect(await outstanding(invoice)).toBe(0n);
  });

  it('applies it alone when nothing was received', async () => {
    const invoice = await invoiceOf(5000n);
    const credit = await creditOf(2000n);
    const before = await readLedgerState(db.app, s.orgId);

    const { payments } = await record([receipt('0', { credits: [use(credit, invoice, '2000')] })]);

    const after = await readLedgerState(db.app, s.orgId);
    expect(payments).toEqual([]);
    expect(after.journals).toBe(before.journals);
    expect(after.payments).toBe(before.payments);
    expect(await outstanding(invoice)).toBe(3000n);
  });

  it('is given back when the payment is voided', async () => {
    const invoice = await invoiceOf(5000n);
    const credit = await creditOf(2000n);
    const controlBefore = await accountBalance(db.app, s.receivable.id);

    const { payments } = await record([
      receipt('3000', {
        allocations: [settle(invoice, '3000')],
        credits: [use(credit, invoice, '2000')],
      }),
    ]);
    await withContext(s.ctx, () => voidPayment(payments[0]!.id, { date: s.date }, s.ctx));

    expect(await outstanding(invoice)).toBe(5000n);
    // The payment's journal and its reversal net out; the credit posted nothing.
    expect(await accountBalance(db.app, s.receivable.id)).toBe(controlBefore);

    // All of it is available again.
    await withContext(s.ctx, () =>
      allocateCreditNote(
        credit.uuid,
        { allocations: [{ targetType: 'invoice', targetId: invoice.uuid, amount: '2000' }] },
        s.ctx,
      ),
    );
    expect(await outstanding(invoice)).toBe(3000n);
  });

  it('refuses another contact’s credit', async () => {
    const invoice = await invoiceOf(5000n);
    const credit = await creditOf(2000n, { contactId: s.other.id });

    await expect(
      record([receipt('0', { credits: [use(credit, invoice, '2000')] })]),
    ).rejects.toMatchObject({ details: { precondition: 'allocation_contact_mismatch' } });
    expect(await outstanding(invoice)).toBe(5000n);
  });

  it.each([
    ['draft', { draft: true }, 'document_not_approved'],
    ['void', { voided: true }, 'document_void'],
  ])('refuses a %s credit', async (_name, options, precondition) => {
    const invoice = await invoiceOf(5000n);
    const credit = await creditOf(2000n, options);

    await expect(
      record([receipt('3000', { credits: [use(credit, invoice, '2000')] })]),
    ).rejects.toMatchObject({ details: { precondition } });
  });

  it('refuses an invoice offered as a credit note', async () => {
    const invoice = await invoiceOf(5000n);

    await expect(
      record([receipt('0', { credits: [use(invoice, invoice, '2000')] })]),
    ).rejects.toMatchObject({ details: { resource: 'document' } });
  });

  it('refuses more than the credit has, counted across receipts', async () => {
    const invoice = await invoiceOf(5000n);
    const credit = await creditOf(2000n);
    const before = await readLedgerState(db.app, s.orgId);

    await expect(
      record([
        receipt('0', { credits: [use(credit, invoice, '1500')] }),
        receipt('0', { credits: [use(credit, invoice, '600')] }),
      ]),
    ).rejects.toMatchObject({ details: { precondition: 'source_over_allocated' } });
    expect(await readLedgerState(db.app, s.orgId)).toEqual(before);
  });
});

describe('refusals', () => {
  it('names the receipt that applies money it did not receive', async () => {
    const invoice = await invoiceOf(5000n);
    const credit = await creditOf(2000n);

    await expect(
      record([
        receipt('0', {
          allocations: [settle(invoice, '1000')],
          credits: [use(credit, invoice, '2000')],
        }),
      ]),
    ).rejects.toMatchObject({ details: { issues: [{ path: 'receipts.0.allocations' }] } });
  });

  it('names the receipt with a bad amount', async () => {
    const invoice = await invoiceOf(5000n);

    await expect(
      record([receipt('100'), receipt('-100', { allocations: [settle(invoice, '0')] })]),
    ).rejects.toMatchObject({
      details: {
        issues: [{ path: 'receipts.1.amount' }, { path: 'receipts.1.allocations.0.amount' }],
      },
    });
  });

  it('refuses a closed period', async () => {
    await db.factories.fiscalPeriod({
      orgId: s.orgId,
      startDate: '2025-01-01',
      endDate: '2025-12-31',
      status: 'closed',
    });

    await expect(record([receipt('100')], s.ctx, '2025-06-30')).rejects.toMatchObject({
      details: { precondition: 'period_closed' },
    });
  });

  it('needs payments_received.write', async () => {
    const clerk = await memberIn(db, s, 'apOnly');

    await expect(record([receipt('100')], clerk)).rejects.toMatchObject({
      details: { permission: 'payments_received.write' },
    });
  });

  it('needs credit_notes.write only when a credit is used', async () => {
    const roleUuid = await customRole(s.orgUuid, ['payments_received.write', 'journals.post']);
    const user = await db.factories.user();
    await db.factories.orgMember({
      orgId: s.orgId,
      userId: user.id,
      roleId: uuidToBuffer(roleUuid),
    });
    const ctx = contextFor(s.orgUuid, roleUuid, user.uuid);
    const invoice = await invoiceOf(5000n);

    await expect(
      record(
        [
          receipt('0', {
            credits: [{ creditNoteId: newUuid(), invoiceId: invoice.uuid, amount: '1' }],
          }),
        ],
        ctx,
      ),
    ).rejects.toMatchObject({ details: { permission: 'credit_notes.write' } });

    await expect(record([receipt('100')], ctx)).resolves.toMatchObject({
      payments: [{ amount: '100' }],
    });
  });
});
