import type { ReactElement } from 'react';

import { ActionMenu, Button, EmptyState, Pill, ResponsiveTable } from '../../components';
import { cx } from '../../lib/cx';
import { formatTimestamp } from '../../lib/dates';
import { enumLabel } from '../../lib/vocab';
import { FEED_SOURCE_LABEL } from '../bank-accounts/feed-source';
import { TABLE_CLASSES, TD_CLASSES, TH_CLASSES } from '../settings/section';
import type { BankAccount, BankFeedConnection } from './queries';

/**
 * The server's `lastSyncError` is provider text meant for logs, so it is never printed (B-23).
 * Access problems get the one fix the person can act on; anything else is a plain retry.
 */
function syncErrorMessage(raw: string): string {
  return /expired|revoked|invalid|unauthori[sz]ed|permission|forbidden|\b40[13]\b/i.test(raw)
    ? 'Access to your bank has expired. Disconnect this feed and connect it again.'
    : 'The last sync failed. Try again.';
}

/**
 * Every live-feed connection the org holds, active and inactive alike (the list serves both,
 * because a disconnected feed is exactly what a reader comes here to confirm was
 * disconnected). Never a secret in sight: `BankFeedConnection` has no `restrictedKey` field
 * to render even by accident (D-83).
 *
 * `bankAccountId` is read against `bankAccountsById` rather than shown as a bare uuid —
 * `processing/list.tsx`'s same reasoning for the accounts it names.
 */
export interface BankFeedListProps {
  readonly connections: readonly BankFeedConnection[];
  readonly bankAccountsById: ReadonlyMap<string, BankAccount>;
  readonly loading: boolean;
  readonly canSync: boolean;
  readonly canDisconnect: boolean;
  readonly syncPendingId: string | null;
  readonly onSync: (connection: BankFeedConnection) => void;
  readonly onDisconnect: (connection: BankFeedConnection) => void;
  /** Offered by the empty state when the person may connect a feed. */
  readonly onConnect?: () => void;
}

function bankAccountLabel(
  bankAccountsById: ReadonlyMap<string, BankAccount>,
  bankAccountId: string,
): string {
  const account = bankAccountsById.get(bankAccountId);
  return account === undefined ? 'Unknown bank account' : account.name;
}

export function BankFeedList({
  connections,
  bankAccountsById,
  loading,
  canSync,
  canDisconnect,
  syncPendingId,
  onSync,
  onDisconnect,
  onConnect,
}: BankFeedListProps): ReactElement {
  const showActions = canSync || canDisconnect;

  if (connections.length === 0) {
    return loading ? (
      <p className="text-text-muted">Loading…</p>
    ) : (
      <EmptyState
        title="No bank feeds yet"
        body="A bank feed pulls your bank's transactions in automatically, every day."
        action={
          onConnect === undefined ? undefined : (
            // The header already carries the page's one primary (DS-A1).
            <Button onClick={onConnect}>Connect a bank feed</Button>
          )
        }
      />
    );
  }

  return (
    <ResponsiveTable className="rounded-lg border border-border bg-surface">
      <table className={TABLE_CLASSES}>
        <caption className="sr-only">Live bank-feed connections</caption>
        <thead>
          <tr>
            <th scope="col" className={TH_CLASSES}>
              Bank account
            </th>
            <th scope="col" className={TH_CLASSES}>
              Feed source
            </th>
            <th scope="col" className={TH_CLASSES}>
              Institution
            </th>
            <th scope="col" className={TH_CLASSES}>
              Last synced
            </th>
            <th scope="col" className={TH_CLASSES}>
              Status
            </th>
            {showActions && (
              <th scope="col" className={cx(TH_CLASSES, 'text-right')}>
                <span className="sr-only">Actions</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {connections.map((connection) => {
            const label = enumLabel(FEED_SOURCE_LABEL, connection.feedSource);
            return (
              <tr key={connection.id}>
                <td className={TD_CLASSES}>
                  {bankAccountLabel(bankAccountsById, connection.bankAccountId)}
                  <span className="block text-sm tabular-nums text-text-subtle">
                    {connection.externalAccountId}
                  </span>
                </td>
                <td className={TD_CLASSES}>{label}</td>
                <td className={cx(TD_CLASSES, 'text-text-muted')}>
                  {connection.institution ?? '—'}
                </td>
                <td className={cx(TD_CLASSES, 'text-text-muted')}>
                  {connection.lastSyncedAt === null
                    ? 'Never'
                    : formatTimestamp(connection.lastSyncedAt)}
                </td>
                <td className={TD_CLASSES}>
                  <Pill tone={connection.isActive ? 'positive' : 'muted'}>
                    {connection.isActive ? 'Active' : 'Disconnected'}
                  </Pill>
                  {connection.lastSyncError !== null && (
                    <span className="mt-1 block text-sm text-warning-text">
                      {syncErrorMessage(connection.lastSyncError)}
                    </span>
                  )}
                </td>
                {showActions && (
                  <td className={cx(TD_CLASSES, 'whitespace-nowrap text-right')}>
                    <div className="flex justify-end gap-2">
                      {canSync && connection.isActive && (
                        <Button
                          size="sm"
                          loading={syncPendingId === connection.id}
                          aria-label={`Sync ${label} now`}
                          onClick={() => {
                            onSync(connection);
                          }}
                        >
                          Sync now
                        </Button>
                      )}
                      {canDisconnect && connection.isActive && (
                        <ActionMenu
                          size="sm"
                          aria-label={`More actions for ${label}`}
                          items={[
                            {
                              label: 'Disconnect',
                              tone: 'danger',
                              onSelect: () => {
                                onDisconnect(connection);
                              },
                            },
                          ]}
                        />
                      )}
                    </div>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </ResponsiveTable>
  );
}
