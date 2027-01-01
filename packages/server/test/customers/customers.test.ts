import {
  AGING_BUCKETS,
  customerAccountPageSchema,
  customersSummarySchema,
  type AgingBucket,
  type CustomerAccount,
  type ListCustomersQuery,
} from '@openbooks/shared-types';
import { beforeEach, describe, expect, it } from 'vitest';

import { NotFoundError, PermissionDeniedError } from '../../src/errors';
import { customersSummary, getCustomer, listCustomers } from '../../src/modules/customers';
import { invoicesSummary } from '../../src/modules/invoices';
import type { PermissionKey } from '../../src/modules/permissions';
import { bufferToUuid, newUuid, uuidToBuffer } from '../db';
import { allocationIn } from '../invoices/support';
import {
  contactIn,
  contextFor,
  documentIn,
  sceneIn,
  useServiceDatabase,
  type ContactFixture,
  type DocumentFixture,
  type DocumentOptions,
  type Scene,
} from '../payments/support';

const db = useServiceDatabase();

const AS_OF = '2026-06-30';

let scene: Scene;
let paymentNumber = 1n;

beforeEach(async () => {
  scene = await sceneIn(db);
});

function invoice(
  contact: ContactFixture,
  amountMinor: bigint,
  dueDate: string,
  options: DocumentOptions = {},
): Promise<DocumentFixture> {
  return documentIn(db, scene, 'invoice', {
    contactId: contact.id,
    amountMinor,
    dueDate,
    ...options,
  });
}

async function payment(
  contact: ContactFixture,
  amountMinor: bigint,
  date: string,
  options: { readonly voided?: boolean; readonly direction?: 'received' | 'paid' } = {},
): Promise<Buffer> {
  const post = (source: 'payment' | 'reversal', reversesJournalId?: Buffer) =>
    db.factories.journal({
      orgId: scene.orgId,
      periodId: scene.periodId,
      entryDate: scene.date,
      actorId: scene.userId,
      source,
      ...(reversesJournalId === undefined ? {} : { reversesJournalId }),
      lines: [
        { accountId: scene.bank.id, debitMinor: amountMinor },
        { accountId: scene.receivable.id, creditMinor: amountMinor },
      ],
    });
  const journal = await post('payment');
  const reversal = options.voided === true ? await post('reversal', journal.id) : undefined;
  const id = uuidToBuffer(newUuid());
  await db.app
    .insertInto('payments')
    .values({
      id,
      org_id: scene.orgId,
      direction: options.direction ?? 'received',
      sequence_number: paymentNumber++,
      contact_id: contact.id,
      payment_date: date,
      amount_minor: amountMinor,
      bank_account_id: scene.bank.id,
      reference: null,
      memo: null,
      journal_id: journal.id,
      void_journal_id: reversal?.id ?? null,
      created_by_user_id: scene.userId,
    })
    .execute();
  return id;
}

function allocate(
  target: DocumentFixture,
  amountMinor: bigint,
  source: { readonly paymentId?: Buffer; readonly creditNoteId?: Buffer },
): Promise<Buffer> {
  return allocationIn(db, scene.orgId, {
    invoiceId: target.id,
    amountMinor,
    allocatedOn: scene.date,
    userId: scene.userId,
    ...source,
  });
}

async function party(
  name: string,
  fields: Partial<{
    is_customer: number;
    is_active: number;
    email: string;
    phone: string;
    legal_name: string;
    code: string;
  }> = {},
): Promise<ContactFixture> {
  const contact = await contactIn(db, scene.orgId, name);
  if (Object.keys(fields).length > 0) {
    await db.app.updateTable('contacts').set(fields).where('id', '=', contact.id).execute();
  }
  return contact;
}

/** Every page of a list, walked with the cursor. */
async function all(query: ListCustomersQuery = {}): Promise<readonly CustomerAccount[]> {
  const items: CustomerAccount[] = [];
  let cursor: string | undefined;
  let total: number | undefined;
  do {
    const page = customerAccountPageSchema.parse(
      await listCustomers(
        { asOf: AS_OF, ...query, ...(cursor === undefined ? {} : { cursor }) },
        scene.ctx,
      ),
    );
    total ??= page.total;
    expect(page.total).toBe(total);
    items.push(...page.items);
    cursor = page.nextCursor ?? undefined;
  } while (cursor !== undefined);
  expect(items).toHaveLength(total);
  return items;
}

const names = async (query: ListCustomersQuery) => (await all(query)).map((item) => item.name);

const sum = (values: readonly string[]) =>
  values.reduce((total, value) => total + BigInt(value), 0n);

describe('figures', () => {
  it('derives owed, overdue, credit and last payment, ignoring drafts and voids', async () => {
    const acme = await party('Figures Co', { email: 'ap@figures.example', phone: '555-0100' });

    const partPaid = await invoice(acme, 10_000n, '2026-06-01');
    await invoice(acme, 5_000n, '2026-07-15');
    await invoice(acme, 700n, AS_OF);
    const paid = await invoice(acme, 2_000n, '2026-05-01');
    await invoice(acme, 99_000n, '2026-05-01', { draft: true });
    await invoice(acme, 88_000n, '2026-05-01', { voided: true });

    // 3,000 to the part-paid invoice, 2,000 to the paid one, 1,000 unapplied.
    const received = await payment(acme, 6_000n, '2026-06-10');
    await allocate(partPaid, 3_000n, { paymentId: received });
    await allocate(paid, 2_000n, { paymentId: received });
    await payment(acme, 77_000n, '2026-06-25', { voided: true });
    // Money paid out is not a customer's credit or payment.
    await payment(acme, 55_000n, '2026-06-28', { direction: 'paid' });

    const note = await documentIn(db, scene, 'credit_note', {
      contactId: acme.id,
      amountMinor: 900n,
    });
    await allocate(partPaid, 400n, { creditNoteId: note.id });
    await documentIn(db, scene, 'credit_note', {
      contactId: acme.id,
      amountMinor: 44_000n,
      draft: true,
    });
    await documentIn(db, scene, 'credit_note', {
      contactId: acme.id,
      amountMinor: 33_000n,
      voided: true,
    });

    const account = await getCustomer(acme.uuid, { asOf: AS_OF }, scene.ctx);

    expect(account).toEqual({
      id: acme.uuid,
      name: 'Figures Co',
      email: 'ap@figures.example',
      phone: '555-0100',
      isActive: true,
      // 10,000 - 3,000 - 400, plus 5,000 and 700.
      owed: '12300',
      // Only the part-paid one: due today is not overdue.
      overdue: '6600',
      // 1,000 unapplied money and 500 unapplied credit note.
      creditAvailable: '1500',
      lastPaymentDate: '2026-06-10',
    });
    expect((await all({ q: 'Figures' }))[0]).toEqual(account);
  });

  it('is zero with no last payment for a customer with no history', async () => {
    const quiet = await party('Quiet Co');

    expect(await getCustomer(quiet.uuid, {}, scene.ctx)).toMatchObject({
      owed: '0',
      overdue: '0',
      creditAvailable: '0',
      lastPaymentDate: null,
    });
  });
});

describe('ties', () => {
  it('sums to the same total as the invoices summary and the open invoices', async () => {
    const one = await party('One');
    const two = await party('Two', { is_active: 0 });
    // Never flagged as a customer, but raised an invoice to.
    const unflagged = await party('Unflagged', { is_customer: 0 });
    const vendorOnly = await party('Vendor only', { is_customer: 0 });

    const open = [
      await invoice(one, 1_000n, '2026-06-30'),
      await invoice(one, 2_000n, '2026-06-29'),
      await invoice(one, 3_000n, '2026-05-31'),
      await invoice(two, 4_000n, '2026-05-30'),
      await invoice(two, 5_000n, '2026-04-30'),
      await invoice(two, 6_000n, '2026-04-01'),
      await invoice(unflagged, 7_000n, '2026-03-31'),
      await invoice(unflagged, 8_000n, '2026-01-01'),
    ];
    const first = open[0];
    if (first === undefined) throw new Error('no invoice');
    const received = await payment(one, 250n, '2026-06-01');
    await allocate(first, 250n, { paymentId: received });

    const summary = customersSummarySchema.parse(
      await customersSummary({ asOf: AS_OF }, scene.ctx),
    );
    const customers = await all({ show: 'all' });
    const invoices = await invoicesSummary({ asOf: AS_OF }, scene.ctx);

    expect(summary.buckets).toEqual([
      { bucket: 'current', amount: '750', customers: 1 },
      { bucket: 'days1To30', amount: '5000', customers: 1 },
      { bucket: 'days31To60', amount: '4000', customers: 1 },
      { bucket: 'days61To90', amount: '11000', customers: 1 },
      { bucket: 'days90Plus', amount: '15000', customers: 1 },
    ]);
    const bucketTotal = sum(summary.buckets.map((bucket) => bucket.amount));
    expect(bucketTotal).toBe(35_750n);
    expect(sum(customers.map((item) => item.owed))).toBe(bucketTotal);
    expect(invoices.totalUnpaid).toBe(bucketTotal.toString());
    expect(sum(customers.map((item) => item.overdue)).toString()).toBe(invoices.totalOverdue);
    expect(customers.map((item) => item.id)).not.toContain(vendorOnly.uuid);
    expect(customers.map((item) => item.id)).toContain(unflagged.uuid);
  });

  it('lists every bucket, empty ones included', async () => {
    const summary = await customersSummary({ asOf: AS_OF }, scene.ctx);

    expect(summary).toEqual({
      asOf: AS_OF,
      buckets: AGING_BUCKETS.map((bucket) => ({ bucket, amount: '0', customers: 0 })),
    });
  });
});

describe('show, age and search', () => {
  it('filters by show', async () => {
    // The scene's two contacts are active customers that owe nothing.
    const owing = await party('Owing');
    await party('Gone', { is_active: 0 });
    const goneOwing = await party('Gone owing', { is_active: 0 });
    await invoice(owing, 100n, AS_OF);
    await invoice(goneOwing, 200n, AS_OF);

    const sorted = { sort: 'name' } as const;
    expect(await names(sorted)).toEqual(['Acme Ltd', 'Beta Ltd', 'Owing']);
    expect(await names({ ...sorted, show: 'active' })).toEqual(['Acme Ltd', 'Beta Ltd', 'Owing']);
    expect(await names({ ...sorted, show: 'inactive' })).toEqual(['Gone', 'Gone owing']);
    expect(await names({ ...sorted, show: 'owes' })).toEqual(['Gone owing', 'Owing']);
    expect(await names({ ...sorted, show: 'all' })).toHaveLength(5);
  });

  it('filters by each age bucket at its boundaries', async () => {
    const dueDates: Record<AgingBucket, readonly string[]> = {
      current: ['2026-07-15', AS_OF],
      days1To30: ['2026-06-29', '2026-05-31'],
      days31To60: ['2026-05-30', '2026-05-01'],
      days61To90: ['2026-04-30', '2026-04-01'],
      days90Plus: ['2026-03-31', '2025-01-01'],
    };
    for (const bucket of AGING_BUCKETS) {
      for (const [index, dueDate] of dueDates[bucket].entries()) {
        await invoice(await party(`${bucket} ${String(index)}`), 100n, dueDate);
      }
    }

    for (const bucket of AGING_BUCKETS) {
      expect(await names({ age: bucket, sort: 'name' })).toEqual([`${bucket} 0`, `${bucket} 1`]);
    }
    expect(await names({ age: 'current', show: 'inactive' })).toEqual([]);
    expect(await names({ age: 'current', show: 'owes', sort: 'name' })).toEqual([
      'current 0',
      'current 1',
    ]);
  });

  it('searches every field, treating LIKE wildcards as text', async () => {
    await party('Searchable', {
      legal_name: 'Legal Entity GmbH',
      email: 'books@mail.example',
      phone: '+44 1234',
      code: 'CUST_7',
    });
    await party('Cust X7');
    await party('Half 50% off');
    await party('Half 500 off');

    for (const q of ['searcha', 'legal entity', 'books@', '1234', 'cust_7']) {
      expect(await names({ q })).toEqual(['Searchable']);
    }
    expect(await names({ q: '50%' })).toEqual(['Half 50% off']);
    expect(await names({ q: '\\' })).toEqual([]);
    expect(await names({ q: 'nothing like it' })).toEqual([]);
  });
});

describe('sorting and paging', () => {
  it('pages every sort in both directions without loss or repeat across ties', async () => {
    for (let index = 0; index < 9; index += 1) {
      // Names, amounts and payment dates all repeat, so each sort has ties.
      const contact = await party(`Tie ${String(index % 3)}`);
      if (index % 4 !== 0) {
        await invoice(contact, BigInt(100 * (index % 3)) + 100n, '2026-07-15');
        await invoice(contact, BigInt(50 * (index % 2)) + 50n, '2026-06-01');
      }
      if (index % 2 === 0) await payment(contact, 10n, `2026-06-0${String((index % 3) + 1)}`);
    }

    const value: Record<string, (item: CustomerAccount) => string | number> = {
      name: (item: CustomerAccount) => item.name,
      owed: (item: CustomerAccount) => Number(item.owed),
      overdue: (item: CustomerAccount) => Number(item.overdue),
      lastPayment: (item: CustomerAccount) => item.lastPaymentDate ?? '',
    };
    const everyone = await all({});
    expect(everyone).toHaveLength(11);

    for (const sort of ['name', 'owed', 'overdue', 'lastPayment'] as const) {
      for (const order of ['asc', 'desc'] as const) {
        const paged = await all({ sort, order, limit: 2 });
        expect(paged).toEqual(await all({ sort, order, limit: 200 }));
        expect(new Set(paged.map((item) => item.id)).size).toBe(11);
        const keys = paged.map(value[sort] ?? (() => ''));
        const ascending = [...keys].sort((a: string | number, b: string | number) =>
          a < b ? -1 : a > b ? 1 : 0,
        );
        expect(keys).toEqual(order === 'asc' ? ascending : ascending.reverse());
      }
    }

    expect(await all({})).toEqual(await all({ sort: 'overdue', order: 'desc' }));
    expect(await all({ sort: 'name' })).toEqual(await all({ sort: 'name', order: 'asc' }));
    expect(await all({ sort: 'owed' })).toEqual(await all({ sort: 'owed', order: 'desc' }));
  });
});

describe('isolation and permissions', () => {
  it("never shows or counts another org's customers or money", async () => {
    const mine = scene;
    const other = await sceneIn(db);
    scene = other;
    await invoice(other.contact, 9_999n, '2026-01-01');
    await payment(other.contact, 500n, '2026-06-01');
    scene = mine;

    const list = await all({ show: 'all' });
    expect(list.map((item) => item.id).sort()).toEqual([mine.contact.uuid, mine.other.uuid].sort());
    expect(sum(list.map((item) => item.owed))).toBe(0n);
    const summary = await customersSummary({ asOf: AS_OF }, mine.ctx);
    expect(sum(summary.buckets.map((bucket) => bucket.amount))).toBe(0n);
    await expect(getCustomer(other.contact.uuid, {}, mine.ctx)).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it('answers an unknown and a malformed id alike, and any contact of the org', async () => {
    for (const id of [newUuid(), 'not-a-uuid']) {
      await expect(getCustomer(id, {}, scene.ctx)).rejects.toThrow(NotFoundError);
    }
    const vendor = await party('Just a vendor', { is_customer: 0 });
    expect((await getCustomer(vendor.uuid, {}, scene.ctx)).name).toBe('Just a vendor');
  });

  it.each(['contacts.read', 'invoices.read'] as const)('refuses without %s', async (missing) => {
    const held = (['contacts.read', 'invoices.read'] as const).filter((key) => key !== missing);
    const ctx = contextFor(scene.orgUuid, await roleWith(held), scene.userUuid);

    for (const call of [
      () => listCustomers({}, ctx),
      () => customersSummary({}, ctx),
      () => getCustomer(bufferToUuid(scene.contact.id), {}, ctx),
    ]) {
      await expect(call()).rejects.toBeInstanceOf(PermissionDeniedError);
    }
  });
});

async function roleWith(permissions: readonly PermissionKey[]): Promise<string> {
  const uuid = newUuid();
  const id = uuidToBuffer(uuid);
  await db.app
    .insertInto('roles')
    .values({
      id,
      org_id: scene.orgId,
      code: `customers-${uuid.slice(0, 8)}`,
      name: 'Test role',
      description: 'Created by the customers suite.',
      is_system: 0,
    })
    .execute();
  await db.app
    .insertInto('role_permissions')
    .values(permissions.map((code) => ({ role_id: id, permission_code: code })))
    .execute();
  return uuid;
}
