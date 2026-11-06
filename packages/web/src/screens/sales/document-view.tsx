import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactElement, ReactNode } from 'react';
import { useId, useState } from 'react';

import { newIdempotencyKey, presentApiError } from '../../api';
import {
  ActionMenu,
  Button,
  CONTROL_CLASSES,
  ConfirmDialog,
  Dialog,
  DialogContent,
  Field,
  FieldLabel,
  ResponsiveTable,
  TextInput,
  formatMoney,
  useToast,
} from '../../components';
import type { ActionMenuItem } from '../../components';
import { cx } from '../../lib/cx';
import { formatTimestamp, todayLocal } from '../../lib/dates';
import { useIsCompact } from '../../lib/use-viewport';
import { RecordPaymentDialog } from '../money-in/record-payment-dialog';
import { AllocateDialog } from './allocate-dialog';
import { sendInvoice } from './delivery-client';
import type { InvoiceDelivery } from './delivery-client';
import { SalesDocumentHeader, numberLabel } from './document-header';
import { isOverdue } from './invoice-list';
import { MobileDocumentView } from './mobile-document-view';
import { PaymentHistory } from './payment-history';
import { PostalAddress } from './postal-address';
import { apiFor, deleteAllocation, salesKeys } from './queries';
import type {
  Allocation,
  CreditNote,
  SalesDocument,
  SalesDocumentKind,
  SalesReferenceData,
} from './queries';
import { Refusal, isAllocatedRefusal, preconditionToken } from './refusal';
import { lifecycleSummary, vocabularyFor } from './vocabulary';

/**
 * An approved document: what it says, what has been applied to it, and the two things
 * that can still be done to it (OB-068; ROADMAP D-16, D-34, D-38, D-39).
 *
 * ## Read-only is the point, not a limitation
 *
 * Approval told the ledger. There is no edit affordance here — not disabled, absent —
 * because the server refuses an edit with `document_approved` and an edit form that only
 * ever fails is worse than no form. The corrections are a credit note (a document in its
 * own right) and a void (a reversing journal, never a deletion).
 *
 * ## Voiding, and the refusal it earns
 *
 * The reversal takes its **own** date, because the document's period is usually closed by
 * the time anyone voids it: reopening a closed period restates figures already reported,
 * while a reversal in the current period leaves those statements intact and shows the
 * correction where it happened.
 *
 * A document with allocations against it is refused with `document_has_allocations`, and that is
 * the refusal this view exists to make actionable rather than merely legible. Voiding
 * reverses the journal while the allocation would remain, so a payment would read as fully
 * applied against a receivable that no longer exists and the subledger would disagree with
 * the control account by exactly the amount applied. The fix is to remove the applied payments first, so the
 * refusal is shown alongside `PaymentHistory`'s own "Remove from invoice" button on each row.
 *
 * ## Send (OB-131, Phase 1, S4)
 *
 * Invoices only — nothing about a credit note is ever mailed to a customer — and offered
 * whenever the invoice is not void; `sendInvoice` carries an optional `recipientEmail`
 * that overrides the invoiced contact's own address for that one send, so the dialog is
 * where that override is typed rather than a silent default. What this section itself
 * renders — the lines, the totals, the tax summary — *is* the preview: there is no second
 * "preview" endpoint in the delivery contract, so confirming the dialog is confirming
 * against what is already on screen. `sendInvoice`'s call goes through
 * `./delivery-client.ts`, a hand-typed mock of `POST /v1/invoices/{id}/send` — see that
 * file's header for why and for the one-line swap once the route is generated.
 *
 * ## `initialSend`
 *
 * The editor's Approve action, for an invoice, hands off here wanting the Send dialog
 * already open (`onApproved(approved, { openSend: true })`) — approving and then sending, offered
 * as two steps because the API only
 * offers Approve and Send separately. `initialSend` is read once into the `sending` state's
 * initializer, not watched with an effect: it names an intent for the document this view
 * mounted with, not a value to keep re-syncing against.
 */

export interface DocumentViewProps {
  readonly document: SalesDocument;
  readonly kind: SalesDocumentKind;
  readonly reference: SalesReferenceData;
  readonly onChanged: () => void;
  readonly onBack: () => void;
  readonly initialSend?: boolean;
}

function isCreditNote(document: SalesDocument, kind: SalesDocumentKind): document is CreditNote {
  return kind === 'credit_note';
}

export function DocumentView({
  document,
  kind,
  reference,
  onChanged,
  onBack,
  initialSend,
}: DocumentViewProps): ReactElement {
  const queryClient = useQueryClient();
  const toast = useToast();
  const isCompact = useIsCompact();
  const documentApi = apiFor(kind);
  const words = vocabularyFor(kind);
  const asOf = todayLocal();

  const [voiding, setVoiding] = useState(false);
  const [allocating, setAllocating] = useState(false);
  const [recording, setRecording] = useState(false);
  const [removing, setRemoving] = useState<Allocation | null>(null);
  const [voidDate, setVoidDate] = useState(() => todayLocal());
  const [voidMemo, setVoidMemo] = useState('');
  const [sending, setSending] = useState(
    () => initialSend === true && kind === 'invoice' && document.status !== 'void',
  );
  const [recipientOverride, setRecipientOverride] = useState('');
  const [delivery, setDelivery] = useState<InvoiceDelivery | null>(null);
  const [failure, setFailure] = useState<unknown>(null);

  const voidDocument = useMutation({
    mutationFn: async (variables: {
      readonly date: string;
      readonly memo: string | null;
      readonly idempotencyKey: string;
    }) =>
      documentApi.void(
        document.id,
        {
          date: variables.date,
          ...(variables.memo === null ? {} : { memo: variables.memo }),
        },
        variables.idempotencyKey,
      ),
  });

  const unapply = useMutation({
    mutationFn: async (variables: {
      readonly allocationId: string;
      readonly idempotencyKey: string;
    }) => deleteAllocation(variables.allocationId, variables.idempotencyKey),
  });

  const send = useMutation({
    mutationFn: async (variables: {
      readonly recipientEmail: string;
      readonly idempotencyKey: string;
    }) =>
      sendInvoice(
        document.id,
        // '' means "no override" — the contact's own email, per `sendInvoiceRequestSchema`
        // — and must not become `recipientEmail: ''` on the wire.
        variables.recipientEmail.trim() === ''
          ? {}
          : { recipientEmail: variables.recipientEmail.trim() },
        variables.idempotencyKey,
      ),
  });

  const presented = failure === null ? null : presentApiError(failure);
  const token = preconditionToken(failure);

  function refresh(): void {
    void queryClient.invalidateQueries({ queryKey: salesKeys.document(kind, document.id) });
    void queryClient.invalidateQueries({ queryKey: salesKeys.list(kind) });
    // The credit picker reads this customer's open invoices, and an allocation just
    // changed what is outstanding on one of them.
    void queryClient.invalidateQueries({ queryKey: salesKeys.openInvoices(document.contactId) });
    onChanged();
  }

  const contact = reference.contactsById.get(document.contactId);
  const customerName = contact?.displayName ?? null;
  const numberText =
    document.documentNumber === null ? words.singular : numberLabel(document.documentNumber);
  const isVoid = document.status === 'void';
  const canApplyCredit =
    isCreditNote(document, kind) && !isVoid && document.settlement.outstanding !== '0';
  const canRecordPayment = kind === 'invoice' && !isVoid && document.settlement.outstanding !== '0';
  const canSend = kind === 'invoice' && !isVoid;
  const overdue = isOverdue(document, asOf);
  // The send flow emails the invoice link and a PDF, which is exactly what a reminder is, so
  // an overdue invoice offers it under that name (DS-A2).
  const sendLabel = overdue ? 'Send reminder' : 'Send';
  const emailOnFile = contact?.email ?? null;

  async function confirmVoid(): Promise<void> {
    setFailure(null);
    try {
      await voidDocument.mutateAsync({
        date: voidDate === '' ? todayLocal() : voidDate,
        memo: voidMemo.trim() === '' ? null : voidMemo.trim(),
        /**
         * Minted per submission rather than held against the document, unlike Approve.
         * `voidInvoice` fingerprints the body, which carries this date and memo — so a
         * key reused after the user corrected the date would come back as an
         * `idempotency_key_conflict` instead of the retry they asked for.
         */
        idempotencyKey: newIdempotencyKey(),
      });
    } catch (error) {
      // The one refusal with a fix on this very page: close the dialog and show the
      // payments to remove. Any other failure stays inside the dialog (DS-F4).
      if (isAllocatedRefusal(error)) {
        setFailure(error);
        return;
      }
      throw error;
    }
    toast.success(`${words.singular} ${numberText} voided`);
    refresh();
  }

  async function confirmRemove(allocation: Allocation): Promise<void> {
    await unapply.mutateAsync({
      allocationId: allocation.id,
      idempotencyKey: newIdempotencyKey(),
    });
    toast.success(kind === 'invoice' ? 'Payment removed from invoice' : 'Credit removed');
    refresh();
  }

  async function handleSend(): Promise<void> {
    try {
      const result = await send.mutateAsync({
        recipientEmail: recipientOverride,
        // Minted per submission, `confirmVoid`'s reason: the body carries the recipient
        // override, so a key reused after the user corrected it would come back as an
        // `idempotency_key_conflict` instead of the retry they asked for.
        idempotencyKey: newIdempotencyKey(),
      });
      setDelivery(result);
      setSending(false);
      setRecipientOverride('');
      toast.success(
        result.status === 'sent' ? `Invoice sent to ${result.recipientEmail}` : 'Invoice not sent',
      );
    } catch {
      // Rendered by the dialog itself from `send.error` (DS-F4).
    }
  }

  const menuItems: ActionMenuItem[] = [
    // Print is a button on desktop; on a phone the bottom bar has no room for it.
    ...(isCompact
      ? [{ label: 'Print', onSelect: () => window.print() } satisfies ActionMenuItem]
      : []),
    ...(isVoid
      ? []
      : [
          {
            label: `Void ${words.singular.toLowerCase()}`,
            tone: 'danger',
            onSelect: () => setVoiding(true),
          } satisfies ActionMenuItem,
        ]),
  ];

  /**
   * Built once and handed to the header (`SalesDocumentHeader` renders it in the toolbar on
   * desktop and in the bottom bar on a phone), so a button is never wired up twice. DS-A2:
   * one primary, chosen by state — Record payment for an unpaid invoice, Apply to invoices
   * for a credit note with credit left. Void lives in the menu (DS-A3).
   */
  const actions: ReactNode = (
    <>
      {canApplyCredit && (
        <Button variant="primary" onClick={() => setAllocating(true)}>
          Apply to invoices
        </Button>
      )}

      {canRecordPayment && (
        <Button variant="primary" onClick={() => setRecording(true)}>
          Record payment
        </Button>
      )}

      {canSend && (
        <Button
          loading={send.isPending}
          onClick={() => {
            send.reset();
            setSending(true);
          }}
        >
          {sendLabel}
        </Button>
      )}

      {!isCompact && (
        <Button
          onClick={() => {
            window.print();
          }}
        >
          Print
        </Button>
      )}

      {menuItems.length > 0 && <ActionMenu items={menuItems} />}
    </>
  );

  const refusal =
    presented !== null ? (
      <Refusal error={failure}>
        {isAllocatedRefusal(failure) ? (
          <p className="text-sm text-text-muted">
            Remove the payments applied to this {words.singular.toLowerCase()}, then void it.
          </p>
        ) : token === 'document_not_approved' ? (
          <p className="text-sm text-text-muted">
            This {words.singular.toLowerCase()} was never posted, so there is nothing to void.
            Discard it instead.
          </p>
        ) : undefined}
      </Refusal>
    ) : null;

  const deliveryBanner =
    delivery === null ? null : (
      <div
        role="status"
        className={cx(
          'flex flex-col gap-1 rounded-lg border p-3',
          delivery.status === 'sent'
            ? 'border-success-border bg-success-soft'
            : 'border-danger-border bg-danger-soft',
        )}
      >
        <p className="text-sm font-semibold text-text">
          {delivery.status === 'sent' ? 'Sent' : 'Send failed'} to {delivery.recipientEmail}
        </p>
        <p className="text-sm text-text-muted">
          {formatTimestamp(delivery.sentAt)} ·{' '}
          <a
            href={delivery.publicUrl}
            target="_blank"
            rel="noreferrer"
            className="text-accent-text underline underline-offset-2 hover:no-underline"
          >
            Hosted invoice link
          </a>
        </p>
      </div>
    );

  const voidFieldId = useId();
  const voidDialog = (
    <ConfirmDialog
      open={voiding}
      onOpenChange={setVoiding}
      tone="danger"
      title={`Void ${words.singular.toLowerCase()} ${numberText} for ${formatMoney(document.totals.gross)}?`}
      confirmLabel={`Void ${words.singular.toLowerCase()}`}
      onConfirm={confirmVoid}
      consequence={
        <>
          This can’t be undone. The {words.singular.toLowerCase()} stays in your records marked Void
          and its number isn’t reused.
          {/* ConfirmDialog wraps its consequence in a paragraph, so the two fields are
              phrasing content (span/label/input) rather than Field blocks. */}
          <span className="mt-3 flex flex-col gap-3">
            <span className="flex flex-col gap-1">
              <label htmlFor={`${voidFieldId}-date`} className="text-sm font-medium text-text">
                Reversal date
              </label>
              <input
                id={`${voidFieldId}-date`}
                type="date"
                className={cx(CONTROL_CLASSES, 'md:w-48')}
                value={voidDate}
                onChange={(event) => {
                  setVoidDate(event.target.value);
                }}
              />
              <span className="text-sm text-text-subtle">Must fall in an open period.</span>
            </span>
            <span className="flex flex-col gap-1">
              <label htmlFor={`${voidFieldId}-reason`} className="text-sm font-medium text-text">
                Reason
              </label>
              <input
                id={`${voidFieldId}-reason`}
                type="text"
                className={CONTROL_CLASSES}
                value={voidMemo}
                placeholder="Saved with the reversal"
                onChange={(event) => {
                  setVoidMemo(event.target.value);
                }}
              />
            </span>
          </span>
        </>
      }
    />
  );

  const removeDialog = (
    <ConfirmDialog
      open={removing !== null}
      onOpenChange={(next) => {
        if (!next) setRemoving(null);
      }}
      tone="danger"
      title={
        kind === 'invoice'
          ? `Remove this payment from ${words.singular.toLowerCase()} ${numberText}?`
          : 'Remove this credit from the invoice?'
      }
      confirmLabel="Remove"
      onConfirm={async () => {
        if (removing !== null) await confirmRemove(removing);
      }}
      consequence={
        removing === null
          ? ''
          : kind === 'invoice'
            ? `Remove the ${formatMoney(removing.amount)} applied to ${words.singular.toLowerCase()} ${numberText}? It will show as owing again. The payment stays on the customer’s account.`
            : `Remove the ${formatMoney(removing.amount)} applied from ${words.singular.toLowerCase()} ${numberText}? The credit becomes available again and the invoice shows as owing.`
      }
    />
  );

  const emailMissing = emailOnFile === null && recipientOverride.trim() === '';
  const sendDialog = (
    <Dialog
      open={sending}
      onOpenChange={(next) => {
        if (!next) setSending(false);
      }}
    >
      <DialogContent
        title={overdue ? 'Send a reminder?' : 'Send this invoice?'}
        description="An email goes out with a link to the invoice and a PDF attached."
        error={send.error}
        footer={
          <>
            <Button onClick={() => setSending(false)}>Cancel</Button>
            <Button
              variant="primary"
              loading={send.isPending}
              disabled={emailMissing}
              onClick={() => {
                void handleSend();
              }}
            >
              {sendLabel}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          {emailOnFile !== null ? (
            <p className="text-base text-text">To: {emailOnFile}</p>
          ) : (
            <p className="text-base text-text-muted">
              {customerName ?? 'This customer'} has no email address on file. Enter one below.
            </p>
          )}

          <Field required={emailOnFile === null}>
            <FieldLabel>
              {emailOnFile === null ? 'Send to' : 'Send to a different address'}
            </FieldLabel>
            <TextInput
              type="email"
              value={recipientOverride}
              placeholder={emailOnFile ?? 'name@example.com'}
              onChange={(event) => {
                setRecipientOverride(event.target.value);
              }}
            />
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  );

  const allocateDialog = isCreditNote(document, kind) && (
    <AllocateDialog
      creditNote={document}
      open={allocating}
      onOpenChange={setAllocating}
      onApplied={refresh}
    />
  );

  const recordDialog = kind === 'invoice' && (
    <RecordPaymentDialog
      open={recording}
      onOpenChange={setRecording}
      // The dialog toasts "Payment recorded" itself; this only refreshes what is owed.
      onRecorded={refresh}
      initial={{
        direction: 'received',
        contactId: document.contactId,
        allocateTo: { documentId: document.id },
      }}
    />
  );

  const dialogs = (
    <>
      {voidDialog}
      {removeDialog}
      {sendDialog}
      {allocateDialog}
      {recordDialog}
    </>
  );

  const postedNote = isVoid
    ? lifecycleSummary('void', kind, words.outstandingLabel)
    : kind === 'invoice'
      ? 'Posted invoices can’t be edited. Issue a credit note or void it.'
      : 'Posted credit notes can’t be edited. Void it to reverse it.';

  return (
    <section
      className="flex flex-col gap-4"
      aria-label={`${words.singular} ${document.documentNumber ?? ''}`}
    >
      <SalesDocumentHeader
        kind={kind}
        document={document}
        customerName={customerName}
        asOf={asOf}
        actions={actions}
        onNavigateList={onBack}
      />

      {refusal}
      {deliveryBanner}

      {isCompact ? (
        <MobileDocumentView
          kind={kind}
          document={document}
          reference={reference}
          asOf={asOf}
          onRemoveAllocation={setRemoving}
        />
      ) : (
        <>
          <div className="flex flex-col gap-1 rounded-lg border border-border bg-surface p-4">
            <p className="text-sm font-medium text-text-muted">Customer</p>
            <p className="text-base font-medium text-text">
              {contact?.displayName ?? 'Unknown contact'}
            </p>
            <PostalAddress contact={contact} />
          </div>

          <ResponsiveTable aria-label={`${words.singular} lines`}>
            <table className="w-full border-collapse text-base">
              <caption className="sr-only">{words.singular} lines</caption>
              <thead>
                <tr className="text-left text-sm text-text-muted">
                  <th scope="col" className="p-1 font-medium">
                    Description
                  </th>
                  <th scope="col" className="p-1 text-right font-medium">
                    Quantity
                  </th>
                  <th scope="col" className="p-1 font-medium">
                    Account
                  </th>
                  <th scope="col" className="p-1 text-right font-medium">
                    Unit price
                  </th>
                  <th scope="col" className="p-1 text-right font-medium">
                    Line total
                  </th>
                </tr>
              </thead>
              <tbody>
                {document.lines.map((line) => (
                  <tr key={line.lineId} className="border-t border-border">
                    <td className="p-1 text-text">{line.description}</td>
                    <td className="p-1 text-right tabular-nums text-text-muted">{line.quantity}</td>
                    <td className="p-1 text-text-muted">
                      {reference.accountsById.get(line.accountId)?.name ?? '—'}
                    </td>
                    <td className="p-1 text-right font-mono tabular-nums text-text">
                      {formatMoney(line.unitAmount)}
                    </td>
                    <td className="p-1 text-right font-mono tabular-nums text-text">
                      {formatMoney(line.grossAmount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ResponsiveTable>

          {document.memo !== null && (
            <div className="flex flex-col gap-1 rounded-lg border border-border bg-surface p-4">
              <p className="text-sm font-medium text-text-muted">Notes and terms</p>
              <p className="whitespace-pre-wrap text-base text-text">{document.memo}</p>
            </div>
          )}

          <PaymentHistory
            kind={kind}
            allocations={document.allocations}
            settlement={document.settlement}
            totalGross={document.totals.gross}
            onUnapply={setRemoving}
          />
        </>
      )}

      <p className="text-sm text-text-muted">{postedNote}</p>

      {dialogs}
    </section>
  );
}
