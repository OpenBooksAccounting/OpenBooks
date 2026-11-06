import type { ReactElement } from 'react';
import { useId, useState } from 'react';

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
import { sumMinorUnits } from './amounts';
import type { BankAccount, IssueResult, PendingPayment } from './queries';
import {
  bankAccountName,
  issueFailureMessage,
  useIntentKey,
  useIssuePendingPayments,
} from './queries';

/**
 * Issuing several pending payments at once, `POST /v1/disbursements/issue` (G2/D-63).
 *
 * Atomic per payment, not per run: one bad ACH detail leaves the rest issued and reports
 * that one `failed` in the returned `IssueResult`. So — like `issue-dialog.tsx`'s single
 * form — this never treats a partial failure as `.isError`; it renders every outcome the
 * batch returned, success and failure side by side, keyed back to the vendor names the
 * caller already had.
 */
export interface BatchIssueDialogProps {
  readonly payments: readonly PendingPayment[];
  readonly bankAccounts: readonly BankAccount[];
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}

export function BatchIssueDialog({
  payments,
  bankAccounts,
  open,
  onOpenChange,
}: BatchIssueDialogProps): ReactElement {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && (
        <BatchIssueDialogContent
          payments={payments}
          bankAccounts={bankAccounts}
          onOpenChange={onOpenChange}
        />
      )}
    </Dialog>
  );
}

/** "Operating account", "Operating account and Payroll", or "3 bank accounts". */
function sourceAccounts(
  payments: readonly PendingPayment[],
  bankAccounts: readonly BankAccount[],
): string {
  const ids = [...new Set(payments.map((payment) => payment.bankAccountId))];
  const names = ids.map((id) => bankAccountName(bankAccounts, id));
  if (ids.length === 1) return names[0] ?? 'the bank account';
  if (ids.length === 2 && names.every((name) => name !== null)) return names.join(' and ');
  return `${ids.length} bank accounts`;
}

function BatchIssueDialogContent({
  payments,
  bankAccounts,
  onOpenChange,
}: {
  readonly payments: readonly PendingPayment[];
  readonly bankAccounts: readonly BankAccount[];
  readonly onOpenChange: (open: boolean) => void;
}): ReactElement {
  const formId = useId();
  const [date, setDate] = useState(() => todayLocal());
  const [result, setResult] = useState<IssueResult | null>(null);

  const toast = useToast();
  const issue = useIssuePendingPayments();
  const intentKey = useIntentKey();

  const vendorCount = new Set(payments.map((payment) => payment.contactId)).size;
  const total = sumMinorUnits(payments.map((payment) => payment.totalAmount));

  const vendorNameOf = (pendingPaymentId: string): string =>
    payments.find((payment) => payment.id === pendingPaymentId)?.vendorName ?? pendingPaymentId;

  if (result !== null) {
    const issuedCount = result.outcomes.filter((outcome) => outcome.status === 'issued').length;

    return (
      <DialogContent
        title={`${issuedCount} of ${result.outcomes.length} issued`}
        footer={
          <Button
            variant="primary"
            onClick={() => {
              onOpenChange(false);
            }}
          >
            Done
          </Button>
        }
      >
        <ul className="flex flex-col gap-1" aria-label="Issue outcomes">
          {result.outcomes.map((outcome) => (
            <li key={outcome.pendingPaymentId} className="flex justify-between text-sm">
              <span className="text-text">{vendorNameOf(outcome.pendingPaymentId)}</span>
              {outcome.status === 'issued' ? (
                <span className="text-success-text">
                  Issued
                  {outcome.checkNumber !== null && <> · check #{outcome.checkNumber}</>}
                </span>
              ) : (
                <span className="text-danger-text">{issueFailureMessage(outcome.error)}</span>
              )}
            </li>
          ))}
        </ul>
      </DialogContent>
    );
  }

  return (
    <DialogContent
      title={`Issue ${payments.length} payment${payments.length === 1 ? '' : 's'}`}
      description={`Pay ${formatMoney(total)} to ${vendorCount} ${vendorCount === 1 ? 'vendor' : 'vendors'} from ${sourceAccounts(payments, bankAccounts)}. All payments use one date. If one fails, the rest still go through.`}
      footer={
        <>
          <DialogClose asChild>
            <Button disabled={issue.isPending}>Cancel</Button>
          </DialogClose>
          <Button type="submit" form={formId} variant="primary" loading={issue.isPending}>
            Issue {payments.length} {payments.length === 1 ? 'payment' : 'payments'}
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
          const pendingPaymentIds = payments.map((payment) => payment.id);
          issue.mutate(
            {
              pendingPaymentIds,
              date,
              idempotencyKey: intentKey(`issue-batch:${date}:${pendingPaymentIds.join(',')}`),
            },
            {
              onSuccess: (outcome) => {
                const issued = outcome.outcomes.filter((o) => o.status === 'issued').length;
                if (issued > 0) {
                  toast.success(`${issued} ${issued === 1 ? 'payment' : 'payments'} issued`);
                }
                setResult(outcome);
              },
            },
          );
        }}
      >
        {issue.isError && <ErrorBanner error={issue.error} />}

        <Field required hint="Must be in an open period.">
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

        <ul
          className="flex flex-col gap-0.5 text-sm text-text-muted"
          aria-label="Payments to issue"
        >
          {payments.map((payment) => (
            <li key={payment.id}>{payment.vendorName}</li>
          ))}
        </ul>
      </form>
    </DialogContent>
  );
}
