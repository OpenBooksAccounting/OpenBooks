import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { useMemo, useState } from 'react';

import { newIdempotencyKey } from '../../api';
import {
  Button,
  Combobox,
  Dialog,
  DialogClose,
  DialogContent,
  Field,
  FieldLabel,
} from '../../components';
import type { ComboboxOption } from '../../components';
import { todayLocal } from '../../lib/dates';
import { ContactFormDialog } from '../contacts/contact-form';
import { invalidateInvoiceLists } from './invalidate';
import { apiFor, salesKeys } from './queries';
import type { SalesDocument, SalesDocumentKind, SalesReferenceData } from './queries';
import { vocabularyFor } from './vocabulary';

/**
 * Starting an invoice or credit note: choose the customer first (S-4).
 *
 * The list's "New invoice" used to create the draft for whichever customer happened to sort
 * first and open it, leaving a wrong customer one missed click from being approved. A draft
 * is still created up front — `POST` needs a customer, an issue date and a tax mode and none
 * can be filled in later without repricing (D-35) — but the customer is now the user's pick,
 * and a customer who doesn't exist yet can be added from the picker without leaving.
 *
 * Mounted only while open, so each use starts from an empty choice (or the lone customer).
 */
export interface NewDocumentDialogProps {
  readonly kind: SalesDocumentKind;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly reference: SalesReferenceData;
  /** Who it is for, when it was started from their page. */
  readonly initialContactId?: string;
  /** The new draft, already in the query cache, so the editor can open straight onto it. */
  readonly onCreated: (document: SalesDocument) => void;
}

export function NewDocumentDialog({
  kind,
  open,
  onOpenChange,
  reference,
  initialContactId,
  onCreated,
}: NewDocumentDialogProps): ReactElement {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && (
        <NewDocumentForm
          kind={kind}
          reference={reference}
          {...(initialContactId === undefined ? {} : { initialContactId })}
          onCreated={(document) => {
            onOpenChange(false);
            onCreated(document);
          }}
        />
      )}
    </Dialog>
  );
}

function NewDocumentForm({
  kind,
  reference,
  initialContactId,
  onCreated,
}: {
  readonly kind: SalesDocumentKind;
  readonly reference: SalesReferenceData;
  readonly initialContactId?: string;
  readonly onCreated: (document: SalesDocument) => void;
}): ReactElement {
  const queryClient = useQueryClient();
  const words = vocabularyFor(kind);

  const customers = useMemo(
    () => reference.contacts.filter((contact) => contact.isCustomer && contact.isActive),
    [reference.contacts],
  );
  // With exactly one customer there is nothing to choose between, so it is pre-picked —
  // still a visible choice the user confirms, not a silent default.
  const [contactId, setContactId] = useState<string | null>(
    () => initialContactId ?? (customers.length === 1 ? (customers[0]?.id ?? null) : null),
  );
  const [newCustomerName, setNewCustomerName] = useState<string | null>(null);

  const options = useMemo<ComboboxOption[]>(
    () =>
      customers.map((contact) => ({
        value: contact.id,
        label: contact.displayName,
        ...(contact.code === null ? {} : { detail: contact.code }),
      })),
    [customers],
  );

  const create = useMutation({
    mutationFn: async (variables: {
      readonly contactId: string;
      readonly idempotencyKey: string;
    }) =>
      apiFor(kind).create(
        {
          contactId: variables.contactId,
          // Dated today and pre-filled rather than asked for: the issue date decides which
          // fiscal period the journal lands in, but that is resolved at approval (D-17,
          // D-38), and the editor shows the date for changing.
          issueDate: todayLocal(),
          taxMode: 'exclusive',
        },
        variables.idempotencyKey,
      ),
    onSuccess: (created) => {
      // The editor renders from the create response rather than refetching what it was
      // just handed.
      queryClient.setQueryData(salesKeys.document(kind, created.id), created);
      void invalidateInvoiceLists(queryClient);
      onCreated(created);
    },
  });

  return (
    <>
      <DialogContent
        title={`New ${words.singular.toLowerCase()}`}
        description="Who is it for? You can change the customer until you approve it."
        error={create.error}
        footer={
          <>
            <DialogClose asChild>
              <Button disabled={create.isPending}>Cancel</Button>
            </DialogClose>
            <Button
              variant="primary"
              loading={create.isPending}
              disabled={contactId === null}
              onClick={() => {
                if (contactId === null) return;
                create.mutate({ contactId, idempotencyKey: newIdempotencyKey() });
              }}
            >
              {`Create ${words.singular.toLowerCase()}`}
            </Button>
          </>
        }
      >
        <Field required>
          <FieldLabel>Customer</FieldLabel>
          <Combobox
            options={options}
            value={contactId}
            placeholder="Search customers…"
            onValueChange={setContactId}
            onCreate={{
              label: (q) => (q.trim() === '' ? 'New customer' : `New customer “${q.trim()}”`),
              onSelect: (q) => {
                setNewCustomerName(q.trim());
              },
            }}
          />
        </Field>
      </DialogContent>

      {/* Inline customer creation: seeded with the typed name and pre-marked a customer. */}
      <ContactFormDialog
        contact={null}
        open={newCustomerName !== null}
        onOpenChange={(next) => {
          if (!next) setNewCustomerName(null);
        }}
        initialDisplayName={newCustomerName ?? ''}
        initialIsCustomer
        onCreated={(created) => {
          void queryClient.invalidateQueries({ queryKey: salesKeys.contacts });
          setContactId(created.id);
        }}
      />
    </>
  );
}
