import type { ReactElement } from 'react';
import { useMemo, useState } from 'react';

import { Button, ConfirmDialog, ErrorBanner, PageHeader, useToast } from '../components';
import { OAuthClientList } from './oauth-clients/list';
import { RegisterOAuthClientDialog } from './oauth-clients/register-dialog';
import {
  useDeactivateOAuthClient,
  useIntentKey,
  useOAuthClientList,
} from './oauth-clients/queries';
import type { OAuthClient } from './oauth-clients/queries';

/**
 * OAuth clients (OB-105; OB-053, OB-098 — ROADMAP D-53, D-54, D-61).
 *
 * The developer-facing half of the authorization-server pair `connected-apps.tsx`
 * completes: this screen registers *who may ask* for access — third-party clients, admin-
 * registered and never self-service — and `connected-apps.tsx` shows what a signed-in user
 * has themselves *granted* to one. Deactivating a client here revokes nothing already
 * consented to; it only refuses that client a new token from here on.
 */
export function OAuthClientsScreen(): ReactElement {
  const [registerOpen, setRegisterOpen] = useState(false);
  const [deactivating, setDeactivating] = useState<OAuthClient | null>(null);
  const toast = useToast();

  const list = useOAuthClientList();
  const deactivate = useDeactivateOAuthClient();
  const intentKey = useIntentKey();

  const clients = useMemo(() => list.data?.pages.flatMap((page) => page.items) ?? [], [list.data]);

  async function confirmDeactivate(): Promise<void> {
    if (deactivating === null) return;
    await deactivate.mutateAsync({
      oauthClientId: deactivating.id,
      idempotencyKey: intentKey(`deactivate:${deactivating.id}`),
    });
    toast.success(`Deactivated ${deactivating.name}`);
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="OAuth clients"
        subtitle="For developers connecting their own app. Register it here so people can approve its access to their books."
        actions={
          <Button
            variant="primary"
            onClick={() => {
              setRegisterOpen(true);
            }}
          >
            Register a client
          </Button>
        }
      />

      {list.error != null && (
        <ErrorBanner
          error={list.error}
          onRetry={() => {
            void list.refetch();
          }}
        />
      )}

      <OAuthClientList
        clients={clients}
        loading={list.isPending}
        onDeactivate={setDeactivating}
        onRegister={() => {
          setRegisterOpen(true);
        }}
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

      <ConfirmDialog
        open={deactivating !== null}
        onOpenChange={(open) => {
          if (!open) setDeactivating(null);
        }}
        title="Deactivate this client?"
        consequence={`Deactivate "${deactivating?.name ?? ''}"? It can no longer ask for new access. Access people already granted keeps working until they revoke it.`}
        confirmLabel="Deactivate client"
        tone="danger"
        onConfirm={confirmDeactivate}
      />

      <RegisterOAuthClientDialog open={registerOpen} onOpenChange={setRegisterOpen} />
    </div>
  );
}
