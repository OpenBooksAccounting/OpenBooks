import type { InvoiceRegisterState } from '@openbooks/shared-types';
import { sql, type Expression, type RawBuilder, type SqlBool } from 'kysely';

import type { KeysetDirection, KeysetOrdering, KeysetPage, TenantDatabase } from '../../db';
import { applyKeyset, integerKey, textKey, toKeysetPage, uuidKey } from '../../db';
import { escapeLike } from '../bills/register.repository';

/**
 * Data access for the invoice register — the Invoices page's own list.
 *
 * The AR mirror of `bills/register.repository.ts`, which argues why outstanding and the
 * state are derived in SQL, one correlated subquery each. Nothing is ever "committed"
 * against an invoice, so that column has no counterpart here.
 *
 * The expressions restate `documentStatus` from `projection.ts`, and
 * `test/invoices/register.test.ts` holds the two against each other.
 */

const GROSS = sql<string>`(
  SELECT COALESCE(SUM(line.line_amount_minor + line.tax_amount_minor), 0)
  FROM ar_document_lines AS line
  WHERE line.org_id = ar_documents.org_id AND line.document_id = ar_documents.id
)`;

const ALLOCATED = sql<string>`(
  SELECT COALESCE(SUM(applied.amount_minor), 0)
  FROM ar_allocations AS applied
  WHERE applied.org_id = ar_documents.org_id AND applied.invoice_id = ar_documents.id
)`;

const LAST_SCHEDULED = sql`(
  SELECT MAX(reminder.sent_at) FROM dunning_sends AS reminder
  WHERE reminder.org_id = ar_documents.org_id AND reminder.invoice_id = ar_documents.id
    AND reminder.status = 'sent'
)`;

/** A send on or before the due date delivers the invoice; only a later one chases it. */
const LAST_RESENT_LATE = sql`(
  SELECT MAX(delivery.sent_at) FROM invoice_deliveries AS delivery
  WHERE delivery.org_id = ar_documents.org_id AND delivery.invoice_id = ar_documents.id
    AND delivery.status = 'sent' AND DATE(delivery.sent_at) > ar_documents.due_date
)`;

/** `GREATEST` is null if either side is, so each side stands in for the other. */
const LAST_REMINDED = sql<Date | null>`GREATEST(
  COALESCE(${LAST_SCHEDULED}, ${LAST_RESENT_LATE}),
  COALESCE(${LAST_RESENT_LATE}, ${LAST_SCHEDULED})
)`;

/** Due today is not overdue, the line `invoicesSummary` and aging's `current` both draw. */
function stateAsOf(asOf: string): RawBuilder<InvoiceRegisterState> {
  return sql<InvoiceRegisterState>`(CASE
    WHEN ar_documents.void_journal_id IS NOT NULL THEN 'void'
    WHEN ar_documents.journal_id IS NULL THEN 'draft'
    WHEN ${ALLOCATED} >= ${GROSS} THEN 'paid'
    WHEN ar_documents.due_date < ${asOf} THEN 'overdue'
    WHEN ${ALLOCATED} > 0 THEN 'part_paid'
    ELSE 'unpaid'
  END)`;
}

/**
 * The invoice number a search names, typed as displayed (`#12`), with the series prefix
 * (`INV-12`) or bare. Null when the text is not a number.
 */
export function invoiceNumberOf(q: string): string | null {
  return /^(?:#|inv[-\s]?)?0*([1-9][0-9]*)$/iu.exec(q)?.[1] ?? null;
}

export type RegisterSort = 'priority' | 'customer' | 'due' | 'state' | 'owed';

export interface RegisterFilters {
  readonly asOf: string;
  readonly q?: string;
  /** `undefined` inside means "a malformed id", which matches nothing. */
  readonly contactId?: Buffer | undefined;
  readonly state?: InvoiceRegisterState | 'open';
}

export interface RegisterPageRequest {
  readonly sort: RegisterSort;
  readonly direction: KeysetDirection;
  readonly limit: number;
  readonly cursor: string | undefined;
}

export interface RegisterRow {
  readonly id: Buffer;
  readonly sequence_number: bigint | null;
  readonly reference: string | null;
  readonly contact_id: Buffer;
  readonly customer_name: string;
  readonly customer_email: string | null;
  readonly issue_date: string;
  readonly due_date: string | null;
  readonly state: InvoiceRegisterState;
  readonly gross: bigint;
  readonly allocated: bigint;
  readonly last_reminded_at: Date | null;
  /** The computed keys the cursor is minted from. */
  readonly rank: bigint;
  readonly day: bigint;
  readonly state_order: bigint;
  readonly owed: bigint;
}

/** `contacts.display_name` is VARCHAR(255). */
const CUSTOMER_MAX_LENGTH = 255;

interface Keys {
  readonly rank: RawBuilder<string>;
  readonly day: RawBuilder<string>;
  readonly stateOrder: RawBuilder<string>;
  readonly owed: RawBuilder<string>;
  readonly dueDay: RawBuilder<string>;
}

function keysAsOf(asOf: string): Keys {
  const state = stateAsOf(asOf);
  // The issue date stands in so a null can never reach a row-value comparison.
  const dueDay = sql<string>`TO_DAYS(COALESCE(ar_documents.due_date, ar_documents.issue_date))`;
  const rank = sql<string>`(CASE ${state}
    WHEN 'void' THEN 4
    WHEN 'paid' THEN 3
    WHEN 'draft' THEN 1
    ELSE 0
  END)`;
  return {
    rank,
    dueDay,
    // Soonest due first among what is still to deal with; newest first among what is done.
    day: sql<string>`(CASE WHEN ${rank} >= 3 THEN -${dueDay} ELSE ${dueDay} END)`,
    stateOrder: sql<string>`FIELD(${state}, 'overdue', 'unpaid', 'part_paid', 'draft', 'paid', 'void')`,
    // A draft owes nothing yet, and the page shows its total in this column.
    owed: sql<string>`(CASE ${state}
      WHEN 'void' THEN 0
      WHEN 'draft' THEN ${GROSS}
      ELSE ${GROSS} - ${ALLOCATED}
    END)`,
  };
}

function orderingFor(sort: RegisterSort, keys: Keys): KeysetOrdering<RegisterRow> {
  const id = uuidKey<RegisterRow>('ar_documents.id', (row) => row.id);
  switch (sort) {
    case 'priority':
      return [
        integerKey('rank', keys.rank, (row) => row.rank),
        integerKey('day', keys.day, (row) => row.day),
        id,
      ];
    case 'customer':
      return [
        textKey('contacts.display_name', (row) => row.customer_name, CUSTOMER_MAX_LENGTH),
        id,
      ];
    case 'due':
      return [integerKey('due', keys.dueDay, (row) => (row.rank >= 3n ? -row.day : row.day)), id];
    case 'state':
      return [integerKey('state_order', keys.stateOrder, (row) => row.state_order), id];
    case 'owed':
      return [integerKey('owed', keys.owed, (row) => row.owed), id];
  }
}

export async function selectInvoiceRegisterPage(
  db: TenantDatabase,
  filters: RegisterFilters,
  page: RegisterPageRequest,
): Promise<KeysetPage<RegisterRow> & { readonly total: number }> {
  const keys = keysAsOf(filters.asOf);
  const ordering = orderingFor(page.sort, keys);

  const matching = () => {
    let query = db
      .selectFrom('ar_documents')
      .innerJoin('contacts', (join) =>
        join
          .onRef('contacts.id', '=', 'ar_documents.contact_id')
          .onRef('contacts.org_id', '=', 'ar_documents.org_id'),
      )
      .where('ar_documents.document_type', '=', 'invoice');
    for (const predicate of predicatesFor(filters)) query = query.where(predicate);
    return query;
  };

  const [rows, counted] = await Promise.all([
    applyKeyset(
      matching()
        .select([
          'ar_documents.id',
          'ar_documents.sequence_number',
          'ar_documents.reference',
          'ar_documents.contact_id',
          'contacts.display_name as customer_name',
          'contacts.email as customer_email',
          'ar_documents.issue_date',
          'ar_documents.due_date',
        ])
        // Split for `selectArDocuments`' reason: `sql` fragments in the array above
        // collapse the row type to an index signature.
        .select([
          stateAsOf(filters.asOf).as('state'),
          GROSS.as('gross'),
          ALLOCATED.as('allocated'),
          LAST_REMINDED.as('last_reminded_at'),
          keys.rank.as('rank'),
          keys.day.as('day'),
          keys.stateOrder.as('state_order'),
          keys.owed.as('owed'),
        ]),
      ordering,
      page.limit,
      page.cursor,
      page.direction,
    ).execute(),
    matching()
      .select(sql<string>`COUNT(*)`.as('total'))
      .executeTakeFirstOrThrow(),
  ]);

  const typed = rows.map((row): RegisterRow => ({
    ...row,
    gross: BigInt(row.gross),
    allocated: BigInt(row.allocated),
    rank: BigInt(row.rank),
    day: BigInt(row.day),
    state_order: BigInt(row.state_order),
    owed: BigInt(row.owed),
  }));

  return { ...toKeysetPage(typed, ordering, page.limit), total: Number(counted.total) };
}

function predicatesFor(filters: RegisterFilters): readonly Expression<SqlBool>[] {
  const predicates: Expression<SqlBool>[] = [];

  if ('contactId' in filters) {
    // A malformed id matches nothing, which is what an unknown one does (A7).
    predicates.push(
      filters.contactId === undefined
        ? sql<SqlBool>`FALSE`
        : sql<SqlBool>`ar_documents.contact_id = ${filters.contactId}`,
    );
  }
  if (filters.q !== undefined) {
    const pattern = `%${escapeLike(filters.q)}%`;
    const number = invoiceNumberOf(filters.q);
    predicates.push(sql<SqlBool>`(
      contacts.display_name LIKE ${pattern}
      OR ar_documents.reference LIKE ${pattern}
      OR CAST(ar_documents.sequence_number AS CHAR) = ${number}
    )`);
  }
  if (filters.state === 'open') {
    predicates.push(sql<SqlBool>`${stateAsOf(filters.asOf)} IN ('unpaid', 'part_paid', 'overdue')`);
  } else if (filters.state !== undefined) {
    predicates.push(sql<SqlBool>`${stateAsOf(filters.asOf)} = ${filters.state}`);
  }

  return predicates;
}
