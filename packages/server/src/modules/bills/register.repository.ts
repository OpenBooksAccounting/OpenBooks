import type { BillRegisterState } from '@openbooks/shared-types';
import { sql, type Expression, type RawBuilder, type SqlBool } from 'kysely';

import type { KeysetDirection, KeysetOrdering, KeysetPage, TenantDatabase } from '../../db';
import { applyKeyset, integerKey, textKey, toKeysetPage, uuidKey } from '../../db';

/**
 * Data access for the bill register — the Bills page's own list.
 *
 * Outstanding, committed and the state are all derived (D-34, D-38, D-68), so sorting
 * and filtering by them means deriving them in SQL: a page cannot be sorted by
 * something computed after the page was chosen. Each is a correlated subquery over an
 * index that leads with `(org_id, bill_id)` or its equivalent, for the reason
 * `aging.repository.ts` gives — joining lines to allocations multiplies both.
 *
 * The expressions restate `statusOf`/`settlementOf` from `ap-documents.service.ts`, and
 * `test/bills/register.test.ts` holds the two against each other.
 */

const GROSS = sql<string>`(
  SELECT COALESCE(SUM(line.line_amount_minor + line.tax_amount_minor), 0)
  FROM ap_document_lines AS line
  WHERE line.org_id = ap_documents.org_id AND line.document_id = ap_documents.id
)`;

const ALLOCATED = sql<string>`(
  SELECT COALESCE(SUM(applied.amount_minor), 0)
  FROM ap_allocations AS applied
  WHERE applied.org_id = ap_documents.org_id AND applied.bill_id = ap_documents.id
)`;

const COMMITTED = sql<string>`(
  SELECT COALESCE(SUM(intent.pay_amount_minor), 0)
  FROM pending_payment_intents AS intent
  INNER JOIN pending_payments AS pending
    ON pending.id = intent.pending_payment_id AND pending.org_id = intent.org_id
  WHERE intent.org_id = ap_documents.org_id AND intent.bill_id = ap_documents.id
    AND pending.status = 'open'
)`;

/** Due today is not overdue, the line `billsSummary` and aging's `current` both draw. */
function stateAsOf(asOf: string): RawBuilder<BillRegisterState> {
  return sql<BillRegisterState>`(CASE
    WHEN ap_documents.void_journal_id IS NOT NULL THEN 'void'
    WHEN ap_documents.journal_id IS NULL THEN 'draft'
    WHEN ${ALLOCATED} >= ${GROSS} THEN 'paid'
    WHEN ap_documents.due_date < ${asOf} THEN 'overdue'
    WHEN ${ALLOCATED} > 0 THEN 'part_paid'
    ELSE 'unpaid'
  END)`;
}

export type RegisterSort = 'priority' | 'payee' | 'due' | 'state' | 'owed';

export interface RegisterFilters {
  readonly asOf: string;
  readonly q?: string;
  /** `undefined` inside means "a malformed id", which matches nothing. */
  readonly contactId?: Buffer | undefined;
  readonly state?: BillRegisterState | 'open';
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
  readonly payee_name: string;
  readonly is_employee: number;
  readonly issue_date: string;
  readonly due_date: string | null;
  readonly state: BillRegisterState;
  readonly gross: bigint;
  readonly allocated: bigint;
  readonly committed: bigint;
  /** The computed keys the cursor is minted from. */
  readonly rank: bigint;
  readonly day: bigint;
  readonly state_order: bigint;
  readonly owed: bigint;
}

/** `contacts.display_name` is VARCHAR(255). */
const PAYEE_MAX_LENGTH = 255;

interface Keys {
  readonly rank: RawBuilder<string>;
  readonly day: RawBuilder<string>;
  readonly stateOrder: RawBuilder<string>;
  readonly owed: RawBuilder<string>;
  readonly dueDay: RawBuilder<string>;
}

function keysAsOf(asOf: string): Keys {
  const state = stateAsOf(asOf);
  // A bill with no due date cannot be stored approved (`chk_ap_documents_bill_due`);
  // the issue date stands in so a null can never reach a row-value comparison.
  const dueDay = sql<string>`TO_DAYS(COALESCE(ap_documents.due_date, ap_documents.issue_date))`;
  const rank = sql<string>`(CASE ${state}
    WHEN 'void' THEN 4
    WHEN 'paid' THEN 3
    WHEN 'draft' THEN 1
    ELSE (CASE WHEN ${COMMITTED} > 0 THEN 2 ELSE 0 END)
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
  const id = uuidKey<RegisterRow>('ap_documents.id', (row) => row.id);
  switch (sort) {
    case 'priority':
      return [
        integerKey('rank', keys.rank, (row) => row.rank),
        integerKey('day', keys.day, (row) => row.day),
        id,
      ];
    case 'payee':
      return [textKey('contacts.display_name', (row) => row.payee_name, PAYEE_MAX_LENGTH), id];
    case 'due':
      return [integerKey('due', keys.dueDay, (row) => (row.rank >= 3n ? -row.day : row.day)), id];
    case 'state':
      return [integerKey('state_order', keys.stateOrder, (row) => row.state_order), id];
    case 'owed':
      return [integerKey('owed', keys.owed, (row) => row.owed), id];
  }
}

export async function selectBillRegisterPage(
  db: TenantDatabase,
  filters: RegisterFilters,
  page: RegisterPageRequest,
): Promise<KeysetPage<RegisterRow> & { readonly total: number }> {
  const keys = keysAsOf(filters.asOf);
  const ordering = orderingFor(page.sort, keys);

  const matching = () => {
    let query = db
      .selectFrom('ap_documents')
      .innerJoin('contacts', (join) =>
        join
          .onRef('contacts.id', '=', 'ap_documents.contact_id')
          .onRef('contacts.org_id', '=', 'ap_documents.org_id'),
      )
      .where('ap_documents.document_type', '=', 'bill');
    for (const predicate of predicatesFor(filters)) query = query.where(predicate);
    return query;
  };

  const [rows, counted] = await Promise.all([
    applyKeyset(
      matching()
        .select([
          'ap_documents.id',
          'ap_documents.sequence_number',
          'ap_documents.reference',
          'ap_documents.contact_id',
          'contacts.display_name as payee_name',
          'contacts.is_employee',
          'ap_documents.issue_date',
          'ap_documents.due_date',
        ])
        // Split for `selectArDocuments`' reason: `sql` fragments in the array above
        // collapse the row type to an index signature.
        .select([
          stateAsOf(filters.asOf).as('state'),
          GROSS.as('gross'),
          ALLOCATED.as('allocated'),
          COMMITTED.as('committed'),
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
    committed: BigInt(row.committed),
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
        : sql<SqlBool>`ap_documents.contact_id = ${filters.contactId}`,
    );
  }
  if (filters.q !== undefined) {
    const pattern = `%${escapeLike(filters.q)}%`;
    predicates.push(sql<SqlBool>`(
      contacts.display_name LIKE ${pattern}
      OR ap_documents.reference LIKE ${pattern}
      OR CAST(ap_documents.sequence_number AS CHAR) = ${filters.q}
    )`);
  }
  if (filters.state === 'open') {
    predicates.push(sql<SqlBool>`${stateAsOf(filters.asOf)} IN ('unpaid', 'part_paid', 'overdue')`);
  } else if (filters.state !== undefined) {
    predicates.push(sql<SqlBool>`${stateAsOf(filters.asOf)} = ${filters.state}`);
  }

  return predicates;
}

/** Escapes LIKE wildcards so a user's `50%` searches for the text, not a pattern. */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/gu, (match) => `\\${match}`);
}
