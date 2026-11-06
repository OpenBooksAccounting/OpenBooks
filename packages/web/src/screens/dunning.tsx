import type { ReactElement } from 'react';
import { useState } from 'react';

import { newIdempotencyKey } from '../api';
import { Button, ErrorBanner, PageHeader, useToast } from '../components';
import { OverduePanel } from './dunning/overdue-panel';
import { PolicyFormDialog } from './dunning/policy-form-dialog';
import { PolicyList } from './dunning/policy-list';
import {
  useCreateDunningPolicy,
  useDunningPolicies,
  useUpdateDunningPolicy,
} from './dunning/queries';
import type { DunningPolicy } from './dunning/queries';

/**
 * Payment reminders (OB-132; the OB-129/130 engine this is the front end for). The wire and
 * file names still say "dunning"; the word a user sees is "reminders".
 *
 * ## What this screen is for, and what it deliberately does not do
 *
 * The daily sweep walks each policy's reminders and sends the latest one that has come due
 * and has not already gone — this screen is where that schedule is built and maintained, not
 * where a reminder is sent by hand. There is no "send now" button and there cannot be one
 * from this contract: the API publishes no route for it (ROADMAP D-UX-14), so the copy says
 * reminders go out on the schedule instead of offering a control that does nothing.
 *
 * ## Write controls are not hidden by permission (D-25)
 *
 * `permissions` on `GET /v1/auth/me` is advisory — nothing in this package hides a button
 * because a role lacks a permission. `requirePermission` is enforced service-side, and a
 * caller who lacks `invoices.send` meets the refusal as an `ErrorBanner`.
 *
 * ## Structure
 *
 * A list of policies, a dialog shared between create and edit (`policy-form-dialog.tsx`),
 * and what is overdue right now (`overdue-panel.tsx`), so the person building a schedule can
 * see what it would be chasing without running the aging report.
 */
type Dialog =
  { readonly kind: 'create' } | { readonly kind: 'edit'; readonly policy: DunningPolicy };

export function DunningScreen(): ReactElement {
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const toast = useToast();

  const policies = useDunningPolicies();
  const create = useCreateDunningPolicy();
  const update = useUpdateDunningPolicy();

  const items = policies.data?.items ?? [];

  function openCreate(): void {
    create.reset();
    setDialog({ kind: 'create' });
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Payment reminders"
        subtitle="Automatic emails to customers whose invoices are overdue."
        actions={
          <Button variant="primary" onClick={openCreate}>
            New reminder policy
          </Button>
        }
      />

      {policies.isError && (
        <ErrorBanner
          error={policies.error}
          onRetry={() => {
            void policies.refetch();
          }}
        />
      )}

      <PolicyList
        policies={items}
        isPending={policies.isPending}
        onEdit={(policy) => {
          update.reset();
          setDialog({ kind: 'edit', policy });
        }}
        onCreate={openCreate}
      />

      <OverduePanel />

      <PolicyFormDialog
        title="New reminder policy"
        description="Name it, then add the reminders to send. They go out in the order shown."
        open={dialog?.kind === 'create'}
        submitLabel="Create policy"
        pending={create.isPending}
        error={create.error}
        onClose={() => {
          setDialog(null);
        }}
        onSubmit={(values) => {
          create.mutate(
            { ...values, idempotencyKey: newIdempotencyKey() },
            {
              onSuccess: () => {
                toast.success('Reminder policy created');
                setDialog(null);
              },
            },
          );
        }}
      />

      <PolicyFormDialog
        title="Edit reminder policy"
        description="Saving replaces all the reminders, so keep every one this policy should send."
        open={dialog?.kind === 'edit'}
        submitLabel="Save"
        pending={update.isPending}
        error={update.error}
        initial={dialog?.kind === 'edit' ? dialog.policy : undefined}
        onClose={() => {
          setDialog(null);
        }}
        onSubmit={(values) => {
          if (dialog?.kind !== 'edit') return;
          update.mutate(
            { policyId: dialog.policy.id, ...values, idempotencyKey: newIdempotencyKey() },
            {
              onSuccess: () => {
                toast.success('Reminder policy saved');
                setDialog(null);
              },
            },
          );
        }}
      />
    </div>
  );
}
