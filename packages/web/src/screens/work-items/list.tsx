import type { ReactElement } from 'react';
import { Link } from 'react-router-dom';

import { Button, EmptyState, Pill, ResponsiveTable } from '../../components';
import type { PillTone } from '../../components';
import { cx } from '../../lib/cx';
import { formatTimestamp } from '../../lib/dates';
import { enumLabel } from '../../lib/vocab';
import { EmptyRow, TABLE_CLASSES, TD_CLASSES, TH_CLASSES } from '../settings/section';
import type { WorkItem, WorkItemStatus } from './queries';
import { WORK_ITEM_SOURCE_LABELS, WORK_ITEM_STATUS_LABELS } from './status-labels';

const STATUS_TONE: Readonly<Record<WorkItemStatus, PillTone>> = {
  queued: 'neutral',
  leased: 'neutral',
  proposed: 'positive',
  failed: 'negative',
  cancelled: 'muted',
};

/** Cancel withdraws an item before an agent has finished with it — `cancelWorkItem`'s own
 * words, "so no agent picks it up (or finishes acting on it)" — which is only meaningful
 * while the item is still `queued` or `leased`. A `proposed`, `failed` or `cancelled` item
 * has nothing left to withdraw. */
function isCancellable(status: WorkItemStatus): boolean {
  return status === 'queued' || status === 'leased';
}

/**
 * One page of work items.
 *
 * There is no `submittedByClient` on `WorkItem` — the generated schema carries only
 * `agentModel` (the agent's own attested provenance, D-100), `leasedBy` (who currently
 * holds, or last held, the lease) and `submittedAt`, so provenance here is those three
 * columns rather than a fourth the wire contract does not have.
 */
export interface WorkItemListProps {
  readonly items: readonly WorkItem[];
  readonly loading: boolean;
  readonly emptyMessage: string;
  readonly onCancel: (item: WorkItem) => void;
}

export function WorkItemList({
  items,
  loading,
  emptyMessage,
  onCancel,
}: WorkItemListProps): ReactElement {
  if (!loading && items.length === 0) {
    return (
      <EmptyState
        title={emptyMessage}
        body="Tasks appear here when an automation queues one for your AI assistant. Suggestions it sends back are on the Agent proposals page."
      />
    );
  }

  return (
    <ResponsiveTable>
      <table className={TABLE_CLASSES}>
        <caption className="sr-only">Work queue</caption>
        <thead>
          <tr>
            <th scope="col" className={TH_CLASSES}>
              Prompt
            </th>
            <th scope="col" className={TH_CLASSES}>
              Status
            </th>
            <th scope="col" className={TH_CLASSES}>
              Attempts
            </th>
            <th scope="col" className={TH_CLASSES}>
              Needs a look
            </th>
            <th scope="col" className={TH_CLASSES}>
              Submitted by
            </th>
            <th scope="col" className={cx(TH_CLASSES, 'text-right')}>
              <span className="sr-only">Row actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {items.length === 0 && <EmptyRow columns={6}>Loading…</EmptyRow>}
          {items.map((item) => (
            <tr key={item.id}>
              <td className={cx(TD_CLASSES, 'max-w-prose')}>
                <span className="block truncate" title={item.prompt}>
                  {item.prompt}
                </span>
                {WORK_ITEM_SOURCE_LABELS[item.sourceKind] !== undefined && (
                  <span className="block text-sm text-text-subtle">
                    {WORK_ITEM_SOURCE_LABELS[item.sourceKind]}
                  </span>
                )}
              </td>
              <td className={TD_CLASSES}>
                <Pill tone={STATUS_TONE[item.status]}>
                  {enumLabel(WORK_ITEM_STATUS_LABELS, item.status)}
                </Pill>
                {item.lastError !== null && (
                  <span
                    className="mt-1 block max-w-prose truncate text-sm text-danger-text"
                    title={item.lastError}
                  >
                    {item.lastError}
                  </span>
                )}
              </td>
              <td className={TD_CLASSES}>{item.attempts}</td>
              <td className={TD_CLASSES}>{item.flagged && <Pill tone="negative">Flagged</Pill>}</td>
              <td className={cx(TD_CLASSES, 'text-text-muted')}>
                <div className="flex flex-col gap-0.5">
                  <span>{item.agentModel ?? '—'}</span>
                  <span>{item.leasedBy ?? '—'}</span>
                  <span>{item.submittedAt === null ? '—' : formatTimestamp(item.submittedAt)}</span>
                </div>
              </td>
              <td className={cx(TD_CLASSES, 'text-right')}>
                <div className="flex items-center justify-end gap-2">
                  {/* No per-item deep link exists into the review queue — `agent-
                      proposals.tsx` lists every pending proposal with no id filter — so this
                      links to that queue as a whole, the same shape `bill-captures/capture-
                      list.tsx`'s "View in Purchases" link takes. */}
                  {item.proposedDraftId !== null && (
                    <Link
                      to="/agent-proposals"
                      className="text-sm font-medium text-accent-text underline-offset-2 hover:underline"
                    >
                      Review proposal
                    </Link>
                  )}
                  {isCancellable(item.status) && (
                    <Button
                      size="sm"
                      aria-label={`Cancel task: ${item.prompt.slice(0, 40)}`}
                      onClick={() => {
                        onCancel(item);
                      }}
                    >
                      Cancel
                    </Button>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </ResponsiveTable>
  );
}
