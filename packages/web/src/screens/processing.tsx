import type { ReactElement } from 'react';
import { useState } from 'react';

import { presentApiError } from '../api';

import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
  PageHeader,
  Select,
  useToast,
} from '../components';
import type { SelectOption } from '../components';
import { ConnectProcessorDialog } from './processing/connect-dialog';
import { ConnectionList } from './processing/list';
import { PayoutSyncConfig } from './processing/payout-sync-config';
import { PayoutsReview } from './processing/payouts-review';
import { PROCESSOR_LABEL } from './processing/processors';
import type { ProcessorConnection } from './processing/queries';
import {
  useConnectionList,
  useIntentKey,
  useProcessingReferenceData,
  useSetConnectionActive,
} from './processing/queries';

/**
 * Connect-a-processor settings (OB-151; wraps OB-147/OB-150's `/v1/processing/connections`
 * and the pay-link route the hosted invoice page opens — ROADMAP D-82…D-86, D-101…D-104).
 *
 * `recurring-invoices.tsx`'s shape, mirrored: a settings-style list plus a create dialog
 * plus a deactivate/reactivate action, gated by a permission (`processing.read` to view,
 * `processing.write` to mutate — enforced by `connections.service.ts`, surfaced here rather
 * than re-checked, per D-25 in `shell/nav.ts`).
 *
 * ## No secret is ever read back, and this screen has no code path that could show one
 *
 * `ProcessorConnection` — everything `GET`/`POST` on this surface returns — carries no
 * `secretKey` and no `webhookSecret` field (D-83). The connect dialog's two secret inputs
 * are write-only: sent once, cleared on submit, never re-displayed. There is no "reveal"
 * control anywhere on this screen because there is nothing behind one to reveal — the
 * server itself keeps only the *names* it stored the values under, never the values.
 *
 * ## Deactivate confirms; reactivate does not
 *
 * Deactivating stops customers paying hosted invoices by card, so it asks first (DS-F3)
 * and lives in the row's ActionMenu (DS-A3). It strands nothing — payments already
 * recorded stay as posted — so reactivating is a plain menu action with a toast.
 */
export function ProcessingScreen(): ReactElement {
  const [connecting, setConnecting] = useState(false);
  const [deactivating, setDeactivating] = useState<ProcessorConnection | null>(null);
  // The connection whose payout-sync config + review are shown (OB-237). Null by
  // default so the section — and its per-connection queries — stays inert until a
  // user opts into it, keeping the screen's first paint one list, not N.
  const [payoutConnectionId, setPayoutConnectionId] = useState<string | null>(null);

  const reference = useProcessingReferenceData();
  const list = useConnectionList();
  const setActive = useSetConnectionActive();
  const intentKey = useIntentKey();
  const toast = useToast();

  const payoutOptions: readonly SelectOption[] = list.connections.map((connection) => ({
    value: connection.id,
    label: `${PROCESSOR_LABEL[connection.processor]}${connection.isActive ? '' : ' (inactive)'}`,
  }));

  async function setConnectionActive(
    connection: ProcessorConnection,
    active: boolean,
  ): Promise<void> {
    await setActive.mutateAsync({
      connectionId: connection.id,
      active,
      idempotencyKey: intentKey(`${active ? 'reactivate' : 'deactivate'}:${connection.id}`),
    });
    const name = PROCESSOR_LABEL[connection.processor];
    toast.success(active ? `${name} reactivated` : `${name} deactivated`);
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Card payments"
        subtitle="Connect your Stripe or Square account so customers can pay your invoices by card."
        actions={
          <Button
            variant="primary"
            disabled={reference.data === null}
            onClick={() => {
              setConnecting(true);
            }}
          >
            Connect a processor
          </Button>
        }
      />

      {reference.error != null && (
        <ErrorBanner error={reference.error} onRetry={reference.refetch} />
      )}

      {list.error != null && <ErrorBanner error={list.error} onRetry={list.refetch} />}

      {reference.data === null ? (
        <p className="text-text-subtle">Loading…</p>
      ) : list.connections.length === 0 && !list.isPending ? (
        <EmptyState
          title="Take card payments on your invoices"
          body="Connect Stripe or Square and customers can pay online from the invoice link you send them."
          action={
            <Button
              variant="primary"
              onClick={() => {
                setConnecting(true);
              }}
            >
              Connect a processor
            </Button>
          }
        />
      ) : (
        <ConnectionList
          connections={list.connections}
          reference={reference.data}
          loading={list.isPending}
          busy={setActive.isPending}
          onDeactivate={setDeactivating}
          onReactivate={(connection) => {
            // Failure is a toast: the menu has closed and there is no dialog to hold it.
            setConnectionActive(connection, true).catch((error: unknown) => {
              toast.error(presentApiError(error).message);
            });
          }}
        />
      )}

      <ConfirmDialog
        open={deactivating !== null}
        onOpenChange={(open) => {
          if (!open) setDeactivating(null);
        }}
        title="Deactivate this processor?"
        tone="danger"
        confirmLabel="Deactivate"
        consequence={
          deactivating === null
            ? ''
            : `Customers won't be able to pay invoices by card through ${PROCESSOR_LABEL[deactivating.processor]} until you reactivate it. Payments already recorded stay as they are.`
        }
        onConfirm={async () => {
          if (deactivating !== null) await setConnectionActive(deactivating, false);
        }}
      />

      {reference.data !== null && (
        <ConnectProcessorDialog
          open={connecting}
          reference={reference.data}
          onOpenChange={setConnecting}
        />
      )}

      {list.connections.length > 0 && (
        <section className="flex flex-col gap-4 border-t border-border pt-6">
          <div className="flex flex-col gap-1">
            <h2 className="text-lg font-semibold text-text">Payouts</h2>
            <p className="max-w-prose text-text-muted">
              Choose how payouts from your processor are recorded, and review the ones waiting for
              you. Pick a processor to get started.
            </p>
          </div>

          <Select
            value={payoutConnectionId}
            onValueChange={setPayoutConnectionId}
            options={payoutOptions}
            placeholder="Choose a processor…"
          />

          {payoutConnectionId !== null && (
            <div className="flex flex-col gap-6">
              <PayoutSyncConfig connectionId={payoutConnectionId} />
              <PayoutsReview connectionId={payoutConnectionId} />
            </div>
          )}
        </section>
      )}
    </div>
  );
}
