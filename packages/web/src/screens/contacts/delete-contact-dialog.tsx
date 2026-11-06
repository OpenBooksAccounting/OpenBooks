import type { ReactElement, ReactNode } from 'react';
import { useRef, useState } from 'react';

import {
  Button,
  ConfirmDialog,
  Dialog,
  DialogClose,
  DialogContent,
  ErrorBanner,
  useToast,
} from '../../components';
import type { Contact } from './queries';
import {
  CONTACT_HAS_POSTINGS,
  CONTACT_ON_DRAFT,
  preconditionOf,
  useDeleteContact,
  useIntentKey,
  useSetContactActive,
} from './queries';

/**
 * Deleting a contact, and the two refusals that are not the same refusal.
 *
 * The server answers a delete it will not perform with one of two precondition tokens, and
 * it went to the trouble of having two because the situations differ in what the user
 * should do next:
 *
 * - `contact_has_postings` — the ledger names this contact on a posted line.
 *   `fk_journal_lines_contact` is `RESTRICT`, so this is **permanent**: no sequence of
 *   actions makes the row deletable, and deactivation is the entire remedy. The dialog
 *   therefore offers deactivation as its primary action, because that is what the user
 *   came here to accomplish.
 *
 * - `contact_on_draft` — an *unposted* draft names it. A draft is a form in progress
 *   (D-19), so the reference is removable and the contact deletes normally afterwards.
 *   The dialog offers a retry and does **not** offer deactivation: suggesting the
 *   permanent remedy for a temporary obstacle is precisely the confusion the two tokens
 *   exist to prevent.
 *
 * Anything else is raised inside the `ConfirmDialog` (DS-F4), which already knows how to
 * present every other code and must not be second-guessed here. The plain "are you sure" step
 * is `ConfirmDialog` (DS-A3); only the two refusals stay bespoke.
 */
export interface DeleteContactDialogProps {
  readonly contact: Contact | null;
  readonly onOpenChange: (open: boolean) => void;
}

export function DeleteContactDialog({
  contact,
  onOpenChange,
}: DeleteContactDialogProps): ReactElement | null {
  if (contact === null) return null;
  return <DeleteContactFlow key={contact.id} contact={contact} onOpenChange={onOpenChange} />;
}

function DeleteContactFlow({
  contact,
  onOpenChange,
}: {
  readonly contact: Contact;
  readonly onOpenChange: (open: boolean) => void;
}): ReactElement {
  const remove = useDeleteContact();
  const deactivate = useSetContactActive();
  const intentKey = useIntentKey();
  const toast = useToast();
  const [refusal, setRefusal] = useState<string | null>(null);
  // `ConfirmDialog` closes itself after a resolved `onConfirm`; when that resolution is a
  // refusal we are about to show, closing the whole flow would swallow it.
  const refused = useRef(false);

  const pending = remove.isPending || deactivate.isPending;

  /**
   * The same key for every attempt at this one deletion, including the retry offered after
   * `contact_on_draft`. A failed claim rolls back rather than poisoning the key (see the
   * idempotency service), and the request body never changes.
   */
  async function requestDelete(): Promise<void> {
    try {
      await remove.mutateAsync({
        contactId: contact.id,
        idempotencyKey: intentKey(`delete:${contact.id}`),
      });
    } catch (error) {
      const token = preconditionOf(error);
      if (token === CONTACT_HAS_POSTINGS || token === CONTACT_ON_DRAFT) {
        refused.current = true;
        setRefusal(token);
        return;
      }
      throw error;
    }
    toast.success(`${contact.displayName} deleted`);
  }

  if (refusal === CONTACT_HAS_POSTINGS) {
    return (
      <Dialog open onOpenChange={onOpenChange}>
        <Refusal
          title="This contact has transactions"
          body={
            <>
              <p>
                <strong className="font-medium text-text">{contact.displayName}</strong> has
                transactions, so it can&apos;t be deleted. Deactivate it instead.
              </p>
              <p>
                A deactivated contact keeps its history and drops out of the pickers, so it
                can&apos;t be used on anything new.
              </p>
            </>
          }
          actions={
            <>
              <DialogClose asChild>
                <Button disabled={pending}>Cancel</Button>
              </DialogClose>
              <Button
                variant="primary"
                loading={deactivate.isPending}
                onClick={() => {
                  deactivate.mutate(
                    {
                      contactId: contact.id,
                      active: false,
                      idempotencyKey: intentKey(`deactivate:${contact.id}`),
                    },
                    {
                      onSuccess: () => {
                        toast.success(`${contact.displayName} deactivated`);
                        onOpenChange(false);
                      },
                    },
                  );
                }}
              >
                Deactivate instead
              </Button>
            </>
          }
          error={deactivate.error}
        />
      </Dialog>
    );
  }

  if (refusal === CONTACT_ON_DRAFT) {
    return (
      <Dialog open onOpenChange={onOpenChange}>
        <Refusal
          title="This contact is on an unposted draft"
          body={
            <>
              <p>
                A draft journal names{' '}
                <strong className="font-medium text-text">{contact.displayName}</strong>. Nothing
                has been posted, so this is not permanent: remove the contact from the draft line,
                or discard the draft, and it deletes.
              </p>
              <p>There is no need to deactivate it for this.</p>
            </>
          }
          actions={
            <>
              <DialogClose asChild>
                <Button disabled={pending}>Close</Button>
              </DialogClose>
              <Button
                loading={remove.isPending}
                onClick={() => {
                  void requestDelete().catch(() => undefined);
                }}
              >
                Try delete again
              </Button>
            </>
          }
          error={null}
        />
      </Dialog>
    );
  }

  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => {
        if (!open && refused.current) {
          refused.current = false;
          return;
        }
        onOpenChange(open);
      }}
      title="Delete contact"
      tone="danger"
      confirmLabel="Delete"
      consequence={`Delete ${contact.displayName}? If it already has transactions it can't be deleted, and nothing is lost.`}
      onConfirm={requestDelete}
    />
  );
}

function Refusal({
  title,
  body,
  actions,
  error,
}: {
  readonly title: string;
  readonly body: ReactNode;
  readonly actions: ReactNode;
  readonly error: unknown;
}): ReactElement {
  return (
    <DialogContent title={title} footer={actions}>
      <div className="flex flex-col gap-3 text-base text-text-muted">
        {body}
        {error !== undefined && error !== null && <ErrorBanner error={error} />}
      </div>
    </DialogContent>
  );
}
