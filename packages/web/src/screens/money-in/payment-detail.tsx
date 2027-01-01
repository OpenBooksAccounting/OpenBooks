import type { ReactElement } from 'react';
import { useState } from 'react';
import { Link } from 'react-router-dom';

import {
  ActionMenu,
  Button,
  ConfirmDialog,
  Dialog,
  DialogClose,
  DialogContent,
  ErrorBanner,
  Field,
  FieldLabel,
  Pill,
  ResponsiveTable,
  TextInput,
  formatMoney,
  useToast,
} from '../../components';
import { formatDate, todayLocal } from '../../lib/dates';
import { documentRoute } from '../../lib/routes';
import { AllocationEditor, AllocationRefusal, reduceToOutstanding } from './allocation-editor';
import type { AllocationDraft } from './allocation-editor';
import { Amount, isZeroAmount } from './amounts';
import { DateField } from './controls';
import type { Allocation, Payment } from './queries';
import {
  useAllocatePayment,
  useContactNames,
  useDeleteAllocation,
  useIntentKey,
  useMoneyAccountOptions,
  useOpenDocuments,
  usePayment,
  useVoidPayment,
} from './queries';

/**
 * One payment: what moved, what it has settled, and what is still credit for the contact
 * (OB-070, OB-270; ROADMAP D-34, D-37, D-39).
 *
 * ## Why a dialog, not a panel above the list (S-8)
 *
 * The earlier panel rendered above the filters, so on a long list opening a row put the
 * detail off-screen. A dialog renders where the user is and is addressable (`?payment=<id>`
 * on the list), which is what lets every row be a real link (DS-P2).
 *
 * ## The credit is presented as an asset, not as an unfinished task
 *
 * `settlement.outstanding` on a payment is how much of it is still available to apply. When
 * it is not zero the dialog leads with it in the accent role, not the warning one: D-37 makes
 * an unapplied payment a credit for the contact, and a nagging badge teaches people to invent
 * an allocation to make it go away.
 *
 * ## Un-applying is a delete and needs no reversal
 *
 * An allocation posts no journal, so removing one restates no statement; what changes is what
 * is outstanding, which is computed on read (D-34). It still confirms (DS-F3) and offers an
 * Undo, because it changes what a customer is shown as owing. Voiding is the other kind of
 * act: it posts a reversing journal and takes the allocations with it (D-16).
 */

export interface PaymentDetailProps {
  readonly paymentId: string;
  readonly onClose: () => void;
  /** For a list's own "Void" action, which would otherwise be two clicks into the panel. */
  readonly startVoiding?: boolean;
  /** The same for a list's "Apply". */
  readonly startApplying?: boolean;
}

export function PaymentDetail({
  paymentId,
  onClose,
  startVoiding = false,
  startApplying = false,
}: PaymentDetailProps): ReactElement {
  const payment = usePayment(paymentId);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {payment.isSuccess ? (
        <PaymentPanel
          payment={payment.data}
          startVoiding={startVoiding}
          startApplying={startApplying}
        />
      ) : (
        <DialogContent title="Payment">
          {payment.isPending && (
            <p role="status" className="text-text-subtle">
              Loading…
            </p>
          )}
          {payment.isError && (
            <ErrorBanner
              error={payment.error}
              onRetry={() => {
                void payment.refetch();
              }}
            />
          )}
        </DialogContent>
      )}
    </Dialog>
  );
}

function PaymentPanel({
  payment,
  startVoiding,
  startApplying,
}: {
  readonly payment: Payment;
  readonly startVoiding: boolean;
  readonly startApplying: boolean;
}): ReactElement {
  const contactNames = useContactNames();
  const accounts = useMoneyAccountOptions();
  const [applying, setApplying] = useState(startApplying && payment.status !== 'void');
  const [voiding, setVoiding] = useState(startVoiding && payment.status !== 'void');

  const contactName = contactNames.get(payment.contactId) ?? 'This contact';
  const account = accounts.find((candidate) => candidate.id === payment.accountId);
  const voided = payment.status === 'void';
  const credit = payment.settlement.outstanding;

  return (
    <DialogContent
      title={`${payment.direction === 'received' ? 'Received from' : 'Paid to'} ${contactName}`}
      description={
        <>
          <Amount value={payment.amount} /> on {formatDate(payment.date)}
          {account === undefined ? '' : ` through ${account.name}`}
          {payment.reference === null ? '' : ` · ${payment.reference}`}
        </>
      }
      footer={
        <>
          {!voided && (
            <div className="mr-auto">
              <ActionMenu
                items={[
                  {
                    label: 'Void payment…',
                    tone: 'danger',
                    onSelect: () => {
                      setVoiding(true);
                    },
                  },
                ]}
              />
            </div>
          )}
          <DialogClose asChild>
            <Button>Close</Button>
          </DialogClose>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {(voided || payment.memo !== null) && (
          <div className="flex flex-wrap items-center gap-2">
            {voided && <Pill tone="muted">Voided</Pill>}
            {payment.memo !== null && <p className="text-sm text-text-subtle">{payment.memo}</p>}
          </div>
        )}

        {voided ? (
          <p className="rounded-md border border-border bg-surface-sunken px-3 py-2 text-sm text-text-muted">
            This payment was voided. Anything it had been applied to is owed again.
          </p>
        ) : (
          <CreditUnapplied credit={credit} contactName={contactName} />
        )}

        <AllocationList
          payment={payment}
          contactName={contactName}
          allocations={payment.allocations}
          disabled={voided}
        />

        {!voided && (
          <ApplySection
            payment={payment}
            open={applying}
            onOpenChange={setApplying}
            credit={credit}
            contactName={contactName}
          />
        )}
      </div>

      <VoidPaymentDialog
        payment={payment}
        contactName={contactName}
        open={voiding}
        onOpenChange={setVoiding}
      />
    </DialogContent>
  );
}

/**
 * D-37, in the one place a user meets it. Zero is stated too: "fully applied" is information,
 * and an absent line is indistinguishable from one that failed to render.
 */
function CreditUnapplied({
  credit,
  contactName,
}: {
  readonly credit: string;
  readonly contactName: string;
}): ReactElement {
  if (isZeroAmount(credit)) {
    return (
      <p className="rounded-md border border-border bg-surface-sunken px-3 py-2 text-sm text-text-muted">
        Fully applied.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-1 rounded-lg border border-border bg-accent-soft p-3">
      <p className="text-sm font-semibold text-text">
        <Amount value={credit} /> unapplied
      </p>
      <p className="text-sm text-text-muted">
        Kept as credit for {contactName}. You can apply it to their documents whenever you like.
      </p>
    </div>
  );
}

function documentLabel(allocation: Allocation): string {
  return (
    allocation.targetNumber ??
    (allocation.targetType === 'invoice' ? 'Invoice (no number)' : 'Bill (no number)')
  );
}

function AllocationList({
  payment,
  contactName,
  allocations,
  disabled,
}: {
  readonly payment: Payment;
  readonly contactName: string;
  readonly allocations: readonly Allocation[];
  readonly disabled: boolean;
}): ReactElement {
  const unapply = useDeleteAllocation();
  const allocate = useAllocatePayment();
  const intentKey = useIntentKey();
  const toast = useToast();
  const [removing, setRemoving] = useState<Allocation | null>(null);

  if (allocations.length === 0) {
    return <p className="text-sm text-text-muted">Nothing has been applied yet.</p>;
  }

  const noun = payment.direction === 'received' ? 'invoice' : 'bill';

  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-md font-semibold text-text">Applied to</h3>
      <ResponsiveTable>
        <table className="w-full border-collapse text-base">
          <caption className="sr-only">What this payment has been applied to</caption>
          <thead>
            <tr className="border-b border-border text-left text-sm text-text-muted">
              <th scope="col" className="py-1 pr-3 font-medium">
                Document
              </th>
              <th scope="col" className="py-1 pr-3 font-medium">
                Applied on
              </th>
              <th scope="col" className="py-1 pr-3 text-right font-medium">
                Amount
              </th>
              <th scope="col" className="py-1 font-medium">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {allocations.map((allocation) => (
              <tr key={allocation.id} className="border-b border-border">
                <td className="py-1 pr-3 text-sm">
                  <Link
                    to={documentRoute(allocation.targetType, allocation.targetId)}
                    className="text-accent-text hover:underline"
                  >
                    {documentLabel(allocation)}
                  </Link>
                </td>
                {/* The allocation's own date, not the payment's: reports as of a date count
                    only the allocations dated on or before it (D-40). */}
                <td className="py-1 pr-3 text-sm text-text-muted">{formatDate(allocation.date)}</td>
                <td className="py-1 pr-3 text-right">
                  <Amount value={allocation.amount} />
                </td>
                <td className="py-1 text-right">
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={disabled}
                    aria-label={`Remove from ${documentLabel(allocation)}`}
                    onClick={() => {
                      setRemoving(allocation);
                    }}
                  >
                    Remove
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ResponsiveTable>

      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => {
          if (!open) setRemoving(null);
        }}
        title={`Remove from ${noun}`}
        confirmLabel="Remove"
        consequence={
          removing === null
            ? ''
            : `This takes ${formatMoney(removing.amount)} off ${documentLabel(removing)} and keeps it as credit for ${contactName}. The ${noun} will owe that amount again.`
        }
        onConfirm={async () => {
          if (removing === null) return;
          const target = removing;
          await unapply.mutateAsync({
            allocationId: target.id,
            idempotencyKey: intentKey(`unapply:${target.id}`),
          });
          toast.success(`Removed from ${documentLabel(target)}`, {
            undo: {
              run: async () => {
                const restored = [
                  {
                    targetType: target.targetType,
                    targetId: target.targetId,
                    amount: target.amount,
                  },
                ];
                await allocate.mutateAsync({
                  paymentId: payment.id,
                  date: target.date,
                  allocations: restored,
                  idempotencyKey: intentKey(`reapply:${target.id}`),
                });
              },
            },
          });
        }}
      />
    </div>
  );
}

function ApplySection({
  payment,
  open,
  onOpenChange,
  credit,
  contactName,
}: {
  readonly payment: Payment;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly credit: string;
  readonly contactName: string;
}): ReactElement {
  const [drafts, setDrafts] = useState<readonly AllocationDraft[]>([]);
  const [date, setDate] = useState(payment.date);
  const openDocuments = useOpenDocuments(payment.direction, open ? payment.contactId : null);
  const allocate = useAllocatePayment();
  const intentKey = useIntentKey();
  const toast = useToast();

  const documents = openDocuments.data ?? [];

  if (!open) {
    return (
      <div>
        <Button
          disabled={isZeroAmount(credit)}
          onClick={() => {
            onOpenChange(true);
          }}
        >
          Apply to documents
        </Button>
      </div>
    );
  }

  function submit(): void {
    if (drafts.length === 0) return;

    const allocations = drafts.map((draft) => {
      const document = documents.find((candidate) => candidate.id === draft.documentId);
      return {
        targetType:
          document?.targetType ??
          (payment.direction === 'received' ? ('invoice' as const) : ('bill' as const)),
        targetId: draft.documentId,
        amount: draft.amount,
      };
    });

    allocate.mutate(
      {
        paymentId: payment.id,
        date,
        allocations,
        idempotencyKey: intentKey(`allocate:${payment.id}:${JSON.stringify(allocations)}:${date}`),
      },
      {
        onSuccess: () => {
          toast.success('Payment applied');
          setDrafts([]);
          onOpenChange(false);
        },
      },
    );
  }

  return (
    <div className="flex flex-col gap-3 rounded-md border border-border p-3">
      <h3 className="text-md font-semibold text-text">Apply to documents</h3>

      {allocate.isError && (
        <AllocationRefusal
          error={allocate.error}
          drafts={drafts}
          documents={documents}
          available={credit}
          onReduceToOutstanding={() => {
            setDrafts(reduceToOutstanding(drafts, documents));
            allocate.reset();
          }}
          onDismiss={() => {
            allocate.reset();
          }}
        />
      )}

      {openDocuments.isPending && <p className="text-sm text-text-muted">Loading…</p>}
      {openDocuments.isError && <ErrorBanner error={openDocuments.error} />}

      {openDocuments.isSuccess && (
        <>
          <AllocationEditor
            documents={documents}
            drafts={drafts}
            onChange={setDrafts}
            available={credit}
            isPending={allocate.isPending}
            emptyMessage={`${contactName} has nothing open, so the credit stays with them.`}
            asOfDate={date}
            creditFor={contactName}
          />

          <DateField
            label="Applies from"
            value={date}
            className="w-44"
            hint="Reports as of an earlier date will not include it."
            onChange={setDate}
          />

          <div className="flex justify-end gap-2">
            <Button
              disabled={allocate.isPending}
              onClick={() => {
                setDrafts([]);
                onOpenChange(false);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={allocate.isPending}
              disabled={drafts.length === 0}
              onClick={submit}
            >
              Apply
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

/**
 * Voiding posts a reversing journal and never deletes (D-16). The user chooses the reversal
 * date: the payment's own period may be closed, or the reversal may belong in the original
 * period, so defaulting to today without asking would be a silent choice. Built on `Dialog`
 * (confirm shape, error inside) because `ConfirmDialog` has no slot for fields.
 */
function VoidPaymentDialog({
  payment,
  contactName,
  open,
  onOpenChange,
}: {
  readonly payment: Payment;
  readonly contactName: string;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}): ReactElement {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && (
        <VoidPaymentForm payment={payment} contactName={contactName} onDone={onOpenChange} />
      )}
    </Dialog>
  );
}

function VoidPaymentForm({
  payment,
  contactName,
  onDone,
}: {
  readonly payment: Payment;
  readonly contactName: string;
  readonly onDone: (open: boolean) => void;
}): ReactElement {
  const [date, setDate] = useState(todayLocal);
  const [memo, setMemo] = useState('');
  const voidPayment = useVoidPayment();
  const intentKey = useIntentKey();
  const toast = useToast();
  const count = payment.allocations.length;
  // Not in `payment.allocations`, which holds only what the cash itself settled.
  const issuedWith =
    payment.direction === 'made'
      ? ' Any discount or vendor credit issued with it is undone too.'
      : ' Any credit note used with it can be used again.';

  function submit(): void {
    const body = { date, memo: memo.trim() === '' ? null : memo.trim() };
    voidPayment.mutate(
      {
        paymentId: payment.id,
        body,
        idempotencyKey: intentKey(`void:${payment.id}:${JSON.stringify(body)}`),
      },
      {
        onSuccess: () => {
          toast.success('Payment voided');
          onDone(false);
        },
      },
    );
  }

  return (
    <DialogContent
      title={`Void the ${formatMoney(payment.amount)} payment ${
        payment.direction === 'received' ? 'from' : 'to'
      } ${contactName}`}
      description={
        count === 0
          ? `This reverses the payment.${issuedWith}`
          : `This reverses the payment and removes the ${count === 1 ? 'amount' : `${count} amounts`} applied from it, so those documents are owed again.${issuedWith}`
      }
      error={voidPayment.isError ? voidPayment.error : null}
      footer={
        <>
          <DialogClose asChild>
            <Button disabled={voidPayment.isPending}>Cancel</Button>
          </DialogClose>
          <Button
            variant="danger"
            loading={voidPayment.isPending}
            disabled={date === ''}
            onClick={submit}
          >
            Void payment
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <DateField
          label="Reversal date"
          required
          value={date}
          hint="Must fall in an open period."
          onChange={setDate}
        />
        <Field>
          <FieldLabel>Memo</FieldLabel>
          <TextInput
            value={memo}
            autoComplete="off"
            onChange={(event) => {
              setMemo(event.target.value);
            }}
          />
        </Field>
      </div>
    </DialogContent>
  );
}
