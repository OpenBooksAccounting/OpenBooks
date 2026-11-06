import type { ReactElement } from 'react';
import { useMemo, useState } from 'react';

import { permissionSet, useIdentity } from '../../auth/identity';
import { Button, ConfirmDialog, ErrorBanner, PageHeader, useToast } from '../../components';
import { ConnectBankFeedDialog } from './connect-dialog';
import { BankFeedList } from './list';
import type { BankFeedConnection } from './queries';
import {
  useBankAccountOptions,
  useBankFeedList,
  useDeactivateBankFeed,
  useIntentKey,
  useSyncBankFeed,
} from './queries';

/**
 * Live bank feeds (OB-227; ROADMAP D-126…D-131).
 *
 * `processing.tsx`'s shape, mirrored for the banking equivalent: a list of connections, a
 * connect dialog, and per-row lifecycle actions, gated by the permissions
 * `connections.service.ts` enforces — `banking.read` to view, `banking.connect` to connect
 * or disconnect, `banking.import` to trigger a manual sync. The gating here is advisory
 * (D-25): it only hides actions that would always refuse; the service is the gate, and this
 * screen stays reachable by URL and surfaces whatever the service says.
 *
 * ## No secret is ever read back
 *
 * `BankFeedConnection` — everything a read returns — carries no `restrictedKey` (D-83). The
 * connect dialog's key input is write-only: sent once, cleared on submit, never re-displayed.
 * There is no "reveal" control because there is nothing behind one to reveal.
 *
 * ## Disconnect is one-way, so it is confirmed
 *
 * Unlike a processor connection's reversible deactivate/reactivate, a feed has no reactivate
 * route — reconnecting is a fresh connect (`queries.ts`), and disconnecting reverts the bank
 * account to `file` import. So it is a confirmed action rather than a plain toggle.
 */
export function BankFeedsScreen(): ReactElement {
  const identity = useIdentity();
  const permissions = permissionSet(identity.data ?? null);
  const canRead = permissions.has('banking.read');
  const canConnect = permissions.has('banking.connect');
  const canSync = permissions.has('banking.import');

  const [connecting, setConnecting] = useState(false);
  const [confirming, setConfirming] = useState<BankFeedConnection | null>(null);
  const [syncPendingId, setSyncPendingId] = useState<string | null>(null);

  const toast = useToast();
  const bankAccounts = useBankAccountOptions();
  const list = useBankFeedList(null);
  const sync = useSyncBankFeed();
  const deactivate = useDeactivateBankFeed();
  const intentKey = useIntentKey();

  const connections = useMemo(
    () => list.data?.pages.flatMap((page) => page.items) ?? [],
    [list.data],
  );
  const bankAccountsById = useMemo(
    () => new Map((bankAccounts.data ?? []).map((account) => [account.id, account])),
    [bankAccounts.data],
  );

  function onSync(connection: BankFeedConnection): void {
    setSyncPendingId(connection.id);
    sync.reset();
    sync.mutate(
      { bankFeedId: connection.id, idempotencyKey: intentKey(`sync:${connection.id}`) },
      {
        onSettled: () => setSyncPendingId(null),
        onSuccess: (result) => {
          toast.success(
            result.linesImported === 0
              ? 'Synced. No new transactions.'
              : `Synced ${String(result.linesImported)} new ${result.linesImported === 1 ? 'transaction' : 'transactions'}`,
          );
        },
      },
    );
  }

  // Resolves once the feed is disconnected; a rejection stays in the confirm dialog (DS-F4).
  async function onConfirmDisconnect(): Promise<void> {
    if (confirming === null) return;
    const connection = confirming;
    deactivate.reset();
    await deactivate.mutateAsync({
      bankFeedId: connection.id,
      idempotencyKey: intentKey(`disconnect:${connection.id}`),
    });
    toast.success(`Disconnected ${accountName(connection)}`);
  }

  function accountName(connection: BankFeedConnection): string {
    return bankAccountsById.get(connection.bankAccountId)?.name ?? 'the bank feed';
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Bank feeds"
        subtitle="Automatically pull transactions from your bank. Needs a Stripe account."
        actions={
          canConnect ? (
            <Button
              variant="primary"
              disabled={bankAccounts.data === undefined}
              onClick={() => {
                setConnecting(true);
              }}
            >
              Connect a bank feed
            </Button>
          ) : undefined
        }
      />

      {!canRead ? (
        <div className="flex flex-col items-start gap-2 rounded-lg border border-border bg-surface p-6">
          <p className="text-base font-medium text-text">
            You don&rsquo;t have access to bank feeds.
          </p>
          <p className="max-w-prose text-base text-text-muted">Ask an admin to give you access.</p>
        </div>
      ) : (
        <>
          {bankAccounts.error != null && (
            <ErrorBanner
              error={bankAccounts.error}
              onRetry={() => {
                void bankAccounts.refetch();
              }}
            />
          )}

          {list.isError && (
            <ErrorBanner
              error={list.error}
              onRetry={() => {
                void list.refetch();
              }}
            />
          )}

          {sync.isError && <ErrorBanner error={sync.error} />}

          <BankFeedList
            connections={connections}
            bankAccountsById={bankAccountsById}
            loading={list.isPending}
            canSync={canSync}
            canDisconnect={canConnect}
            syncPendingId={syncPendingId}
            onSync={onSync}
            onDisconnect={setConfirming}
            {...(canConnect
              ? {
                  onConnect: () => {
                    setConnecting(true);
                  },
                }
              : {})}
          />

          {list.hasNextPage && (
            <div>
              <Button
                loading={list.isFetchingNextPage}
                onClick={() => {
                  void list.fetchNextPage();
                }}
              >
                Load more
              </Button>
            </div>
          )}
        </>
      )}

      <ConnectBankFeedDialog
        open={connecting}
        bankAccounts={bankAccounts.data ?? []}
        onOpenChange={setConnecting}
      />

      <ConfirmDialog
        open={confirming !== null}
        onOpenChange={(open) => {
          if (!open) setConfirming(null);
        }}
        tone="danger"
        title="Disconnect this bank feed?"
        consequence={`Disconnect ${confirming === null ? 'this feed' : accountName(confirming)}? Daily sync stops and the account goes back to file uploads. Imported transactions stay. To resume, connect it again.`}
        confirmLabel="Disconnect feed"
        onConfirm={onConfirmDisconnect}
      />
    </div>
  );
}
