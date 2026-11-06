import { useQueryClient } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

import {
  ActionMenu,
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
  FilterPanel,
  Pill,
  ResponsiveTable,
  Select,
  useToast,
} from '../../components';
import type { SelectOption } from '../../components';
import { enumLabel } from '../../lib/vocab';
import { BANKING_ACCOUNTS_KEY } from '../banking/bank-account-selection';
import { SectionHeader } from '../banking/section-header';
import { CreateBankAccountDialog } from './create-dialog';
import { FEED_SOURCE_LABEL } from './feed-source';
import type { BankAccount } from './queries';
import { useBankAccountList, useIntentKey, useSetBankAccountActive } from './queries';
import { DeactivateRefusal, isOpenSessionRefusal } from './refusal';

/**
 * Bank-account setup (OB-095, closing the gap OB-084 left; ROADMAP D-46).
 *
 * The banking screens could *pick* a bank account from a list but nothing in the UI
 * *created* one; this screen is where an org registers a bank account, sees the ones it has
 * - active and inactive alike - and deactivates or reactivates each. A bank account is a
 * ledger account plus import metadata (D-46), so registering one chooses a ledger account
 * rather than inventing it (D-23), and there is no balance on this screen: the balance is
 * the ledger account's, read through the reports a client already has.
 *
 * ## The one rule that is not plain CRUD
 *
 * Deactivation is refused while a reconciliation session on the account is still open
 * (`bank_account_has_open_session`): a deactivated account settles no clearing, so a live
 * session would be stranded. The screen does not re-enforce that - the server does - it only
 * renders the refusal as a sequence to follow (`refusal.tsx`), the way the reconciliation
 * screen renders the balance-mismatch refusal it cannot pre-empt either.
 *
 * Deactivating asks first (DS-F3, B-22); reactivating is harmless and stays one click. Both
 * toast with an Undo, since each is the other's exact inverse (DS-F1).
 */
export function BankAccountsScreen(): ReactElement {
  const [activeFilter, setActiveFilter] = useState<boolean | null>(null);
  const [creating, setCreating] = useState(false);
  const [deactivating, setDeactivating] = useState<BankAccount | null>(null);
  const [refusal, setRefusal] = useState<unknown>(null);
  const [registered, setRegistered] = useState<BankAccount | null>(null);

  const toast = useToast();
  const queryClient = useQueryClient();
  const rowIntentKey = useIntentKey();

  const list = useBankAccountList(activeFilter);
  const setActive = useSetBankAccountActive();

  const accounts = useMemo(() => list.data?.pages.flatMap((page) => page.items) ?? [], [list.data]);

  async function changeActive(account: BankAccount, isActive: boolean): Promise<void> {
    setRefusal(null);
    setActive.reset();
    await setActive.mutateAsync({
      bankAccountId: account.id,
      isActive,
      idempotencyKey: rowIntentKey(`${isActive ? 'reactivate' : 'deactivate'}:${account.id}`),
    });
    // The Match/Import/Reconcile pickers read a separate active-only list.
    await queryClient.invalidateQueries({ queryKey: BANKING_ACCOUNTS_KEY });
    toast.success(`${isActive ? 'Reactivated' : 'Deactivated'} ${account.name}`, {
      undo: {
        run: async () => {
          await setActive.mutateAsync({
            bankAccountId: account.id,
            isActive: !isActive,
            idempotencyKey: rowIntentKey(`undo:${String(isActive)}:${account.id}`),
          });
          await queryClient.invalidateQueries({ queryKey: BANKING_ACCOUNTS_KEY });
        },
      },
    });
  }

  function reactivate(account: BankAccount): void {
    changeActive(account, true).catch((error: unknown) => {
      setRefusal(error);
    });
  }

  return (
    <div className="flex flex-col gap-5">
      <SectionHeader
        title="Bank accounts"
        description="Add the bank accounts and credit cards you want to import and reconcile."
        actions={
          <Button
            variant="primary"
            onClick={() => {
              setCreating(true);
            }}
          >
            Register bank account
          </Button>
        }
      />

      {registered !== null && (
        <p
          role="status"
          className="rounded-lg border border-success-border bg-success-soft p-3 text-base text-text"
        >
          {registered.name} is ready.{' '}
          <Link
            to={`/banking/import?account=${registered.id}`}
            className="font-medium text-accent-text hover:underline"
          >
            Import a statement
          </Link>{' '}
          to start matching its transactions.
        </p>
      )}

      <FilterPanel activeCount={activeFilter === null ? 0 : 1}>
        <Select
          aria-label="Filter by status"
          className="w-52"
          value={statusFilterValue(activeFilter)}
          options={STATUS_FILTER_OPTIONS}
          onValueChange={(value) => {
            setActiveFilter(value === ALL ? null : value === 'active');
          }}
        />
      </FilterPanel>

      {list.isError && (
        <ErrorBanner
          error={list.error}
          onRetry={() => {
            void list.refetch();
          }}
        />
      )}

      {/* A row-level activation refusal surfaces here - the open-session one is worth its
          own reading (`refusal.tsx`); anything else falls back to the shared surface. */}
      {refusal !== null && <DeactivateRefusal error={refusal} />}

      {list.isPending && <p className="text-text-muted">Loading bank accounts…</p>}

      {!list.isPending && !list.isError && accounts.length === 0 && (
        <EmptyState
          title="No bank accounts yet"
          body="Add your first bank account to start importing statements."
          action={
            // The header already carries the page's one primary (DS-A1).
            <Button
              onClick={() => {
                setCreating(true);
              }}
            >
              Register bank account
            </Button>
          }
          {...(activeFilter === null
            ? {}
            : {
                filtered: {
                  onClear: () => {
                    setActiveFilter(null);
                  },
                },
              })}
        />
      )}

      {accounts.length > 0 && (
        <>
          <BankAccountTable
            accounts={accounts}
            busyId={setActive.isPending ? setActive.variables.bankAccountId : null}
            onReactivate={reactivate}
            onDeactivate={(account) => {
              setDeactivating(account);
            }}
          />

          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm text-text-muted">
              {accounts.length} bank account{accounts.length === 1 ? '' : 's'}
              {list.hasNextPage ? ' loaded.' : '.'}
            </p>
            {list.hasNextPage && (
              <Button
                loading={list.isFetchingNextPage}
                onClick={() => {
                  void list.fetchNextPage();
                }}
              >
                Load more
              </Button>
            )}
          </div>
        </>
      )}

      <CreateBankAccountDialog
        open={creating}
        onOpenChange={setCreating}
        onCreated={(account) => {
          setRegistered(account);
          void queryClient.invalidateQueries({ queryKey: BANKING_ACCOUNTS_KEY });
          toast.success(`Registered ${account.name}`);
        }}
      />

      <ConfirmDialog
        open={deactivating !== null}
        onOpenChange={(open) => {
          if (!open) setDeactivating(null);
        }}
        tone="danger"
        title={`Deactivate ${deactivating?.name ?? 'this account'}?`}
        consequence={`${deactivating?.name ?? 'This account'} will disappear from the import, match and reconcile pickers. Its history stays, and you can reactivate it later.`}
        confirmLabel="Deactivate"
        onConfirm={async () => {
          if (deactivating === null) return;
          try {
            await changeActive(deactivating, false);
          } catch (error) {
            // The open-reconciliation refusal is a sequence to follow, so it reads better
            // on the page than as a dialog error; everything else stays in the dialog.
            if (!isOpenSessionRefusal(error)) throw error;
            setRefusal(error);
          }
        }}
      />
    </div>
  );
}

const CELL = 'px-3 py-2 align-top';
const HEADER_CELL = 'px-3 py-2 text-left text-xs font-medium text-text-muted';

function BankAccountTable({
  accounts,
  busyId,
  onReactivate,
  onDeactivate,
}: {
  readonly accounts: readonly BankAccount[];
  readonly busyId: string | null;
  readonly onReactivate: (account: BankAccount) => void;
  readonly onDeactivate: (account: BankAccount) => void;
}): ReactElement {
  return (
    <ResponsiveTable className="rounded-lg border border-border bg-surface">
      <table className="w-full border-collapse text-base">
        <caption className="sr-only">Bank accounts, active and inactive.</caption>
        <thead className="border-b border-border">
          <tr>
            <th scope="col" className={HEADER_CELL}>
              Name
            </th>
            <th scope="col" className={HEADER_CELL}>
              Source
            </th>
            <th scope="col" className={HEADER_CELL}>
              Institution
            </th>
            <th scope="col" className={HEADER_CELL}>
              Account number at bank
            </th>
            <th scope="col" className={HEADER_CELL}>
              Status
            </th>
            <th scope="col" className={`${HEADER_CELL} text-right`}>
              Actions
            </th>
          </tr>
        </thead>
        <tbody>
          {accounts.map((account) => (
            <tr key={account.id} className="border-b border-border last:border-b-0">
              <td className={CELL}>
                <span className={account.isActive ? 'text-text' : 'text-text-muted'}>
                  {account.name}
                </span>
              </td>
              <td className={`${CELL} whitespace-nowrap`}>
                {/* A live-fed account is visibly distinct from a file account (OB-227); the
                    feed is managed on the Bank feeds screen, not here. */}
                <span
                  className={
                    account.feedSource === 'file' ? 'text-text-muted' : 'font-medium text-text'
                  }
                >
                  {enumLabel(FEED_SOURCE_LABEL, account.feedSource)}
                </span>
              </td>
              <td className={`${CELL} text-text-muted`}>{account.institutionName ?? '—'}</td>
              <td className={`${CELL} tabular-nums text-text-muted`}>
                {account.externalAccountId ?? '—'}
              </td>
              <td className={`${CELL} whitespace-nowrap`}>
                <Pill tone={account.isActive ? 'positive' : 'muted'}>
                  {account.isActive ? 'Active' : 'Inactive'}
                </Pill>
              </td>
              <td className={`${CELL} whitespace-nowrap text-right`}>
                {account.isActive ? (
                  <ActionMenu
                    size="sm"
                    aria-label={`Actions for ${account.name}`}
                    items={[
                      {
                        label: 'Deactivate',
                        tone: 'danger',
                        onSelect: () => {
                          onDeactivate(account);
                        },
                      },
                    ]}
                  />
                ) : (
                  <Button
                    size="sm"
                    loading={busyId === account.id}
                    onClick={() => {
                      onReactivate(account);
                    }}
                  >
                    Reactivate
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </ResponsiveTable>
  );
}

/** Radix models "nothing selected" as an absent value; a filter's "no filter" is a choice. */
const ALL = 'all';

const STATUS_FILTER_OPTIONS: readonly SelectOption[] = [
  { value: ALL, label: 'Active and inactive' },
  { value: 'active', label: 'Active only' },
  { value: 'inactive', label: 'Inactive only' },
];

function statusFilterValue(isActive: boolean | null): string {
  if (isActive === null) return ALL;
  return isActive ? 'active' : 'inactive';
}
