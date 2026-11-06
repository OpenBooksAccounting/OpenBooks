import type { ReactElement } from 'react';
import { useState } from 'react';

import { newIdempotencyKey } from '../api';
import {
  ConfirmDialog,
  ErrorBanner,
  Field,
  FieldLabel,
  FilterPanel,
  PageHeader,
  Select,
  useToast,
} from '../components';
import type { SelectOption } from '../components';
import { Notice } from './settings/section';
import { WorkItemList } from './work-items/list';
import { useCancelWorkItem, useWorkItems } from './work-items/queries';
import type { WorkItem, WorkItemStatus } from './work-items/queries';
import { WORK_ITEM_STATUS_LABELS } from './work-items/status-labels';

const WORK_ITEM_STATUSES: readonly WorkItemStatus[] = [
  'queued',
  'leased',
  'proposed',
  'failed',
  'cancelled',
];

function asWorkItemStatus(value: string): WorkItemStatus | null {
  return WORK_ITEM_STATUSES.find((status) => status === value) ?? null;
}

const STATUS_FILTER_OPTIONS: readonly SelectOption[] = [
  { value: 'all', label: 'All statuses' },
  ...WORK_ITEM_STATUSES.map((value) => ({ value, label: WORK_ITEM_STATUS_LABELS[value] })),
];

/**
 * The work queue (Q4…Q7) — every item an automation's `agent_task` action has enqueued, and
 * whatever the org's own agent has since done with it.
 *
 * ## What this screen is for, and what it is not
 *
 * `screens/automations.tsx` composes what enqueues a work item; this is where a human
 * watches the queue and what came back. Nothing here leases an item or submits a proposal —
 * that is the MCP surface (`work_queue.poll` / `work_queue.submitProposal`, D-118), reached
 * only by the org's own agent, never by a button in this application. A `proposedDraftId`
 * marks the one thing a work item can hand off to a human: an ordinary `journal_drafts` row,
 * reviewed on `agent-proposals.tsx` — the same queue an interactively-proposed entry uses —
 * so this screen's "Review proposal" link goes there rather than duplicating any of that
 * review surface here.
 *
 * ## Write controls are not hidden by permission (D-25)
 *
 * Matching every other screen in this package: Cancel is offered regardless of
 * `workflows.activate`, and a caller who lacks it meets the refusal as an ordinary
 * `permission_denied` `ErrorBanner`, not a control this screen hides.
 */
export function WorkQueueScreen(): ReactElement {
  const [status, setStatus] = useState<WorkItemStatus | null>(null);
  const [cancelling, setCancelling] = useState<WorkItem | null>(null);

  const items = useWorkItems(status);
  const cancel = useCancelWorkItem();
  const toast = useToast();

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Work queue"
        subtitle="Tasks waiting for your AI assistant, and what it sent back."
      />

      {items.error != null && (
        <ErrorBanner
          error={items.error}
          onRetry={() => {
            void items.refetch();
          }}
        />
      )}

      <FilterPanel activeCount={status === null ? 0 : 1}>
        <Field className="w-56">
          <FieldLabel>Status</FieldLabel>
          <Select
            value={status ?? 'all'}
            options={STATUS_FILTER_OPTIONS}
            onValueChange={(value) => {
              setStatus(asWorkItemStatus(value));
            }}
          />
        </Field>
      </FilterPanel>

      <WorkItemList
        items={items.items}
        loading={items.isPending}
        emptyMessage={status === null ? 'Nothing in the queue' : 'No tasks with this status'}
        onCancel={setCancelling}
      />

      {items.truncated && (
        <Notice tone="info">
          Showing the first page. Narrow the status filter to reach the rest.
        </Notice>
      )}

      <ConfirmDialog
        open={cancelling !== null}
        onOpenChange={(open) => {
          if (!open) setCancelling(null);
        }}
        title="Cancel task"
        tone="danger"
        confirmLabel="Cancel task"
        consequence={`Cancel “${cancelling?.prompt.slice(0, 80) ?? 'this task'}”? Your AI assistant won’t pick it up, and anything it is doing for it stops counting.`}
        onConfirm={async () => {
          if (cancelling === null) return;
          await cancel.mutateAsync({
            workItemId: cancelling.id,
            idempotencyKey: newIdempotencyKey(),
          });
          toast.success('Task cancelled');
        }}
      />
    </div>
  );
}
