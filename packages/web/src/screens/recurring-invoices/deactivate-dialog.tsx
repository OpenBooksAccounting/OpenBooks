import type { ReactElement } from 'react';

import { ConfirmDialog, useToast } from '../../components';
import type { RecurringInvoiceTemplate } from './queries';
import { useDeactivateTemplate, useIntentKey } from './queries';

/**
 * Stopping a template for good — the one-way door, separate from pause/resume
 * (`queries.ts`' `useSetTemplateActive`, wired on the list itself). The wire route is still
 * `…/deactivate`; "Stop repeating" is the word a user sees, matching recurring journals.
 *
 * `POST …/deactivate` is idempotent on the server rather than refusing an already-inactive
 * template, so this is a plain confirmation: `ConfirmDialog` renders whatever goes wrong
 * inside itself (DS-F4).
 */
export interface DeactivateTemplateDialogProps {
  readonly template: RecurringInvoiceTemplate | null;
  readonly onOpenChange: (open: boolean) => void;
  /** Called once the server has accepted the stop, so the list can stop offering Resume. */
  readonly onStopped: (templateId: string) => void;
}

export function DeactivateTemplateDialog({
  template,
  onOpenChange,
  onStopped,
}: DeactivateTemplateDialogProps): ReactElement {
  const deactivate = useDeactivateTemplate();
  const intentKey = useIntentKey();
  const toast = useToast();

  return (
    <ConfirmDialog
      open={template !== null}
      onOpenChange={onOpenChange}
      tone="danger"
      title="Stop repeating this invoice?"
      consequence={
        template === null
          ? ''
          : `No new invoices will be created from “${template.name}”. Invoices already created stay as they are. Use Pause if this is temporary.`
      }
      confirmLabel="Stop repeating"
      onConfirm={async () => {
        if (template === null) return;
        await deactivate.mutateAsync({
          templateId: template.id,
          idempotencyKey: intentKey(`deactivate:${template.id}`),
        });
        onStopped(template.id);
        toast.success('Recurring invoice stopped');
      }}
    />
  );
}
