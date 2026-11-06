import type { ReactElement } from 'react';
import { useMemo, useState } from 'react';

import { Button, ConfirmDialog, ErrorBanner, PageHeader, useToast } from '../components';
import { CreateApiKeyDialog } from './api-keys/create-dialog';
import { ApiKeyList } from './api-keys/list';
import {
  useApiKeyList,
  useAssignableRoles,
  useIntentKey,
  useRevokeApiKey,
} from './api-keys/queries';
import type { ApiKey } from './api-keys/queries';

/**
 * API keys (OB-105; OB-055, OB-061 — ROADMAP D-55, D-61).
 *
 * First-party, role-bound credentials — "no person behind it" (`CreateApiKeyRequest`'s own
 * words). A key authenticates as `roleId`, never as the issuer, so narrowing the role
 * narrows every key issued against it, the same guarantee D-54 gives an OAuth token.
 *
 * The full opaque value exists on the wire exactly once, in the create response
 * (`ApiKeyWithSecret`) — see `api-keys/create-dialog.tsx`. Every later read, including
 * this list, carries only `keyPrefix`: enough for an operator to tell keys apart, never
 * enough to reconstruct the secret.
 */
export function ApiKeysScreen(): ReactElement {
  const [createOpen, setCreateOpen] = useState(false);
  const [revoking, setRevoking] = useState<ApiKey | null>(null);
  const toast = useToast();

  const roles = useAssignableRoles();
  const list = useApiKeyList();
  const revoke = useRevokeApiKey();
  const intentKey = useIntentKey();

  const keys = useMemo(() => list.data?.pages.flatMap((page) => page.items) ?? [], [list.data]);
  const rolesById = useMemo(
    () => new Map(roles.roles.map((role) => [role.id, role])),
    [roles.roles],
  );

  async function confirmRevoke(): Promise<void> {
    if (revoking === null) return;
    await revoke.mutateAsync({
      apiKeyId: revoking.id,
      idempotencyKey: intentKey(`revoke:${revoking.id}`),
    });
    toast.success(`Revoked ${revoking.name}`);
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="API keys"
        subtitle="Lets a script or integration use your data without a password. Each key acts with the role you pick."
        actions={
          <Button
            variant="primary"
            disabled={roles.roles.length === 0}
            onClick={() => {
              setCreateOpen(true);
            }}
          >
            Issue a key
          </Button>
        }
      />

      {roles.error != null && <ErrorBanner error={roles.error} />}
      {list.error != null && (
        <ErrorBanner
          error={list.error}
          onRetry={() => {
            void list.refetch();
          }}
        />
      )}

      <ApiKeyList
        keys={keys}
        rolesById={rolesById}
        loading={list.isPending}
        onRevoke={setRevoking}
        onIssue={() => {
          setCreateOpen(true);
        }}
        canIssue={roles.roles.length > 0}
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
        open={revoking !== null}
        onOpenChange={(open) => {
          if (!open) setRevoking(null);
        }}
        title="Revoke this API key?"
        consequence={`Revoke "${revoking?.name ?? ''}"? Apps using this key stop working immediately.`}
        confirmLabel="Revoke key"
        tone="danger"
        onConfirm={confirmRevoke}
      />

      <CreateApiKeyDialog open={createOpen} roles={roles.roles} onOpenChange={setCreateOpen} />
    </div>
  );
}
