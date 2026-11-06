import type { ReactElement } from 'react';
import { useState } from 'react';

import { Button, ConfirmDialog, ErrorBanner, PageHeader, useToast } from '../components';
import { AutomationFormDialog } from './automations/form-dialog';
import { AutomationList } from './automations/list';
import {
  useActivateAutomation,
  useAutomationList,
  useDeactivateAutomation,
  useIntentKey,
  useRunAutomation,
} from './automations/queries';
import type { Automation } from './automations/queries';

/**
 * Automations (initiative Q; ROADMAP D-99, D-100, D-119) — a trigger and an ordered list of
 * actions the user composes and owns.
 *
 * ## What an automation is not
 *
 * This screen never calls a model and never posts to the ledger. An `annotate` action
 * writes a deterministic note; an `agent_task` action enqueues a work item the org's own
 * agent polls over MCP (`work_queue.poll`) and eventually submits a proposal back to
 * (`work_queue.submitProposal`) — that proposal lands as an ordinary `journal_drafts` row a
 * human reviews on `agent-proposals.tsx`, exactly the same queue an interactive agent uses.
 * `screens/work-items.tsx` is where a human watches what an `agent_task` action produced;
 * this screen is only where the trigger and the actions are composed.
 *
 * ## Write controls are not hidden by permission (D-25)
 *
 * Matching `dunning.tsx` and `bill-captures.tsx`: nothing here hides Activate, Deactivate or
 * Run now because a role lacks `workflows.activate` — that permission is deliberately
 * separate from `workflows.write` (composing) and owner-only, enforced service-side. A
 * caller who lacks it still sees every control and meets the refusal as an ordinary
 * `permission_denied` `ErrorBanner`, phrased by `presentApiError` as "Not available to you"
 * rather than a control that quietly vanished.
 */
interface PendingAction {
  readonly kind: 'run' | 'toggle';
  readonly automation: Automation;
}

function plural(count: number, one: string, many: string): string {
  return `${String(count)} ${count === 1 ? one : many}`;
}

function runConsequence(automation: Automation): string {
  const notes = automation.actions.filter((action) => action.type === 'annotate').length;
  const tasks = automation.actions.length - notes;
  const parts: string[] = [];
  if (notes > 0) parts.push(`add ${plural(notes, 'note', 'notes')}`);
  if (tasks > 0) parts.push(`queue ${plural(tasks, 'task', 'tasks')} for your AI assistant`);
  const what = parts.length === 0 ? 'do nothing' : parts.join(' and ');
  return `Run “${automation.name}” now? It will ${what}. Nothing is posted to your books.`;
}

export function AutomationsScreen(): ReactElement {
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Automation | null>(null);
  const [pending, setPending] = useState<PendingAction | null>(null);

  const list = useAutomationList();
  const activate = useActivateAutomation();
  const deactivate = useDeactivateAutomation();
  const run = useRunAutomation();
  const intentKey = useIntentKey();
  const toast = useToast();

  const automations = list.data?.items ?? [];

  async function confirmPending(): Promise<void> {
    if (pending === null) return;
    const { kind, automation } = pending;
    if (kind === 'run') {
      const result = await run.mutateAsync({
        automationId: automation.id,
        idempotencyKey: intentKey(`run:${automation.id}`),
      });
      toast.success(
        `Ran “${automation.name}”: ${plural(result.annotationsWritten, 'note', 'notes')} added, ${plural(result.workItemsEnqueued, 'task', 'tasks')} queued`,
      );
      return;
    }
    const idempotencyKey = intentKey(
      `${automation.isActive ? 'deactivate' : 'activate'}:${automation.id}`,
    );
    if (automation.isActive) {
      await deactivate.mutateAsync({ automationId: automation.id, idempotencyKey });
      toast.success(`“${automation.name}” turned off`);
    } else {
      await activate.mutateAsync({ automationId: automation.id, idempotencyKey });
      toast.success(`“${automation.name}” turned on`);
    }
  }

  const turningOff = pending?.kind === 'toggle' && pending.automation.isActive;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Automations"
        subtitle="Run steps automatically when something happens or on a schedule. Steps can add notes or queue tasks for your AI assistant."
        actions={
          <Button
            variant="primary"
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
          >
            New automation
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

      <AutomationList
        automations={automations}
        loading={list.isPending}
        onEdit={(automation) => {
          setEditing(automation);
          setFormOpen(true);
        }}
        onToggleActive={(automation) => {
          setPending({ kind: 'toggle', automation });
        }}
        onRun={(automation) => {
          setPending({ kind: 'run', automation });
        }}
      />

      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => {
          if (!open) setPending(null);
        }}
        title={
          pending?.kind === 'run'
            ? 'Run automation now'
            : turningOff
              ? 'Turn off automation'
              : 'Turn on automation'
        }
        tone={turningOff ? 'danger' : 'primary'}
        confirmLabel={pending?.kind === 'run' ? 'Run now' : turningOff ? 'Deactivate' : 'Activate'}
        consequence={
          pending === null
            ? ''
            : pending.kind === 'run'
              ? runConsequence(pending.automation)
              : turningOff
                ? `Turn off “${pending.automation.name}”? It stops running until you turn it back on.`
                : `Turn on “${pending.automation.name}”? It will start running whenever its trigger fires.`
        }
        onConfirm={confirmPending}
      />

      <AutomationFormDialog
        automation={editing}
        open={formOpen}
        onOpenChange={(open) => {
          setFormOpen(open);
          if (!open) setEditing(null);
        }}
      />
    </div>
  );
}
