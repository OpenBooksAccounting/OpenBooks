import type { PaymentRail } from '@openbooks/shared-types';
import { sql, type Expression, type SqlBool } from 'kysely';

import type { KeysetDirection, KeysetOrdering, KeysetPage, TenantDatabase } from '../../db';
import {
  applyKeyset,
  calendarDateKey,
  counterKey,
  integerKey,
  textKey,
  toKeysetPage,
  uuidKey,
} from '../../db';
import { escapeLike } from '../bills/register.repository';

/**
 * Data access for the payments-made list.
 *
 * A payment does not know how it was paid: rails are tags on the pending payment that
 * became it (D-110), so `rail` is looked up through `issued_payment_id` and is null for
 * a payment nobody queued.
 */
const RAIL = sql<PaymentRail | null>`(
  SELECT queued.rail FROM pending_payments AS queued
  WHERE queued.org_id = payments.org_id AND queued.issued_payment_id = payments.id
  LIMIT 1
)`;

/** Alphabetical as the page labels them (ACH, Check, Wire), with unqueued ones last. */
const RAIL_ORDER = sql<string>`COALESCE(NULLIF(FIELD(${RAIL}, 'ach', 'check', 'wire'), 0), 9)`;

const IS_VOID = sql<string>`(payments.void_journal_id IS NOT NULL)`;

export type VendorPaymentSort = 'date' | 'payee' | 'rail' | 'status' | 'amount';

export interface VendorPaymentFilters {
  readonly q?: string;
  readonly rail?: PaymentRail;
  readonly status?: 'recorded' | 'void';
  readonly from?: string;
  readonly to?: string;
}

export interface VendorPaymentRow {
  readonly id: Buffer;
  readonly contact_id: Buffer;
  readonly payee_name: string;
  readonly payment_date: string;
  readonly sequence_number: bigint;
  readonly amount_minor: bigint;
  readonly reference: string | null;
  readonly void_journal_id: Buffer | null;
  readonly rail: PaymentRail | null;
  readonly rail_order: bigint;
}

export interface VendorPaymentPageRow extends KeysetPage<VendorPaymentRow> {
  readonly total: number;
  readonly totalAmount: bigint;
  readonly voided: number;
}

function orderingFor(sort: VendorPaymentSort): KeysetOrdering<VendorPaymentRow> {
  const id = uuidKey<VendorPaymentRow>('payments.id', (row) => row.id);
  switch (sort) {
    case 'date':
      // A run pays many vendors on one date; the payment number keeps them in the order paid.
      return [
        calendarDateKey('payments.payment_date', (row) => row.payment_date),
        counterKey('payments.sequence_number', (row) => row.sequence_number),
        id,
      ];
    case 'payee':
      return [textKey('contacts.display_name', (row) => row.payee_name, 255), id];
    case 'rail':
      return [integerKey('rail', RAIL_ORDER, (row) => row.rail_order), id];
    case 'status':
      return [integerKey('void', IS_VOID, (row) => (row.void_journal_id === null ? 0n : 1n)), id];
    case 'amount':
      return [counterKey('payments.amount_minor', (row) => row.amount_minor), id];
  }
}

export async function selectVendorPaymentsPage(
  db: TenantDatabase,
  filters: VendorPaymentFilters,
  page: {
    readonly sort: VendorPaymentSort;
    readonly direction: KeysetDirection;
    readonly limit: number;
    readonly cursor: string | undefined;
  },
): Promise<VendorPaymentPageRow> {
  const ordering = orderingFor(page.sort);

  const matching = () => {
    let query = db
      .selectFrom('payments')
      .innerJoin('contacts', (join) =>
        join
          .onRef('contacts.id', '=', 'payments.contact_id')
          .onRef('contacts.org_id', '=', 'payments.org_id'),
      )
      .where('payments.direction', '=', 'paid');
    for (const predicate of predicatesFor(filters)) query = query.where(predicate);
    return query;
  };

  const counts = sql<string>`payments.void_journal_id IS NULL`;
  const [rows, summed] = await Promise.all([
    applyKeyset(
      matching()
        .select([
          'payments.id',
          'payments.contact_id',
          'contacts.display_name as payee_name',
          'payments.payment_date',
          'payments.sequence_number',
          'payments.amount_minor',
          'payments.reference',
          'payments.void_journal_id',
        ])
        .select([RAIL.as('rail'), RAIL_ORDER.as('rail_order')]),
      ordering,
      page.limit,
      page.cursor,
      page.direction,
    ).execute(),
    matching()
      .select([
        sql<string>`COUNT(*)`.as('total'),
        sql<string>`COALESCE(SUM(${IS_VOID}), 0)`.as('voided'),
        (filters.status === 'void'
          ? sql<string>`COALESCE(SUM(payments.amount_minor), 0)`
          : sql<string>`COALESCE(SUM(CASE WHEN ${counts} THEN payments.amount_minor ELSE 0 END), 0)`
        ).as('total_amount'),
      ])
      .executeTakeFirstOrThrow(),
  ]);

  const typed = rows.map((row): VendorPaymentRow => ({
    ...row,
    rail_order: BigInt(row.rail_order),
  }));

  return {
    ...toKeysetPage(typed, ordering, page.limit),
    total: Number(summed.total),
    totalAmount: BigInt(summed.total_amount),
    voided: Number(summed.voided),
  };
}

/**
 * What the payment was for, searched the way `selectPaidBills` lists it: the bills it is
 * applied to, or the ones it was issued for once a void has removed its allocations.
 */
function paysBillLike(pattern: string): Expression<SqlBool> {
  return sql<SqlBool>`(
    EXISTS (
      SELECT 1 FROM ap_allocations AS applied
      INNER JOIN ap_documents AS bill ON bill.id = applied.bill_id AND bill.org_id = applied.org_id
      WHERE applied.org_id = payments.org_id AND applied.payment_id = payments.id
        AND bill.reference LIKE ${pattern}
    ) OR EXISTS (
      SELECT 1 FROM pending_payments AS queued
      INNER JOIN pending_payment_intents AS intent
        ON intent.pending_payment_id = queued.id AND intent.org_id = queued.org_id
      INNER JOIN ap_documents AS bill ON bill.id = intent.bill_id AND bill.org_id = intent.org_id
      WHERE queued.org_id = payments.org_id AND queued.issued_payment_id = payments.id
        AND bill.reference LIKE ${pattern}
    )
  )`;
}

function predicatesFor(filters: VendorPaymentFilters): readonly Expression<SqlBool>[] {
  const predicates: Expression<SqlBool>[] = [];
  if (filters.q !== undefined) {
    const pattern = `%${escapeLike(filters.q)}%`;
    predicates.push(sql<SqlBool>`(
      contacts.display_name LIKE ${pattern}
      OR payments.reference LIKE ${pattern}
      OR ${paysBillLike(pattern)}
    )`);
  }
  if (filters.rail !== undefined) predicates.push(sql<SqlBool>`${RAIL} = ${filters.rail}`);
  if (filters.status !== undefined) {
    predicates.push(
      filters.status === 'void'
        ? sql<SqlBool>`payments.void_journal_id IS NOT NULL`
        : sql<SqlBool>`payments.void_journal_id IS NULL`,
    );
  }
  if (filters.from !== undefined) {
    predicates.push(sql<SqlBool>`payments.payment_date >= ${filters.from}`);
  }
  if (filters.to !== undefined) {
    predicates.push(sql<SqlBool>`payments.payment_date <= ${filters.to}`);
  }
  return predicates;
}

export interface PaidBillRow {
  readonly payment_id: Buffer;
  readonly bill_id: Buffer;
  readonly reference: string | null;
  readonly sequence_number: bigint | null;
}

/** The bills each payment on a page paid, keyed by hex payment id, each bill once. */
export async function selectPaidBills(
  db: TenantDatabase,
  paymentIds: readonly Buffer[],
): Promise<ReadonlyMap<string, readonly PaidBillRow[]>> {
  const byPayment = new Map<string, Map<string, PaidBillRow>>();
  if (paymentIds.length === 0) return new Map();

  const [applied, issuedFor] = await Promise.all([
    db
      .selectFrom('ap_allocations')
      .innerJoin('ap_documents', (join) =>
        join
          .onRef('ap_documents.id', '=', 'ap_allocations.bill_id')
          .onRef('ap_documents.org_id', '=', 'ap_allocations.org_id'),
      )
      .select([
        'ap_allocations.payment_id',
        'ap_allocations.bill_id',
        'ap_documents.reference',
        'ap_documents.sequence_number',
      ])
      .where('ap_allocations.payment_id', 'in', paymentIds)
      .orderBy('ap_documents.sequence_number')
      .execute(),
    db
      .selectFrom('pending_payments')
      .innerJoin('pending_payment_intents', (join) =>
        join
          .onRef('pending_payment_intents.pending_payment_id', '=', 'pending_payments.id')
          .onRef('pending_payment_intents.org_id', '=', 'pending_payments.org_id'),
      )
      .innerJoin('ap_documents', (join) =>
        join
          .onRef('ap_documents.id', '=', 'pending_payment_intents.bill_id')
          .onRef('ap_documents.org_id', '=', 'pending_payment_intents.org_id'),
      )
      .select([
        'pending_payments.issued_payment_id as payment_id',
        'pending_payment_intents.bill_id',
        'ap_documents.reference',
        'ap_documents.sequence_number',
      ])
      .where('pending_payments.issued_payment_id', 'in', paymentIds)
      .orderBy('ap_documents.sequence_number')
      .execute(),
  ]);

  for (const row of [...applied, ...issuedFor]) {
    if (row.payment_id === null) continue;
    const key = row.payment_id.toString('hex');
    const bills = byPayment.get(key) ?? new Map<string, PaidBillRow>();
    bills.set(row.bill_id.toString('hex'), { ...row, payment_id: row.payment_id });
    byPayment.set(key, bills);
  }

  return new Map([...byPayment].map(([key, bills]) => [key, [...bills.values()]]));
}
