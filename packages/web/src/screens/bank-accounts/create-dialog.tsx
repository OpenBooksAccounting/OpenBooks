import type { ReactElement } from 'react';
import { useId, useState } from 'react';

import { presentApiError } from '../../api';
import {
  Button,
  Combobox,
  Dialog,
  DialogClose,
  DialogContent,
  ErrorBanner,
  Field,
  FieldLabel,
  TextInput,
} from '../../components';
import type { Account, BankAccount, CreateBankAccountBody } from './queries';
import { useCreateBankAccount, useIntentKey, useLedgerAccountOptions } from './queries';

/**
 * Registering a bank account (OB-095; ROADMAP D-46).
 *
 * A bank account is a ledger account plus the import metadata a statement needs (D-46), so
 * the form is exactly that: which ledger account it *is*, what the user calls it, and the
 * two optional bits of institution metadata. The ledger account is chosen, never created —
 * the chart is the org's, and a module that invented an account in it would decide the
 * org's chart on its behalf (D-23); an `accountId` naming nothing is the chart module's own
 * 404, which this form surfaces rather than pre-empts.
 */

export interface CreateBankAccountDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** The registered account, so the screen can toast and offer the next step (B-5). */
  readonly onCreated?: (account: BankAccount) => void;
}

export function CreateBankAccountDialog({
  open,
  onOpenChange,
  onCreated,
}: CreateBankAccountDialogProps): ReactElement {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Mounted only while open, so re-opening starts from an empty form rather than from
          whatever the last one was abandoned holding. */}
      {open && (
        <CreateBankAccountForm
          onCreated={(account) => {
            onOpenChange(false);
            onCreated?.(account);
          }}
        />
      )}
    </Dialog>
  );
}

interface FormValues {
  accountId: string | null;
  name: string;
  institutionName: string;
  externalAccountId: string;
}

function CreateBankAccountForm({
  onCreated,
}: {
  readonly onCreated: (account: BankAccount) => void;
}): ReactElement {
  const formId = useId();
  const [values, setValues] = useState<FormValues>({
    accountId: null,
    name: '',
    institutionName: '',
    externalAccountId: '',
  });

  const ledgerAccounts = useLedgerAccountOptions();
  const create = useCreateBankAccount();
  const intentKey = useIntentKey();

  const [attempted, setAttempted] = useState(false);

  const fieldErrors = presentApiError(create.error).fieldErrors;
  // Validated on submit rather than by greying the button out with no reason (DS-F2).
  const missing = {
    accountId: attempted && values.accountId === null ? 'Choose a ledger account.' : undefined,
    name: attempted && values.name.trim() === '' ? 'Enter a name.' : undefined,
  };

  function set<K extends keyof FormValues>(field: K, value: FormValues[K]): void {
    setValues((current) => ({ ...current, [field]: value }));
  }

  function body(): CreateBankAccountBody | null {
    if (values.accountId === null || values.name.trim() === '') return null;
    const institution = values.institutionName.trim();
    const external = values.externalAccountId.trim();
    return {
      accountId: values.accountId,
      name: values.name.trim(),
      // Absent, not empty: the field is `string | null` on the wire, and a blank box is the
      // user declining to give one — which is `null`, the same thing an omitted field means.
      ...(institution === '' ? {} : { institutionName: institution }),
      ...(external === '' ? {} : { externalAccountId: external }),
    };
  }

  function submit(): void {
    setAttempted(true);
    const request = body();
    if (request === null) return;
    create.mutate(
      { ...request, idempotencyKey: intentKey(JSON.stringify(request)) },
      { onSuccess: onCreated },
    );
  }

  const options = (ledgerAccounts.data ?? []).map((account: Account) => ({
    value: account.id,
    label: `${account.code} — ${account.name}`,
  }));

  return (
    <DialogContent
      title="Register a bank account"
      description="Pick the account in your chart that this bank account tracks."
      footer={
        <>
          <DialogClose asChild>
            <Button disabled={create.isPending}>Cancel</Button>
          </DialogClose>
          <Button type="submit" form={formId} variant="primary" loading={create.isPending}>
            Register bank account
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

        <Field
          required
          error={fieldErrors['accountId'] ?? missing.accountId}
          hint="The asset account in your chart this bank account tracks."
        >
          <FieldLabel>Ledger account</FieldLabel>
          <Combobox
            value={values.accountId}
            options={options}
            placeholder="Search asset accounts…"
            onValueChange={(accountId) => {
              set('accountId', accountId);
            }}
          />
        </Field>

        <Field
          required
          error={fieldErrors['name'] ?? missing.name}
          hint="What you call this account, e.g. Chase Checking."
        >
          <FieldLabel>Name</FieldLabel>
          <TextInput
            value={values.name}
            onChange={(event) => {
              set('name', event.target.value);
            }}
          />
        </Field>

        <Field error={fieldErrors['institutionName']}>
          <FieldLabel>Institution (optional)</FieldLabel>
          <TextInput
            value={values.institutionName}
            onChange={(event) => {
              set('institutionName', event.target.value);
            }}
          />
        </Field>

        <Field
          error={fieldErrors['externalAccountId']}
          hint="Usually the account number on your statement. Used to catch uploads into the wrong account."
        >
          <FieldLabel>Account number at bank (optional)</FieldLabel>
          <TextInput
            value={values.externalAccountId}
            onChange={(event) => {
              set('externalAccountId', event.target.value);
            }}
          />
        </Field>
      </form>
    </DialogContent>
  );
}
