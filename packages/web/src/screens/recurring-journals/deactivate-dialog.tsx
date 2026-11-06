import type { ReactElement } from 'react';

import { ConfirmDialog, useToast } from '../../components';
import type { RecurringJournalTemplate } from './queries';
import { useDeactivateTemplate, useIntentKey } from './queries';

/**
 * Stopping a template for good — the one-way door, separate from pause/resume
 * (`queries.ts`'s `useSetTemplateActive`, wired on the list itself) —
 * `recurring-invoices/deactivate-dialog.tsx`'s shape. The wire route is still
 * `…/deactivate`; "Stop repeating" is the word a user sees (B-21).
 *
 * `POST …/deactivate` is idempotent on the server rather than refusing an already-inactive
 * template, so this is a plain confirmation: `ConfirmDialog` renders whatever goes wrong
 * inside itself (DS-F4).
 */
export interface DeactivateTemplateDialogProps {
  readonly template: RecurringJournalTemplate | null;
  readonly onOpenChange: (open: boolean) => void;
}

export function DeactivateTemplateDialog({
  template,
  onOpenChange,
}: DeactivateTemplateDialogProps): ReactElement {
  const deactivate = useDeactivateTemplate();
  const intentKey = useIntentKey();
  const toast = useToast();

  return (
    <ConfirmDialog
      open={template !== null}
      onOpenChange={onOpenChange}
      tone="danger"
      title="Stop repeating this journal?"
      consequence={
        template === null
          ? ''
          : `No new journals will be created from “${template.name}”. Journals already posted stay. Use Pause if this is temporary.`
      }
      confirmLabel="Stop repeating"
      onConfirm={async () => {
        if (template === null) return;
        await deactivate.mutateAsync({
          templateId: template.id,
          idempotencyKey: intentKey(`deactivate:${template.id}`),
        });
        toast.success('Recurring journal stopped');
      }}
    />
  );
}
