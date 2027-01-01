import { sql } from 'kysely';

import type { KeysetOrdering, KeysetPage, TenantDatabase } from '../../db';
import { applyKeyset, instantKey, systemDb, toKeysetPage, uuidKey } from '../../db';
import { escapeLike } from '../bills/register.repository';

/**
 * Data access for `customer_statements` (OB-220; migration `0022_account_statements`).
 *
 * Append-only, the same shape as `statement_packages`
 * (`modules/statements/statement-package.repository.ts`) and `invoice_deliveries`
 * (`modules/delivery/delivery.repository.ts`): a re-render is a new row, and the
 * artifact it names — and, when the statement was sent, the token it names — was
 * frozen at render time. There is no update path here — only an insert and reads.
 *
 * `selectStatementCredentialByKeyPrefix` (the read a bare capability token needs,
 * with no org known yet) lives in `src/db/statement-credential-lookup.ts` instead
 * of here, for `delivery.repository.ts`'s exact reason: everything in *this* file
 * goes through `tenantDb`, which injects `org_id`.
 */

export interface CustomerStatementRow {
  readonly id: Buffer;
  readonly contactId: Buffer;
  readonly asOf: string;
  readonly status: 'generated' | 'sent' | 'failed';
  readonly recipientEmail: string | null;
  readonly artifactStorageKey: string;
  readonly keyPrefix: string | null;
  readonly tokenHash: Buffer | null;
  readonly providerMessageId: string | null;
  readonly generatedByUserId: Buffer;
  readonly createdAt: Date;
}

export interface NewCustomerStatementRow {
  readonly id: Buffer;
  readonly contactId: Buffer;
  readonly asOf: string;
  readonly status: 'generated' | 'sent' | 'failed';
  readonly recipientEmail: string | null;
  readonly artifactStorageKey: string;
  readonly keyPrefix: string | null;
  readonly tokenHash: Buffer | null;
  readonly providerMessageId: string | null;
  readonly generatedByUserId: Buffer;
}

/**
 * Writes the row and reads `created_at` back — MySQL has no `RETURNING`, and the
 * wire contract needs the server-set default's exact value, not the app's guess at
 * what it resolved to (`statement-package.repository.ts#insertStatementPackage`'s
 * own reason).
 */
export async function insertCustomerStatement(
  db: TenantDatabase,
  row: NewCustomerStatementRow,
): Promise<CustomerStatementRow> {
  await db
    .insertInto('customer_statements')
    .values({
      // `org_id` is injected by `tenantDb`.
      id: row.id,
      contact_id: row.contactId,
      as_of: row.asOf,
      status: row.status,
      recipient_email: row.recipientEmail,
      artifact_storage_key: row.artifactStorageKey,
      key_prefix: row.keyPrefix,
      token_hash: row.tokenHash,
      provider_message_id: row.providerMessageId,
      generated_by_user_id: row.generatedByUserId,
    })
    .execute();

  const persisted = await db
    .selectFrom('customer_statements')
    .select('created_at')
    .where('id', '=', row.id)
    .executeTakeFirstOrThrow();

  return { ...row, createdAt: persisted.created_at };
}

export interface CustomerStatementFilters {
  readonly q?: string;
  readonly contactId?: Buffer;
}

export interface ListedCustomerStatementRow extends CustomerStatementRow {
  readonly contactName: string;
}

/**
 * One page of the org's rendered statements, newest first, with each contact's name.
 * Paged because the caller recomputes a balance per row. `id` breaks the tie between
 * two statements rendered in the same millisecond.
 */
export async function listCustomerStatements(
  db: TenantDatabase,
  filters: CustomerStatementFilters,
  page: { readonly limit: number; readonly cursor: string | undefined },
): Promise<KeysetPage<ListedCustomerStatementRow> & { readonly total: number }> {
  const ordering: KeysetOrdering<ListedCustomerStatementRow> = [
    instantKey('customer_statements.created_at', (row) => row.createdAt),
    uuidKey('customer_statements.id', (row) => row.id),
  ];

  const matching = () => {
    let query = db
      .selectFrom('customer_statements')
      .innerJoin('contacts', (join) =>
        join
          .onRef('contacts.id', '=', 'customer_statements.contact_id')
          .onRef('contacts.org_id', '=', 'customer_statements.org_id'),
      );
    if (filters.contactId !== undefined) {
      query = query.where('customer_statements.contact_id', '=', filters.contactId);
    }
    if (filters.q !== undefined) {
      query = query.where('contacts.display_name', 'like', `%${escapeLike(filters.q)}%`);
    }
    return query;
  };

  const [rows, counted] = await Promise.all([
    applyKeyset(
      matching().selectAll('customer_statements').select('contacts.display_name as contact_name'),
      ordering,
      page.limit,
      page.cursor,
      'desc',
    ).execute(),
    matching()
      .select(sql<string>`COUNT(*)`.as('total'))
      .executeTakeFirstOrThrow(),
  ]);

  const typed = rows.map((row): ListedCustomerStatementRow => ({
    id: row.id,
    contactId: row.contact_id,
    contactName: row.contact_name,
    asOf: row.as_of,
    status: row.status as 'generated' | 'sent' | 'failed',
    recipientEmail: row.recipient_email,
    artifactStorageKey: row.artifact_storage_key,
    keyPrefix: row.key_prefix,
    tokenHash: row.token_hash,
    providerMessageId: row.provider_message_id,
    generatedByUserId: row.generated_by_user_id,
    createdAt: row.created_at,
  }));

  return { ...toKeysetPage(typed, ordering, page.limit), total: Number(counted.total) };
}

/**
 * Display names for a batch of authors, keyed by their `BINARY(16)` user id.
 *
 * Copied from `statement-package.repository.ts#selectUserDisplayNames` verbatim —
 * `users` is not a tenant table (a user exists across orgs), so this reaches it
 * through `systemDb` rather than `tenantDb`, batched for the same reason
 * `selectContactNames` above is.
 */
export async function selectUserDisplayNames(
  userIds: readonly Buffer[],
): Promise<ReadonlyMap<string, string>> {
  if (userIds.length === 0) return new Map();

  const rows = await systemDb()
    .selectFrom('users')
    .select(['id', 'display_name'])
    .where('id', 'in', [...userIds])
    .execute();

  return new Map(rows.map((row) => [row.id.toString('hex'), row.display_name]));
}
