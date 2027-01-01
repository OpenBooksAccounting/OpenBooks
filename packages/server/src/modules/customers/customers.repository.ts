import type { AgingBucket } from '@openbooks/shared-types';
import { AGING_BUCKET_UPPER_BOUNDS, AGING_BUCKETS } from '@openbooks/shared-types';
import { sql, type Expression, type RawBuilder, type SqlBool } from 'kysely';

import type { KeysetDirection, KeysetOrdering, KeysetPage, TenantDatabase } from '../../db';
import { applyKeyset, integerKey, textKey, toKeysetPage, uuidKey } from '../../db';
import { escapeLike } from '../bills/register.repository';

/**
 * Data access for the Customers page: a contact and where it stands.
 *
 * Every figure is derived (D-34) and the list is sorted and filtered by them, so they
 * are derived in SQL, as `bills/register.repository.ts` does. Here each is a `LATERAL`
 * derived table so a contact's figures are computed once per row and the sort, the
 * filter and the select all name one column. Every inner table is pinned to the
 * tenant-scoped `contacts` row's `org_id`, which is where the org scope comes from.
 *
 * "Open" is the document's state now, not as at `asOf`: `asOf` only decides how late
 * an open invoice is. The Invoices page draws the same line; the aging report
 * (`reports/aging.repository.ts`) is the as-at one, and the two differ only for
 * documents dated after `asOf`.
 *
 * Measured on MySQL 8.4 in the test container, after `ANALYZE TABLE`: 300 customers,
 * 3,000 one-line invoices, 300 part-payments: 13 ms for a page in the default sort, 18 ms
 * filtered by age, 17 ms for the summary.
 */

/** Gross less everything allocated, for the `ar_documents` row named `doc`. */
function outstandingOf(doc: 'doc' | 'ar_documents'): RawBuilder<string> {
  const orgId = sql.ref(`${doc}.org_id`);
  const id = sql.ref(`${doc}.id`);
  return sql<string>`(
    (SELECT COALESCE(SUM(line.line_amount_minor + line.tax_amount_minor), 0)
       FROM ar_document_lines AS line
      WHERE line.org_id = ${orgId} AND line.document_id = ${id})
    - (SELECT COALESCE(SUM(applied.amount_minor), 0)
         FROM ar_allocations AS applied
        WHERE applied.org_id = ${orgId} AND applied.invoice_id = ${id})
  )`;
}

/**
 * Whether a due date falls in a bucket, from the bounds `aging.service.ts#bucketFor`
 * reads, so "31-60" means the same here as in the report.
 */
function inBucket(bucket: AgingBucket, dueDate: string, asOf: string): RawBuilder<SqlBool> {
  const index = AGING_BUCKETS.indexOf(bucket);
  const days = sql`DATEDIFF(${asOf}, ${sql.ref(dueDate)})`;
  const lower = AGING_BUCKET_UPPER_BOUNDS[index - 1];
  const upper = AGING_BUCKET_UPPER_BOUNDS[index];
  const conditions = [
    ...(lower === undefined ? [] : [sql`${days} > ${lower}`]),
    ...(upper === undefined ? [] : [sql`${days} <= ${upper}`]),
  ];
  return sql<SqlBool>`(${sql.join(conditions, sql` AND `)})`;
}

function openInvoices(asOf: string, age: AgingBucket | undefined) {
  const inAge = age === undefined ? sql`0` : inBucket(age, 'open_invoice.due_date', asOf);
  return sql<{ owed: string }>`LATERAL (
    SELECT
      COALESCE(SUM(open_invoice.outstanding), 0) AS owed,
      COALESCE(SUM(CASE WHEN open_invoice.due_date < ${asOf}
                        THEN open_invoice.outstanding ELSE 0 END), 0) AS overdue,
      COALESCE(SUM(${inAge}), 0) AS in_age
    FROM (
      SELECT doc.due_date, ${outstandingOf('doc')} AS outstanding
        FROM ar_documents AS doc
       WHERE doc.org_id = contacts.org_id AND doc.contact_id = contacts.id
         AND doc.document_type = 'invoice'
         AND doc.journal_id IS NOT NULL AND doc.void_journal_id IS NULL
    ) AS open_invoice
    WHERE open_invoice.outstanding > 0
  )`.as('inv');
}

const RECEIPTS = sql<{ unapplied: string }>`LATERAL (
  SELECT
    COALESCE(SUM(payment.amount_minor - (
      SELECT COALESCE(SUM(applied.amount_minor), 0)
        FROM ar_allocations AS applied
       WHERE applied.org_id = payment.org_id AND applied.payment_id = payment.id
    )), 0) AS unapplied,
    MAX(payment.payment_date) AS last_date
  FROM payments AS payment
  WHERE payment.org_id = contacts.org_id AND payment.contact_id = contacts.id
    AND payment.direction = 'received' AND payment.void_journal_id IS NULL
)`.as('pay');

const CREDIT_NOTES = sql<{ unapplied: string }>`LATERAL (
  SELECT
    COALESCE(SUM(
      (SELECT COALESCE(SUM(line.line_amount_minor + line.tax_amount_minor), 0)
         FROM ar_document_lines AS line
        WHERE line.org_id = note.org_id AND line.document_id = note.id)
      - (SELECT COALESCE(SUM(applied.amount_minor), 0)
           FROM ar_allocations AS applied
          WHERE applied.org_id = note.org_id AND applied.credit_note_id = note.id)
    ), 0) AS unapplied
  FROM ar_documents AS note
  WHERE note.org_id = contacts.org_id AND note.contact_id = contacts.id
    AND note.document_type = 'credit_note'
    AND note.journal_id IS NOT NULL AND note.void_journal_id IS NULL
)`.as('credit');

/**
 * AR does not require `is_customer` to raise an invoice, so a contact that owes money
 * is a customer here whatever its flag says. Without it the page's totals would fall
 * short of the invoices they are meant to add up to.
 */
const IS_CUSTOMER = sql<SqlBool>`(contacts.is_customer = 1 OR EXISTS (
  SELECT 1 FROM ar_documents AS doc
   WHERE doc.org_id = contacts.org_id AND doc.contact_id = contacts.id
     AND doc.document_type = 'invoice'
     AND doc.journal_id IS NOT NULL AND doc.void_journal_id IS NULL
     AND ${outstandingOf('doc')} > 0
))`;

export type CustomerSort = 'name' | 'owed' | 'overdue' | 'lastPayment';

export interface CustomerFilters {
  readonly asOf: string;
  /** One contact, customer or not. Otherwise the list of customers. */
  readonly contactId?: Buffer;
  readonly show?: 'active' | 'owes' | 'inactive' | 'all';
  readonly q?: string;
  readonly age?: AgingBucket;
}

export interface CustomerPageRequest {
  readonly sort: CustomerSort;
  readonly direction: KeysetDirection;
  readonly limit: number;
  readonly cursor: string | undefined;
}

export interface CustomerRow {
  readonly id: Buffer;
  readonly display_name: string;
  readonly email: string | null;
  readonly phone: string | null;
  readonly is_active: number;
  readonly owed: bigint;
  readonly overdue: bigint;
  readonly credit: bigint;
  readonly last_payment_date: string | null;
  /** `TO_DAYS` of the last payment, or 0 for none, so a cursor never holds a null. */
  readonly last_payment_day: bigint;
}

/** `contacts.display_name` is VARCHAR(255). */
const NAME_MAX_LENGTH = 255;

const LAST_PAYMENT_DAY = sql<string>`COALESCE(TO_DAYS(pay.last_date), 0)`;

function orderingFor(sort: CustomerSort): KeysetOrdering<CustomerRow> {
  const id = uuidKey<CustomerRow>('contacts.id', (row) => row.id);
  switch (sort) {
    case 'name':
      return [textKey('contacts.display_name', (row) => row.display_name, NAME_MAX_LENGTH), id];
    case 'owed':
      return [integerKey('owed', sql`inv.owed`, (row) => row.owed), id];
    case 'overdue':
      return [integerKey('overdue', sql`inv.overdue`, (row) => row.overdue), id];
    case 'lastPayment':
      return [integerKey('last_payment', LAST_PAYMENT_DAY, (row) => row.last_payment_day), id];
  }
}

export async function selectCustomerPage(
  db: TenantDatabase,
  filters: CustomerFilters,
  page: CustomerPageRequest,
): Promise<KeysetPage<CustomerRow> & { readonly total: number }> {
  const ordering = orderingFor(page.sort);
  const inv = () => openInvoices(filters.asOf, filters.age);

  const matching = () => {
    let query = db.selectFrom('contacts');
    for (const predicate of predicatesFor(filters)) query = query.where(predicate);
    return query;
  };

  const rowsQuery = matching()
    .leftJoin(inv(), (join) => join.onTrue())
    .leftJoin(RECEIPTS, (join) => join.onTrue())
    .leftJoin(CREDIT_NOTES, (join) => join.onTrue())
    .select([
      'contacts.id',
      'contacts.display_name',
      'contacts.email',
      'contacts.phone',
      'contacts.is_active',
    ])
    .select([
      sql<string>`inv.owed`.as('owed'),
      sql<string>`inv.overdue`.as('overdue'),
      sql<string>`pay.unapplied + credit.unapplied`.as('credit'),
      sql<string | null>`pay.last_date`.as('last_payment_date'),
      LAST_PAYMENT_DAY.as('last_payment_day'),
    ]);
  const filtered = needsInvoices(filters) ? rowsQuery.where(invoicePredicate(filters)) : rowsQuery;

  // The count joins the figures only when a filter reads them.
  const counted = needsInvoices(filters)
    ? matching()
        .leftJoin(inv(), (join) => join.onTrue())
        .where(invoicePredicate(filters))
        .select(sql<string>`COUNT(*)`.as('total'))
    : matching().select(sql<string>`COUNT(*)`.as('total'));

  const [rows, total] = await Promise.all([
    applyKeyset(filtered, ordering, page.limit, page.cursor, page.direction).execute(),
    counted.executeTakeFirstOrThrow(),
  ]);

  const typed = rows.map((row): CustomerRow => ({
    ...row,
    owed: BigInt(row.owed),
    overdue: BigInt(row.overdue),
    credit: BigInt(row.credit),
    last_payment_day: BigInt(row.last_payment_day),
  }));

  return { ...toKeysetPage(typed, ordering, page.limit), total: Number(total.total) };
}

function needsInvoices(filters: CustomerFilters): boolean {
  return filters.show === 'owes' || filters.age !== undefined;
}

function invoicePredicate(filters: CustomerFilters): RawBuilder<SqlBool> {
  return sql<SqlBool>`(${sql.join(
    [
      ...(filters.show === 'owes' ? [sql`inv.owed > 0`] : []),
      ...(filters.age === undefined ? [] : [sql`inv.in_age > 0`]),
    ],
    sql` AND `,
  )})`;
}

function predicatesFor(filters: CustomerFilters): readonly Expression<SqlBool>[] {
  const predicates: Expression<SqlBool>[] = [
    filters.contactId === undefined
      ? IS_CUSTOMER
      : sql<SqlBool>`contacts.id = ${filters.contactId}`,
  ];

  if (filters.show === 'active') predicates.push(sql<SqlBool>`contacts.is_active = 1`);
  if (filters.show === 'inactive') predicates.push(sql<SqlBool>`contacts.is_active = 0`);

  if (filters.q !== undefined) {
    const pattern = `%${escapeLike(filters.q)}%`;
    predicates.push(sql<SqlBool>`(
      contacts.display_name LIKE ${pattern}
      OR contacts.legal_name LIKE ${pattern}
      OR contacts.email LIKE ${pattern}
      OR contacts.phone LIKE ${pattern}
      OR contacts.code LIKE ${pattern}
    )`);
  }

  return predicates;
}

export interface OpenInvoiceRow {
  readonly contact_id: Buffer;
  readonly bucket: AgingBucket;
  readonly outstanding: bigint;
}

/** Every open invoice of the org with its bucket: the same "open" the list sums. */
export async function selectOpenInvoiceBuckets(
  db: TenantDatabase,
  asOf: string,
): Promise<readonly OpenInvoiceRow[]> {
  const cases = AGING_BUCKETS.map(
    (bucket) => sql`WHEN ${inBucket(bucket, 'ar_documents.due_date', asOf)} THEN ${bucket}`,
  );

  const outstanding = outstandingOf('ar_documents');

  const rows = await db
    .selectFrom('ar_documents')
    .select('ar_documents.contact_id')
    .select([
      sql<AgingBucket>`CASE ${sql.join(cases, sql` `)} END`.as('bucket'),
      outstanding.as('outstanding'),
    ])
    .where('ar_documents.document_type', '=', 'invoice')
    .where('ar_documents.journal_id', 'is not', null)
    .where('ar_documents.void_journal_id', 'is', null)
    .where(sql<SqlBool>`${outstanding} > 0`)
    .execute();

  return rows.map((row) => ({ ...row, outstanding: BigInt(row.outstanding) }));
}
