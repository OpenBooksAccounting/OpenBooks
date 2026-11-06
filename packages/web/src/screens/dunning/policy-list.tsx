import type { ReactElement } from 'react';
import { useState } from 'react';

import { newIdempotencyKey } from '../../api';
import {
  ActionMenu,
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
  Pill,
  ResponsiveTable,
  ROW_LINK_ROW_CLASSES,
  useToast,
} from '../../components';
import { cx } from '../../lib/cx';
import { EmptyRow, TABLE_CLASSES, TD_CLASSES, TH_CLASSES } from '../settings/section';
import { useDeactivateDunningPolicy, useSetDunningPolicyActive } from './queries';
import type { DunningPolicy } from './queries';

/**
 * The policy table: name, reminder count, active/paused, and the row actions.
 *
 * ## Pause/resume and deactivate end at the same `isActive: false`
 *
 * `UpdateDunningPolicyRequest` carries no second state for "retired" versus "paused", so
 * unlike recurring invoices a deactivated policy can be resumed with the same button — the
 * reminders are kept as they were. What is still worth two controls is the friction: Pause
 * is a one-click "not right now" that offers Undo, and Deactivate sits in the row menu and
 * confirms first, because it is the deliberate "stop using this schedule" action. The
 * confirmation is not `danger`: nothing is destroyed (DS-A3).
 */
export interface PolicyListProps {
  readonly policies: readonly DunningPolicy[];
  readonly isPending: boolean;
  readonly onEdit: (policy: DunningPolicy) => void;
  readonly onCreate: () => void;
}

export function PolicyList({
  policies,
  isPending,
  onEdit,
  onCreate,
}: PolicyListProps): ReactElement {
  const setActive = useSetDunningPolicyActive();
  const deactivate = useDeactivateDunningPolicy();
  const toast = useToast();
  const [confirming, setConfirming] = useState<DunningPolicy | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);

  function toggle(policy: DunningPolicy): void {
    const turningOn = !policy.isActive;
    setPendingId(policy.id);
    setActive.mutate(
      { policyId: policy.id, isActive: turningOn, idempotencyKey: newIdempotencyKey() },
      {
        onSuccess: () => {
          toast.success(
            turningOn ? 'Reminder policy resumed' : 'Reminder policy paused',
            turningOn
              ? undefined
              : {
                  undo: {
                    run: async () => {
                      await setActive.mutateAsync({
                        policyId: policy.id,
                        isActive: true,
                        idempotencyKey: newIdempotencyKey(),
                      });
                    },
                  },
                },
          );
        },
        onSettled: () => setPendingId(null),
      },
    );
  }

  if (policies.length === 0 && !isPending) {
    return (
      <EmptyState
        title="No reminder policies yet"
        body="Reminders chase overdue invoices for you. Set up when to send each one and what it says."
        action={
          <Button variant="primary" onClick={onCreate}>
            New reminder policy
          </Button>
        }
      />
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {setActive.isError && <ErrorBanner error={setActive.error} />}

      <ResponsiveTable>
        <table className={TABLE_CLASSES}>
          <caption className="sr-only">Reminder policies</caption>
          <thead>
            <tr>
              <th scope="col" className={TH_CLASSES}>
                Name
              </th>
              <th scope="col" className={TH_CLASSES}>
                Reminders
              </th>
              <th scope="col" className={TH_CLASSES}>
                Status
              </th>
              <th scope="col" className={cx(TH_CLASSES, 'text-right')}>
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {policies.length === 0 && <EmptyRow columns={4}>Loading…</EmptyRow>}
            {policies.map((policy) => (
              <tr key={policy.id} className={ROW_LINK_ROW_CLASSES}>
                <td className={TD_CLASSES}>
                  {/* The name is the row's one real control; its ::after stretches over the
                      row so the whole row opens the editor (DS-P2). */}
                  <button
                    type="button"
                    onClick={() => {
                      onEdit(policy);
                    }}
                    className="rounded-sm text-left text-accent-text after:absolute after:inset-0 after:content-[''] hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
                  >
                    {policy.name}
                  </button>
                </td>
                <td className={cx(TD_CLASSES, 'tabular-nums')}>
                  {policy.stages.length} {policy.stages.length === 1 ? 'reminder' : 'reminders'}
                </td>
                <td className={TD_CLASSES}>
                  <Pill tone={policy.isActive ? 'positive' : 'muted'}>
                    {policy.isActive ? 'Active' : 'Paused'}
                  </Pill>
                </td>
                <td className={cx(TD_CLASSES, 'text-right')}>
                  <div className="relative z-10 flex justify-end gap-1">
                    <Button
                      size="sm"
                      loading={pendingId === policy.id}
                      aria-label={`${policy.isActive ? 'Pause' : 'Resume'} ${policy.name}`}
                      onClick={() => {
                        toggle(policy);
                      }}
                    >
                      {policy.isActive ? 'Pause' : 'Resume'}
                    </Button>
                    {policy.isActive && (
                      <ActionMenu
                        size="sm"
                        aria-label={`More actions for ${policy.name}`}
                        items={[
                          {
                            label: 'Deactivate…',
                            onSelect: () => {
                              setConfirming(policy);
                            },
                          },
                        ]}
                      />
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ResponsiveTable>

      <ConfirmDialog
        open={confirming !== null}
        onOpenChange={(open) => {
          if (!open) setConfirming(null);
        }}
        title="Deactivate this reminder policy?"
        consequence={
          confirming === null
            ? ''
            : `“${confirming.name}” will stop sending reminders. Reminders already sent are not affected, and you can resume it any time.`
        }
        confirmLabel="Deactivate"
        onConfirm={async () => {
          if (confirming === null) return;
          await deactivate.mutateAsync({
            policyId: confirming.id,
            idempotencyKey: newIdempotencyKey(),
          });
          toast.success('Reminder policy deactivated');
        }}
      />
    </div>
  );
}
