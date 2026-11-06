import type { ReactElement } from 'react';
import { useMemo, useState } from 'react';

import { Button, ConfirmDialog, ErrorBanner, PageHeader, useToast } from '../components';
import { ConnectedAppList } from './connected-apps/list';
import { useConnectedAppList, useIntentKey, useRevokeConnectedApp } from './connected-apps/queries';
import type { ConnectedApp } from './connected-apps/queries';

/**
 * Connected apps (OB-105; OB-098 — ROADMAP D-54, D-61).
 *
 * The user's own view of what they have personally granted, never every client the org
 * has registered (`oauth-clients.tsx` is that, developer-facing, screen). This screen
 * touches only the caller's own consent and tokens — `connected-apps/queries.ts`'s note on
 * `ConnectedApp` — so it shows the same collection regardless of which permissions the
 * caller otherwise holds.
 */
export function ConnectedAppsScreen(): ReactElement {
  const [revoking, setRevoking] = useState<ConnectedApp | null>(null);
  const toast = useToast();

  const list = useConnectedAppList();
  const revoke = useRevokeConnectedApp();
  const intentKey = useIntentKey();

  const apps = useMemo(() => list.data?.pages.flatMap((page) => page.items) ?? [], [list.data]);

  async function confirmRevoke(): Promise<void> {
    if (revoking === null) return;
    await revoke.mutateAsync({
      clientId: revoking.clientId,
      idempotencyKey: intentKey(`revoke:${revoking.clientId}`),
    });
    toast.success(`Revoked access for ${revoking.name}`);
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Connected apps"
        subtitle="Apps you have let into your books, and what each one can do. Revoke an app to cut it off."
      />

      {list.error != null && (
        <ErrorBanner
          error={list.error}
          onRetry={() => {
            void list.refetch();
          }}
        />
      )}

      <ConnectedAppList apps={apps} loading={list.isPending} onRevoke={setRevoking} />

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

      <ConfirmDialog
        open={revoking !== null}
        onOpenChange={(open) => {
          if (!open) setRevoking(null);
        }}
        title="Revoke this app?"
        consequence={`Revoke access for "${revoking?.name ?? ''}"? It stops working with your books immediately, and you will need to approve it again to reconnect.`}
        confirmLabel="Revoke access"
        tone="danger"
        onConfirm={confirmRevoke}
      />
    </div>
  );
}
