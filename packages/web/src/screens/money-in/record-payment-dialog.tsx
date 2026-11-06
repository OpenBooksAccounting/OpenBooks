import { useQueryClient } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { useId, useMemo, useState } from 'react';

import { presentApiError } from '../../api';
import { ContactFormDialog } from '../contacts/contact-form';
import {
  Button,
  Combobox,
  Dialog,
  DialogClose,
  DialogContent,
  ErrorBanner,
  Field,
  FieldLabel,
  MoneyInput,
  Select,
  TextInput,
  useToast,
} from '../../components';
import { todayLocal } from '../../lib/dates';
import { AllocationEditor, AllocationRefusal, draftFor } from './allocation-editor';
import type { AllocationDraft } from './allocation-editor';
import { isPositiveAmount } from './amounts';
import { DateField } from './controls';
import type { CreatePaymentRequest, OpenDocument, PaymentDirection } from './queries';
import {
  moneyInKeys,
  useContactOptions,
  useIntentKey,
  useMoneyAccountOptions,
  useOpenDocuments,
  useRecordPayment,
} from './queries';

/**
 * Recording a payment (OB-070, OB-270; ROADMAP D-37, D-UX-11).
 *
 * A payment is money that moved; an allocation is a separate statement about what it
 * settles, and the two need not match (D-37). Nothing here requires an invoice, and what is
 * left over is credit for the contact, never an error.
 *
 * ## The apply section is open, not optional (D-UX-11)
 *
 * Once a contact is chosen their open documents are listed and, up to the amount entered,
 * ticked oldest-first. Opened from an invoice or bill (`initial.allocateTo`) that one
 * document comes first and the amount is pre-filled to what it still owes. Untick a row, or
 * type a different amount, and the rest follows; any remainder is stated as credit.
 *
 * Applying happens in the same `POST /v1/payments` as recording, so the payment and what it
 * settles succeed or fail together: no window with the money recorded and unapplied.
 */

/**
 * The contract other screens open this dialog with (D-UX-11). `direction` is fixed by the
 * caller; `contactId` pre-selects the contact; `allocateTo` pre-selects one of that
 * contact's open documents for its outstanding amount and pre-fills the amount field.
 * Passing `allocateTo` or `contactId` hides the Direction field, since the caller has
 * already decided which side of the books this is.
 */
export interface RecordPaymentInitial {
  readonly direction: PaymentDirection;
  readonly contactId?: string;
  readonly allocateTo?: { readonly documentId: string };
}

export interface RecordPaymentDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** The recorded payment's id, so the screen can open it and show the credit it created. */
  readonly onRecorded: (paymentId: string) => void;
  readonly initial?: RecordPaymentInitial;
}

const DIRECTION_OPTIONS = [
  { value: 'received', label: 'Received (from a customer)' },
  { value: 'made', label: 'Made (to a vendor)' },
];

interface FormValues {
  direction: PaymentDirection;
  contactId: string | null;
  date: string;
  accountId: string | null;
  reference: string;
  memo: string;
}

export function RecordPaymentDialog({
  open,
  onOpenChange,
  onRecorded,
  initial,
}: RecordPaymentDialogProps): ReactElement {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Mounted only while open, so a second "Record payment" starts from an empty form
          rather than from whatever the last one was abandoned holding. */}
      {open && (
        <RecordPaymentForm
          initial={initial}
          onRecorded={(paymentId) => {
            onOpenChange(false);
            onRecorded(paymentId);
          }}
        />
      )}
    </Dialog>
  );
}

/**
 * Oldest first by due date, then issue date; the document the caller asked for goes first
 * so the money reaches it before anything older.
 */
function inApplyOrder(
  documents: readonly OpenDocument[],
  firstId: string | undefined,
): readonly OpenDocument[] {
  return [...documents].sort((a, b) => {
    if (a.id === firstId) return -1;
    if (b.id === firstId) return 1;
    return (
      a.dueDate.localeCompare(b.dueDate) ||
      a.issueDate.localeCompare(b.issueDate) ||
      a.number.localeCompare(b.number)
    );
  });
}

/**
 * What the form applies, derived from the amount, the open documents, which ones the user
 * unticked and which amounts they typed. Derived rather than stored so changing the amount
 * re-spreads it without an effect, and so an untouched form is always "oldest first, up to
 * the amount".
 */
function deriveDrafts(
  ordered: readonly OpenDocument[],
  amount: string | null,
  excluded: ReadonlySet<string>,
  overrides: Readonly<Record<string, string>>,
): readonly AllocationDraft[] {
  let remaining = amount === null ? 0n : BigInt(amount);
  const drafts: AllocationDraft[] = [];

  for (const document of ordered) {
    if (excluded.has(document.id)) continue;

    const typed = overrides[document.id];
    if (typed !== undefined) {
      drafts.push({ documentId: document.id, amount: typed });
      remaining = remaining > BigInt(typed) ? remaining - BigInt(typed) : 0n;
      continue;
    }

    if (remaining <= 0n) continue;
    const owed = BigInt(document.outstanding);
    const take = owed < remaining ? owed : remaining;
    if (take <= 0n) continue;
    drafts.push({ documentId: document.id, amount: take.toString() });
    remaining -= take;
  }

  return drafts;
}

function RecordPaymentForm({
  initial,
  onRecorded,
}: {
  readonly initial: RecordPaymentInitial | undefined;
  readonly onRecorded: (paymentId: string) => void;
}): ReactElement {
  const formId = useId();
  const toast = useToast();
  const [values, setValues] = useState<FormValues>({
    direction: initial?.direction ?? 'received',
    contactId: initial?.contactId ?? null,
    date: todayLocal(),
    accountId: null,
    reference: '',
    memo: '',
  });
  // `undefined` means the user has not touched the amount, so a pre-selected document's
  // outstanding amount shows through; `null` is a field they emptied.
  const [typedAmount, setTypedAmount] = useState<string | null | undefined>(undefined);
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());
  const [overrides, setOverrides] = useState<Readonly<Record<string, string>>>({});
  // Inline contact creation from the picker: the typed name, or null when the form is shut.
  const [newContactName, setNewContactName] = useState<string | null>(null);

  const queryClient = useQueryClient();
  const contacts = useContactOptions();
  const accounts = useMoneyAccountOptions();
  const openDocuments = useOpenDocuments(values.direction, values.contactId);
  const record = useRecordPayment();
  const intentKey = useIntentKey();

  const received = values.direction === 'received';
  const party = received ? 'customer' : 'vendor';
  const documentNoun = received ? 'invoices' : 'bills';
  const lockDirection = initial?.allocateTo !== undefined || initial?.contactId !== undefined;
  const allocateToId = initial?.allocateTo?.documentId;

  const documents = useMemo(() => openDocuments.data ?? [], [openDocuments.data]);
  const ordered = useMemo(() => inApplyOrder(documents, allocateToId), [documents, allocateToId]);
  const target =
    allocateToId === undefined
      ? undefined
      : documents.find((candidate) => candidate.id === allocateToId);
  const amount = typedAmount !== undefined ? typedAmount : (target?.outstanding ?? null);
  const drafts = useMemo(
    () => deriveDrafts(ordered, amount, excluded, overrides),
    [ordered, amount, excluded, overrides],
  );

  const contactName =
    contacts.find((contact) => contact.id === values.contactId)?.displayName ?? 'this contact';
  const fieldErrors = presentApiError(record.error).fieldErrors;
  const complete =
    values.contactId !== null &&
    values.accountId !== null &&
    amount !== null &&
    isPositiveAmount(amount) &&
    values.date !== '';

  function set<K extends keyof FormValues>(field: K, value: FormValues[K]): void {
    setValues((current) => ({ ...current, [field]: value }));
  }

  function resetApplication(): void {
    setExcluded(new Set());
    setOverrides({});
  }

  /** Turns the editor's new draft list into the untick/typed-amount model it derives from. */
  function applyEditorChange(next: readonly AllocationDraft[]): void {
    const nextExcluded = new Set(excluded);
    const nextOverrides = { ...overrides };

    for (const document of documents) {
      const before = draftFor(drafts, document.id);
      const after = draftFor(next, document.id);
      if (before !== undefined && after === undefined) {
        nextExcluded.add(document.id);
        delete nextOverrides[document.id];
      } else if (after !== undefined && after.amount !== before?.amount) {
        nextExcluded.delete(document.id);
        nextOverrides[document.id] = after.amount;
      }
    }

    setExcluded(nextExcluded);
    setOverrides(nextOverrides);
  }

  function body(): CreatePaymentRequest | null {
    const { contactId, accountId } = values;
    if (contactId === null || accountId === null || amount === null) return null;

    return {
      direction: values.direction,
      contactId,
      accountId,
      date: values.date,
      amount,
      reference: values.reference.trim() === '' ? null : values.reference.trim(),
      memo: values.memo.trim() === '' ? null : values.memo.trim(),
      // Absent rather than empty when nothing is applied: `[]` and "no allocations" are the
      // same request, and the shorter one says what happened.
      ...(drafts.length > 0
        ? {
            allocations: drafts.map((draft) => {
              const document = documents.find((candidate) => candidate.id === draft.documentId);
              return {
                targetType: document?.targetType ?? (received ? 'invoice' : 'bill'),
                targetId: draft.documentId,
                amount: draft.amount,
              };
            }),
          }
        : {}),
    };
  }

  function submit(): void {
    const request = body();
    if (request === null) return;

    record.mutate(
      { ...request, idempotencyKey: intentKey(JSON.stringify(request)) },
      {
        onSuccess: (payment) => {
          toast.success('Payment recorded');
          onRecorded(payment.id);
        },
      },
    );
  }

  const showRefusal = record.isError && drafts.length > 0;

  return (
    <DialogContent
      title="Record a payment"
      description={received ? 'Money you received from a customer.' : 'Money you paid to a vendor.'}
      error={record.isError && !showRefusal ? record.error : null}
      footer={
        <>
          {!complete && (
            <p className="mr-auto self-center text-sm text-text-muted">
              Choose a {party}, an account and an amount to continue.
            </p>
          )}
          <DialogClose asChild>
            <Button disabled={record.isPending}>Cancel</Button>
          </DialogClose>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            loading={record.isPending}
            disabled={!complete}
          >
            Record payment
          </Button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        {showRefusal && (
          <AllocationRefusal
            error={record.error}
            drafts={drafts}
            documents={documents}
            available={amount ?? '0'}
            onReduceToOutstanding={() => {
              applyEditorChange(
                drafts.map((draft) => {
                  const document = documents.find((candidate) => candidate.id === draft.documentId);
                  return document !== undefined &&
                    BigInt(draft.amount) > BigInt(document.outstanding)
                    ? { documentId: draft.documentId, amount: document.outstanding }
                    : draft;
                }),
              );
              record.reset();
            }}
            onDismiss={() => {
              record.reset();
            }}
          />
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {!lockDirection && (
            <Field className="sm:col-span-2">
              <FieldLabel>Direction</FieldLabel>
              <Select
                value={values.direction}
                options={DIRECTION_OPTIONS}
                onValueChange={(value) => {
                  set('direction', value === 'made' ? 'made' : 'received');
                  set('contactId', null);
                  resetApplication();
                }}
              />
            </Field>
          )}

          <Field required error={fieldErrors['contactId']} className="sm:col-span-2">
            <FieldLabel>{received ? 'Customer' : 'Vendor'}</FieldLabel>
            <Combobox
              value={values.contactId}
              options={contacts.map((contact) => ({
                value: contact.id,
                label: contact.displayName,
                ...(contact.code === null ? {} : { detail: contact.code }),
              }))}
              placeholder={`Search ${party}s…`}
              onValueChange={(contactId) => {
                set('contactId', contactId);
                resetApplication();
              }}
              onCreate={{
                label: (q) => (q.trim() === '' ? `New ${party}` : `Create "${q.trim()}"`),
                onSelect: (q) => {
                  setNewContactName(q.trim());
                },
              }}
            />
          </Field>

          <DateField
            label="Date"
            required
            value={values.date}
            hint={received ? 'The day the money arrived.' : 'The day the money left.'}
            error={fieldErrors['date']}
            onChange={(date) => {
              set('date', date);
            }}
          />

          <Field required error={fieldErrors['amount']}>
            <FieldLabel>Amount</FieldLabel>
            <MoneyInput
              value={amount}
              onValueChange={(next) => {
                setTypedAmount(next);
              }}
            />
          </Field>

          <Field
            required
            error={fieldErrors['accountId']}
            hint="The bank or cash account it went through."
          >
            <FieldLabel>Account</FieldLabel>
            <Combobox
              value={values.accountId}
              options={accounts.map((account) => ({
                value: account.id,
                label: account.name,
                detail: account.code,
              }))}
              placeholder="Search accounts…"
              onValueChange={(accountId) => {
                set('accountId', accountId);
              }}
            />
          </Field>

          <Field error={fieldErrors['reference']} hint="A check number or bank reference.">
            <FieldLabel>Reference</FieldLabel>
            <TextInput
              value={values.reference}
              autoComplete="off"
              onChange={(event) => {
                set('reference', event.target.value);
              }}
            />
          </Field>

          <Field error={fieldErrors['memo']} className="sm:col-span-2">
            <FieldLabel>Memo</FieldLabel>
            <TextInput
              value={values.memo}
              autoComplete="off"
              onChange={(event) => {
                set('memo', event.target.value);
              }}
            />
          </Field>
        </div>

        <fieldset className="flex flex-col gap-2 rounded-md border border-border p-3">
          <legend className="px-1 text-sm font-medium text-text">Apply to {documentNoun}</legend>

          {values.contactId === null && (
            <p className="text-sm text-text-muted">
              Choose a {party} to see their open {documentNoun}.
            </p>
          )}

          {values.contactId !== null && openDocuments.isPending && (
            <p className="text-sm text-text-muted">Loading open {documentNoun}…</p>
          )}

          {values.contactId !== null && openDocuments.isError && (
            <ErrorBanner error={openDocuments.error} />
          )}

          {values.contactId !== null && openDocuments.isSuccess && (
            <AllocationEditor
              documents={ordered}
              drafts={drafts}
              onChange={applyEditorChange}
              available={amount ?? '0'}
              isPending={record.isPending}
              emptyMessage={`${contactName} has no open ${documentNoun}. The whole payment will be kept as credit.`}
              asOfDate={values.date}
              creditFor={contactName}
            />
          )}
        </fieldset>
      </form>

      {/* Inline contact creation: seeded with the typed name and pre-marked by the side the
          money is on; on success the money-in contacts list is refetched (its own query key,
          which useCreateContact's `['contacts']` invalidation does not reach) and selected. */}
      <ContactFormDialog
        contact={null}
        open={newContactName !== null}
        onOpenChange={(next) => {
          if (!next) setNewContactName(null);
        }}
        initialDisplayName={newContactName ?? ''}
        initialIsCustomer={received}
        initialIsVendor={!received}
        onCreated={(created) => {
          void queryClient.invalidateQueries({ queryKey: moneyInKeys.contacts });
          set('contactId', created.id);
          resetApplication();
        }}
      />
    </DialogContent>
  );
}
