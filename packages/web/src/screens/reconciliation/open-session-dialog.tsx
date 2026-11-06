import type { ReactElement } from 'react';
import { useId, useState } from 'react';

import { presentApiError } from '../../api';
import {
  Button,
  Combobox,
  CONTROL_CLASSES,
  Dialog,
  DialogClose,
  DialogContent,
  ErrorBanner,
  Field,
  FieldLabel,
  MoneyInput,
  useFieldControl,
} from '../../components';
import { cx } from '../../lib/cx';
import { todayLocal } from '../../lib/dates';
import { useSelectedBankAccount } from '../banking/bank-account-selection';
import type { CreateSessionRequest } from './queries';
import { useCreateSession, useIntentKey } from './queries';

/**
 * Opening a reconciliation session (OB-087; ROADMAP D-45, D-46).
 *
 * Three fields, and they are the three things a person reads off a paper statement: which
 * account, the date it closes, and the closing balance it claims. `startDate` is not asked —
 * it is derived (carry on from the last session, or the account's earliest line), and the
 * API accepts a value only as an assertion, so sending one this form guessed would risk a
 * spurious `reconciliation_session_overlaps`. The closing balance is the one figure the
 * whole reconciliation is tested against (D-46): the claim from outside the system.
 */

export interface OpenSessionDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly bankAccountId: string | null;
  /** The opened session's id, so the screen can select it and show what it must agree with. */
  readonly onOpened: (sessionId: string) => void;
}

export function OpenSessionDialog({
  open,
  onOpenChange,
  bankAccountId,
  onOpened,
}: OpenSessionDialogProps): ReactElement {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Mounted only while open, so re-opening starts from an empty form rather than from
          whatever the last one was abandoned holding. */}
      {open && (
        <OpenSessionForm
          bankAccountId={bankAccountId}
          onOpened={(sessionId) => {
            onOpenChange(false);
            onOpened(sessionId);
          }}
        />
      )}
    </Dialog>
  );
}

/**
 * Statements close at month end, and the one being reconciled is nearly always last month's,
 * so that is what the date starts as (B-9). The person changes it for anything else.
 */
function lastDayOfPreviousMonth(): string {
  const [year, month] = todayLocal().split('-').map(Number);
  // Day 0 of this month is the last day of the previous one.
  return todayLocal(new Date(year ?? 1970, (month ?? 1) - 1, 0));
}

interface FormValues {
  bankAccountId: string | null;
  endDate: string;
  statementClosingBalance: string | null;
}

function OpenSessionForm({
  bankAccountId,
  onOpened,
}: {
  readonly bankAccountId: string | null;
  readonly onOpened: (sessionId: string) => void;
}): ReactElement {
  const formId = useId();
  const [values, setValues] = useState<FormValues>({
    bankAccountId,
    endDate: lastDayOfPreviousMonth(),
    statementClosingBalance: null,
  });
  const [attempted, setAttempted] = useState(false);

  const { accounts } = useSelectedBankAccount();
  const create = useCreateSession();
  const intentKey = useIntentKey();

  const fieldErrors = presentApiError(create.error).fieldErrors;
  // Validated on submit, not by disabling the button with no reason (DS-F2).
  const missing = {
    bankAccountId:
      attempted && values.bankAccountId === null ? 'Choose a bank account.' : undefined,
    endDate: attempted && values.endDate === '' ? 'Enter the statement end date.' : undefined,
    statementClosingBalance:
      attempted && values.statementClosingBalance === null
        ? 'Enter the ending balance.'
        : undefined,
  };

  function set<K extends keyof FormValues>(field: K, value: FormValues[K]): void {
    setValues((current) => ({ ...current, [field]: value }));
  }

  function body(): CreateSessionRequest | null {
    const { bankAccountId: accountId, statementClosingBalance } = values;
    if (accountId === null || statementClosingBalance === null || values.endDate === '')
      return null;
    return {
      bankAccountId: accountId,
      endDate: values.endDate,
      statementClosingBalance,
    };
  }

  function submit(): void {
    setAttempted(true);
    const request = body();
    if (request === null) return;
    create.mutate(
      { ...request, idempotencyKey: intentKey(JSON.stringify(request)) },
      { onSuccess: (session) => onOpened(session.id) },
    );
  }

  return (
    <DialogContent
      title="Open a reconciliation"
      description="Enter the figures from your bank statement."
      footer={
        <>
          <DialogClose asChild>
            <Button disabled={create.isPending}>Cancel</Button>
          </DialogClose>
          <Button type="submit" form={formId} variant="primary" loading={create.isPending}>
            Open reconciliation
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
          submit();
        }}
      >
        {create.isError && <ErrorBanner error={create.error} fieldsHighlighted />}

        <Field required error={fieldErrors['bankAccountId'] ?? missing.bankAccountId}>
          <FieldLabel>Bank account</FieldLabel>
          <Combobox
            value={values.bankAccountId}
            options={accounts.map((account) => ({
              value: account.id,
              label: account.name,
              ...(account.institutionName === null ? {} : { detail: account.institutionName }),
            }))}
            placeholder="Search bank accounts…"
            onValueChange={(accountId) => {
              set('bankAccountId', accountId);
            }}
          />
        </Field>

        <Field
          required
          error={fieldErrors['endDate'] ?? missing.endDate}
          hint="The last date on your statement."
        >
          <FieldLabel>Statement end date</FieldLabel>
          <EndDateInput
            value={values.endDate}
            onChange={(endDate) => {
              set('endDate', endDate);
            }}
          />
        </Field>

        <Field
          required
          error={fieldErrors['statementClosingBalance'] ?? missing.statementClosingBalance}
          hint="Use the ending balance printed on your statement."
        >
          <FieldLabel>Statement ending balance</FieldLabel>
          <MoneyInput
            value={values.statementClosingBalance}
            onValueChange={(amount) => {
              set('statementClosingBalance', amount);
            }}
          />
        </Field>
      </form>
    </DialogContent>
  );
}

/**
 * A native date control wired through `Field` — the same construction `money-in/controls.tsx`
 * keeps local, and for the same reason (D-24): a date input is not this screen's to add to
 * the shared component surface, but it must take its id and `aria-describedby` from
 * `useFieldControl` so a `Field` around it behaves as it does around any other control.
 */
function EndDateInput({
  value,
  onChange,
}: {
  readonly value: string;
  readonly onChange: (value: string) => void;
}): ReactElement {
  const control = useFieldControl();
  return (
    <input
      {...control}
      type="date"
      value={value}
      onChange={(event) => {
        onChange(event.target.value);
      }}
      className={cx(CONTROL_CLASSES, 'tabular-nums')}
    />
  );
}
