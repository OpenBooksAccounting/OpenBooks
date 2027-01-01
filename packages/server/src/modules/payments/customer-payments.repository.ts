import type { CustomerPaymentState } from '@openbooks/shared-types';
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
import { invoiceNumberOf } from '../invoices/register.repository';

/**
 * Data access for the payments-received list, the AR mirror of
 * `pay-bills/vendor-payments.repository.ts`.
 *
 * What is left unapplied is derived, as everything about a settlement is (D-34). A void
 * deletes its allocations, so it is pinned to zero rather than reading as all unapplied.
 */
const UNAPPLIED = sql<string>`(CASE WHEN payments.void_journal_id IS NOT NULL THEN 0 ELSE
  payments.amount_minor - (
    SELECT COALESCE(SUM(applied.amount_minor), 0)
    FROM ar_allocations AS applied
    WHERE applied.org_id = payments.org_id AND applied.payment_id = payments.id
  )
END)`;

const STATE = sql<CustomerPaymentState>`(CASE
  WHEN payments.void_journal_id IS NOT NULL THEN 'void'
  WHEN ${UNAPPLIED} > 0 THEN 'to_apply'
  ELSE 'applied'
END)`;

/** Alphabetical as the page labels them. */
const STATE_ORDER = sql<string>`FIELD(${STATE}, 'applied', 'to_apply', 'void')`;

export type CustomerPaymentSort = 'date' | 'customer' | 'state' | 'amount';

export interface CustomerPaymentFilters {
  readonly q?: string;
  /** `undefined` inside means "a malformed id", which matches nothing. */
  readonly contactId?: Buffer | undefined;
  readonly state?: CustomerPaymentState;
  readonly from?: string;
  readonly to?: string;
}

export interface CustomerPaymentRow {
  readonly id: Buffer;
  readonly contact_id: Buffer;
  readonly customer_name: string;
  readonly payment_date: string;
  readonly sequence_number: bigint;
  readonly amount_minor: bigint;
  readonly reference: string | null;
  readonly unapplied: bigint;
  readonly state: CustomerPaymentState;
  readonly state_order: bigint;
}

export interface CustomerPaymentPageRow extends KeysetPage<CustomerPaymentRow> {
  readonly total: number;
  readonly totalAmount: bigint;
  readonly voided: number;
}

function orderingFor(sort: CustomerPaymentSort): KeysetOrdering<CustomerPaymentRow> {
  const id = uuidKey<CustomerPaymentRow>('payments.id', (row) => row.id);
  switch (sort) {
    case 'date':
      return [
        calendarDateKey('payments.payment_date', (row) => row.payment_date),
        counterKey('payments.sequence_number', (row) => row.sequence_number),
        id,
      ];
    case 'customer':
      return [textKey('contacts.display_name', (row) => row.customer_name, 255), id];
    case 'state':
      return [integerKey('state_order', STATE_ORDER, (row) => row.state_order), id];
    case 'amount':
      return [counterKey('payments.amount_minor', (row) => row.amount_minor), id];
  }
}

export async function selectCustomerPaymentsPage(
  db: TenantDatabase,
  filters: CustomerPaymentFilters,
  page: {
    readonly sort: CustomerPaymentSort;
    readonly direction: KeysetDirection;
    readonly limit: number;
    readonly cursor: string | undefined;
  },
): Promise<CustomerPaymentPageRow> {
  const ordering = orderingFor(page.sort);

  const matching = () => {
    let query = db
      .selectFrom('payments')
      .innerJoin('contacts', (join) =>
        join
          .onRef('contacts.id', '=', 'payments.contact_id')
          .onRef('contacts.org_id', '=', 'payments.org_id'),
      )
      .where('payments.direction', '=', 'received');
    for (const predicate of predicatesFor(filters)) query = query.where(predicate);
    return query;
  };

  const [rows, summed] = await Promise.all([
    applyKeyset(
      matching()
        .select([
          'payments.id',
          'payments.contact_id',
          'contacts.display_name as customer_name',
          'payments.payment_date',
          'payments.sequence_number',
          'payments.amount_minor',
          'payments.reference',
        ])
        .select([UNAPPLIED.as('unapplied'), STATE.as('state'), STATE_ORDER.as('state_order')]),
      ordering,
      page.limit,
      page.cursor,
      page.direction,
    ).execute(),
    matching()
      .select([
        sql<string>`COUNT(*)`.as('total'),
        sql<string>`COALESCE(SUM(payments.void_journal_id IS NOT NULL), 0)`.as('voided'),
        (filters.state === 'void'
          ? sql<string>`COALESCE(SUM(payments.amount_minor), 0)`
          : sql<string>`COALESCE(SUM(
              CASE WHEN payments.void_journal_id IS NULL THEN payments.amount_minor ELSE 0 END
            ), 0)`
        ).as('total_amount'),
      ])
      .executeTakeFirstOrThrow(),
  ]);

  const typed = rows.map((row): CustomerPaymentRow => ({
    ...row,
    unapplied: BigInt(row.unapplied),
    state_order: BigInt(row.state_order),
  }));

  return {
    ...toKeysetPage(typed, ordering, page.limit),
    total: Number(summed.total),
    totalAmount: BigInt(summed.total_amount),
    voided: Number(summed.voided),
  };
}

function paysInvoiceNumbered(number: string): Expression<SqlBool> {
  return sql<SqlBool>`EXISTS (
    SELECT 1 FROM ar_allocations AS applied
    INNER JOIN ar_documents AS invoice
      ON invoice.id = applied.invoice_id AND invoice.org_id = applied.org_id
    WHERE applied.org_id = payments.org_id AND applied.payment_id = payments.id
      AND CAST(invoice.sequence_number AS CHAR) = ${number}
  )`;
}

function predicatesFor(filters: CustomerPaymentFilters): readonly Expression<SqlBool>[] {
  const predicates: Expression<SqlBool>[] = [];

  if ('contactId' in filters) {
    // A malformed id matches nothing, which is what an unknown one does (A7).
    predicates.push(
      filters.contactId === undefined
        ? sql<SqlBool>`FALSE`
        : sql<SqlBool>`payments.contact_id = ${filters.contactId}`,
    );
  }
  if (filters.q !== undefined) {
    const pattern = `%${escapeLike(filters.q)}%`;
    const number = invoiceNumberOf(filters.q);
    predicates.push(sql<SqlBool>`(
      contacts.display_name LIKE ${pattern}
      OR payments.reference LIKE ${pattern}
      OR ${number === null ? sql<SqlBool>`FALSE` : paysInvoiceNumbered(number)}
    )`);
  }
  if (filters.state !== undefined) predicates.push(sql<SqlBool>`${STATE} = ${filters.state}`);
  if (filters.from !== undefined) {
    predicates.push(sql<SqlBool>`payments.payment_date >= ${filters.from}`);
  }
  if (filters.to !== undefined) {
    predicates.push(sql<SqlBool>`payments.payment_date <= ${filters.to}`);
  }
  return predicates;
}

export interface AppliedInvoiceRow {
  readonly invoice_id: Buffer;
  readonly sequence_number: bigint;
}

/** The invoices each payment on a page is applied to, keyed by hex payment id, each once. */
export async function selectAppliedInvoices(
  db: TenantDatabase,
  paymentIds: readonly Buffer[],
): Promise<ReadonlyMap<string, readonly AppliedInvoiceRow[]>> {
  const byPayment = new Map<string, Map<string, AppliedInvoiceRow>>();
  if (paymentIds.length === 0) return new Map();

  const applied = await db
    .selectFrom('ar_allocations')
    .innerJoin('ar_documents', (join) =>
      join
        .onRef('ar_documents.id', '=', 'ar_allocations.invoice_id')
        .onRef('ar_documents.org_id', '=', 'ar_allocations.org_id'),
    )
    .select([
      'ar_allocations.payment_id',
      'ar_allocations.invoice_id',
      'ar_documents.sequence_number',
    ])
    .where('ar_allocations.payment_id', 'in', paymentIds)
    .orderBy('ar_documents.sequence_number')
    .execute();

  for (const row of applied) {
    // Only an approved invoice can be allocated to, and approval is what numbers it.
    if (row.payment_id === null || row.sequence_number === null) continue;
    const key = row.payment_id.toString('hex');
    const invoices = byPayment.get(key) ?? new Map<string, AppliedInvoiceRow>();
    invoices.set(row.invoice_id.toString('hex'), {
      invoice_id: row.invoice_id,
      sequence_number: row.sequence_number,
    });
    byPayment.set(key, invoices);
  }

  return new Map([...byPayment].map(([key, invoices]) => [key, [...invoices.values()]]));
}
