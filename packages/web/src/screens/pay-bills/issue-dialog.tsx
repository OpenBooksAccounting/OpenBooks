import type { ReactElement } from 'react';
import { useId, useState } from 'react';

import { presentApiError } from '../../api';
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  ErrorBanner,
  Field,
  FieldLabel,
  TextInput,
  formatMoney,
  useToast,
} from '../../components';
import { todayLocal } from '../../lib/dates';
import type { BankAccount, IssueOutcome, PendingPayment } from './queries';
import {
  bankAccountName,
  issueFailureMessage,
  railLabel,
  useIntentKey,
  useIssuePendingPayment,
} from './queries';

/**
 * Issuing one pending payment (D-65, D-109, D-110).
 *
 * `issuePendingPayment` **resolves** with `IssueOutcome` on a rail failure — `status:
 * 'failed'` is a normal, non-throwing answer (a bad ACH detail, an inactive bank account) —
 * so this dialog does not read `.isError` to decide what to show; it reads the outcome's own
 * `status`. `.isError` still covers the transport/refusal cases `unwrap` throws on: a 404 for
 * a payment that no longer exists, a permission failure, an already-issued payment.
 */
export interface IssueDialogProps {
  readonly payment: PendingPayment | null;
  /** Active bank accounts, to name the one the money leaves from (P-7). */
  readonly bankAccounts: readonly BankAccount[];
  readonly onOpenChange: (open: boolean) => void;
}

export function IssueDialog({
  payment,
  bankAccounts,
  onOpenChange,
}: IssueDialogProps): ReactElement {
  return (
    <Dialog open={payment !== null} onOpenChange={onOpenChange}>
      {payment !== null && (
        <IssueDialogContent
          key={payment.id}
          payment={payment}
          bankAccounts={bankAccounts}
          onOpenChange={onOpenChange}
        />
      )}
    </Dialog>
  );
}

function IssueDialogContent({
  payment,
  bankAccounts,
  onOpenChange,
}: {
  readonly payment: PendingPayment;
  readonly bankAccounts: readonly BankAccount[];
  readonly onOpenChange: (open: boolean) => void;
}): ReactElement {
  const formId = useId();
  const [date, setDate] = useState(() => todayLocal());
  const [reference, setReference] = useState('');
  const [outcome, setOutcome] = useState<IssueOutcome | null>(null);

  const issue = useIssuePendingPayment();
  const intentKey = useIntentKey();
  const toast = useToast();
  const fieldErrors = presentApiError(issue.error).fieldErrors;

  if (outcome !== null) {
    return (
      <DialogContent
        title={outcome.status === 'issued' ? 'Payment issued' : "The payment wasn't issued"}
        footer={
          outcome.status === 'issued' ? (
            <Button
              variant="primary"
              onClick={() => {
                onOpenChange(false);
              }}
            >
              Done
            </Button>
          ) : (
            <>
              <DialogClose asChild>
                <Button>Close</Button>
              </DialogClose>
              <Button
                variant="primary"
                onClick={() => {
                  setOutcome(null);
                }}
              >
                Try again
              </Button>
            </>
          )
        }
      >
        {outcome.status === 'issued' ? (
          <p className="text-text-muted">
            {payment.vendorName} —{' '}
            {outcome.checkNumber !== null ? (
              <>
                check number <span className="font-semibold text-text">{outcome.checkNumber}</span>
              </>
            ) : (
              `sent for payment by ${railLabel(payment.rail)}.`
            )}
          </p>
        ) : (
          <p role="alert" className="text-danger-text">
            {issueFailureMessage(outcome.error)}
          </p>
        )}
      </DialogContent>
    );
  }

  return (
    <DialogContent
      title={`Issue the payment to ${payment.vendorName}`}
      description={`Pay ${formatMoney(payment.totalAmount)} to ${payment.vendorName} from ${bankAccountName(bankAccounts, payment.bankAccountId) ?? 'the bank account'} by ${payment.rail === 'check' ? 'check' : railLabel(payment.rail)}. This settles ${payment.intents.length} ${payment.intents.length === 1 ? 'bill' : 'bills'}.`}
      footer={
        <>
          <DialogClose asChild>
            <Button disabled={issue.isPending}>Cancel</Button>
          </DialogClose>
          <Button type="submit" form={formId} variant="primary" loading={issue.isPending}>
            Issue payment
          </Button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          const body = {
            date,
            ...(reference.trim() === '' ? {} : { reference: reference.trim() }),
          };
          issue.mutate(
            {
              pendingPaymentId: payment.id,
              body,
              idempotencyKey: intentKey(`issue:${payment.id}:${JSON.stringify(body)}`),
            },
            {
              onSuccess: (result) => {
                if (result.status === 'issued') {
                  toast.success(
                    result.checkNumber !== null
                      ? `Payment issued (check #${result.checkNumber})`
                      : 'Payment issued',
                  );
                }
                setOutcome(result);
              },
            },
          );
        }}
      >
        {issue.isError && <ErrorBanner error={issue.error} />}

        <Field required error={fieldErrors['date']} hint="Must be in an open period.">
          <FieldLabel>Payment date</FieldLabel>
          <TextInput
            type="date"
            value={date}
            disabled={issue.isPending}
            onChange={(event) => {
              setDate(event.target.value);
            }}
          />
        </Field>

        {payment.rail !== 'check' && (
          <Field error={fieldErrors['reference']} hint="Confirmation number, if you have one.">
            <FieldLabel>Reference</FieldLabel>
            <TextInput
              value={reference}
              autoComplete="off"
              disabled={issue.isPending}
              onChange={(event) => {
                setReference(event.target.value);
              }}
            />
          </Field>
        )}
      </form>
    </DialogContent>
  );
}
