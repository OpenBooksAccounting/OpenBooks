import type { ReactElement } from 'react';
import { useState } from 'react';

import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  Field,
  FieldLabel,
  TextInput,
  useToast,
} from '../../components';
import type { Estimate, EstimateReferenceData } from './queries';
import { useIntentKey, useSendEstimate } from './queries';

/**
 * Sending an approved estimate to its customer — D-M5's lean send: an email summary and an
 * append-only delivery record, no hosted page and no PDF. A form dialog rather than a plain
 * button, so there is a moment to override the recipient.
 */
export interface SendEstimateDialogProps {
  readonly estimate: Estimate | null;
  readonly reference: EstimateReferenceData;
  readonly onOpenChange: (open: boolean) => void;
}

export function SendEstimateDialog({
  estimate,
  reference,
  onOpenChange,
}: SendEstimateDialogProps): ReactElement {
  return (
    <Dialog open={estimate !== null} onOpenChange={onOpenChange}>
      {estimate !== null && (
        <SendEstimateContent
          key={estimate.id}
          estimate={estimate}
          reference={reference}
          onDone={() => {
            onOpenChange(false);
          }}
        />
      )}
    </Dialog>
  );
}

function SendEstimateContent({
  estimate,
  reference,
  onDone,
}: {
  readonly estimate: Estimate;
  readonly reference: EstimateReferenceData;
  readonly onDone: () => void;
}): ReactElement {
  const [recipientOverride, setRecipientOverride] = useState('');

  const send = useSendEstimate();
  const intentKey = useIntentKey();
  const toast = useToast();

  const customerEmail = reference.contactsById.get(estimate.contactId)?.email ?? null;

  function submit(): void {
    const trimmed = recipientOverride.trim();
    const request = {
      estimateId: estimate.id,
      // '' means "no override" — the customer's own email on file — and must not become
      // `recipientEmail: ''` on the wire.
      recipientEmail: trimmed === '' ? null : trimmed,
    };
    send.mutate(
      { ...request, idempotencyKey: intentKey(`send:${estimate.id}:${JSON.stringify(request)}`) },
      {
        onSuccess: () => {
          toast.success('Estimate sent');
          onDone();
        },
      },
    );
  }

  return (
    <DialogContent
      title="Send this estimate?"
      description="The customer gets an email summary of the estimate."
      error={send.error}
      footer={
        <>
          <DialogClose asChild>
            <Button disabled={send.isPending}>Cancel</Button>
          </DialogClose>
          <Button variant="primary" loading={send.isPending} onClick={submit}>
            Send
          </Button>
        </>
      }
    >
      <Field hint="Leave blank to use the email address on the customer.">
        <FieldLabel>Send to a different address</FieldLabel>
        <TextInput
          type="email"
          value={recipientOverride}
          disabled={send.isPending}
          placeholder={customerEmail ?? 'Customer email'}
          onChange={(event) => {
            setRecipientOverride(event.target.value);
          }}
        />
      </Field>
    </DialogContent>
  );
}
