import type { ReactElement } from 'react';
import { useId, useState } from 'react';

import {
  Button,
  Combobox,
  Dialog,
  DialogClose,
  DialogContent,
  Field,
  FieldLabel,
  Select,
  TextInput,
} from '../../components';
import type { ComboboxOption, SelectOption } from '../../components';
import type {
  Account,
  AccountType,
  CashBasisRole,
  CreateAccountBody,
  NormalBalance,
  UpdateAccountBody,
} from './accounts-api';
import { useIntentKey } from './intent-key';
import { Refusal, preconditionToken } from './refusal';
import {
  ACCOUNT_TYPES,
  ACCOUNT_TYPE_LABELS,
  CASH_BASIS_ROLES,
  CASH_BASIS_ROLE_LABELS,
  NORMAL_BALANCES,
  NORMAL_BALANCE_LABELS,
  cashBasisRoleHint,
  contraNote,
  conventionalBalance,
  isAccountType,
  isCashBasisRole,
  isContra,
  isNormalBalance,
} from './vocabulary';

/**
 * The create and edit forms, and the delete confirmation.
 *
 * All three are presentational: they own their fields and their idempotency key and know
 * nothing about TanStack Query, which is what lets the tests below drive them without a
 * network. The screen supplies `onSubmit`, `pending`, and whatever the mutation threw.
 *
 * Mounted only while open — the parent renders them conditionally — so a closed form has
 * no state to reset and a reopened one starts from the account it was given.
 */

/**
 * The combobox has no "none" entry of its own and `null` there means "nothing selected",
 * which is not the same statement as "this account is top-level". A sentinel option says
 * the second thing out loud. It cannot collide with a real value: every other option's
 * value is a uuid.
 */
const TOP_LEVEL = 'top-level';

/**
 * The three hierarchy rules, stated where a parent is chosen. Every one of them is
 * enforced on the server (`hierarchy.ts`) and none is checked here — the depth is a
 * restatement of `ACCOUNT_MAX_DEPTH`, which lives in `@openbooks/shared-types` where this
 * package cannot reach it.
 */
const PARENT_HINT = 'Optional. Must be the same type.';

const TYPE_OPTIONS: readonly SelectOption[] = ACCOUNT_TYPES.map((type) => ({
  value: type,
  label: ACCOUNT_TYPE_LABELS[type],
}));

const NORMAL_BALANCE_OPTIONS: readonly SelectOption[] = NORMAL_BALANCES.map((balance) => ({
  value: balance,
  label: NORMAL_BALANCE_LABELS[balance],
}));

/**
 * `cashBasisRole`'s sentinel, the same trick `TOP_LEVEL` plays for `parentAccountId`: the
 * select needs a real, selectable value for "null", both to show it and to let a user who
 * classified an account by mistake put it back.
 */
const UNCLASSIFIED = 'unclassified';

const CASH_BASIS_ROLE_OPTIONS: readonly SelectOption[] = [
  { value: UNCLASSIFIED, label: 'Unclassified' },
  ...CASH_BASIS_ROLES.map((role) => ({ value: role, label: CASH_BASIS_ROLE_LABELS[role] })),
];

/**
 * The classification control, shared by the edit form (create has none — see
 * `createAccountRequestSchema`'s commentary for why accounts are created unclassified).
 */
function CashBasisRoleField({
  value,
  onChange,
}: {
  readonly value: CashBasisRole | null;
  readonly onChange: (value: CashBasisRole | null) => void;
}): ReactElement {
  return (
    <Field hint={cashBasisRoleHint(value)}>
      <FieldLabel>Cash-basis treatment</FieldLabel>
      <Select
        value={value ?? UNCLASSIFIED}
        options={CASH_BASIS_ROLE_OPTIONS}
        onValueChange={(next) => {
          if (next === UNCLASSIFIED) {
            onChange(null);
          } else if (isCashBasisRole(next)) {
            onChange(next);
          }
        }}
      />
    </Field>
  );
}

function parentOptions(accounts: readonly Account[], excludeId: string | null): ComboboxOption[] {
  return [
    { value: TOP_LEVEL, label: 'Top level — no parent' },
    ...accounts
      .filter((account) => account.id !== excludeId)
      .map((account) => ({
        value: account.id,
        label: account.name,
        detail: `${account.code} · ${ACCOUNT_TYPE_LABELS[account.type]}`,
      })),
  ];
}

function toWireDescription(text: string): string | null {
  const trimmed = text.trim();
  return trimmed === '' ? null : trimmed;
}

/**
 * The note under `normalBalance`, and the reason it is neutral rather than a warning.
 *
 * A contra account — accumulated depreciation, an allowance for doubtful accounts — is an
 * `asset` with a `credit` normal balance, and it is the case the two independent fields
 * exist for. Styling it as a problem would train a user to change the one answer that was
 * right; saying nothing would leave the mis-click indistinguishable from the intent.
 */
function ContraNote({
  type,
  normalBalance,
}: {
  readonly type: AccountType;
  readonly normalBalance: NormalBalance;
}): ReactElement | null {
  if (!isContra(type, normalBalance)) return null;

  return (
    <p className="rounded-md border border-border bg-surface-sunken p-2 text-sm text-text-muted">
      {contraNote(type, normalBalance)}
    </p>
  );
}

export interface CreateAccountDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** The accounts loaded so far, offered as parents. */
  readonly accounts: readonly Account[];
  readonly onSubmit: (body: CreateAccountBody, idempotencyKey: string) => void;
  readonly pending: boolean;
  readonly error: unknown;
}

export function CreateAccountDialog({
  open,
  onOpenChange,
  accounts,
  onSubmit,
  pending,
  error,
}: CreateAccountDialogProps): ReactElement {
  const formId = useId();
  const intentKey = useIntentKey();

  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  /**
   * Choosing a type pre-selects its conventional side (D-UX-12) until the user picks a side
   * themselves; either way the side is stored explicitly and stays editable, because contra
   * accounts are real. See `conventionalBalance` in `vocabulary.ts`.
   */
  const [type, setType] = useState<AccountType | null>(null);
  const [normalBalance, setNormalBalance] = useState<NormalBalance | null>(null);
  const [balanceChosen, setBalanceChosen] = useState(false);
  const [parentAccountId, setParentAccountId] = useState<string | null>(null);
  const [description, setDescription] = useState('');

  const complete =
    code.trim() !== '' && name.trim() !== '' && type !== null && normalBalance !== null;

  function submit(): void {
    if (!complete || type === null || normalBalance === null) return;

    const body: CreateAccountBody = {
      code: code.trim(),
      name: name.trim(),
      type,
      normalBalance,
      parentAccountId,
      description: toWireDescription(description),
    };

    onSubmit(body, intentKey(JSON.stringify(body)));
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="New account"
        footer={
          <>
            <DialogClose asChild>
              <Button>Cancel</Button>
            </DialogClose>
            <Button
              type="submit"
              form={formId}
              variant="primary"
              loading={pending}
              disabled={!complete}
            >
              Create account
            </Button>
          </>
        }
      >
        <form
          id={formId}
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          {error !== null && error !== undefined && <Refusal error={error} />}

          <Field required hint="Must be unique. Can’t be changed later.">
            <FieldLabel>Code</FieldLabel>
            <TextInput
              value={code}
              autoComplete="off"
              className="tabular-nums"
              onChange={(event) => {
                setCode(event.target.value);
              }}
            />
          </Field>

          <Field required>
            <FieldLabel>Name</FieldLabel>
            <TextInput
              value={name}
              autoComplete="off"
              onChange={(event) => {
                setName(event.target.value);
              }}
            />
          </Field>

          <Field required hint="Which report the account appears on.">
            <FieldLabel>Type</FieldLabel>
            <Select
              value={type}
              options={TYPE_OPTIONS}
              placeholder="Choose a type…"
              onValueChange={(value) => {
                if (!isAccountType(value)) return;
                setType(value);
                if (!balanceChosen) setNormalBalance(conventionalBalance(value));
              }}
            />
          </Field>

          <Field required hint="Debit or credit. Most asset and expense accounts are debit.">
            <FieldLabel>Normal balance</FieldLabel>
            <Select
              value={normalBalance}
              options={NORMAL_BALANCE_OPTIONS}
              placeholder="Choose a side…"
              onValueChange={(value) => {
                if (!isNormalBalance(value)) return;
                setNormalBalance(value);
                setBalanceChosen(true);
              }}
            />
          </Field>

          {type !== null && normalBalance !== null && (
            <ContraNote type={type} normalBalance={normalBalance} />
          )}

          <Field hint={PARENT_HINT}>
            <FieldLabel>Rolls up into</FieldLabel>
            <Combobox
              value={parentAccountId ?? TOP_LEVEL}
              options={parentOptions(accounts, null)}
              onValueChange={(value) => {
                setParentAccountId(value === null || value === TOP_LEVEL ? null : value);
              }}
            />
          </Field>

          <Field>
            <FieldLabel>Description</FieldLabel>
            <TextInput
              value={description}
              autoComplete="off"
              onChange={(event) => {
                setDescription(event.target.value);
              }}
            />
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export interface EditAccountDialogProps {
  readonly account: Account;
  readonly onOpenChange: (open: boolean) => void;
  readonly accounts: readonly Account[];
  readonly onSubmit: (body: UpdateAccountBody, idempotencyKey: string) => void;
  readonly pending: boolean;
  readonly error: unknown;
}

export function EditAccountDialog({
  account,
  onOpenChange,
  accounts,
  onSubmit,
  pending,
  error,
}: EditAccountDialogProps): ReactElement {
  const formId = useId();
  const intentKey = useIntentKey();

  const [name, setName] = useState(account.name);
  const [type, setType] = useState<AccountType>(account.type);
  const [normalBalance, setNormalBalance] = useState<NormalBalance>(account.normalBalance);
  const [balanceChosen, setBalanceChosen] = useState(false);
  const [parentAccountId, setParentAccountId] = useState<string | null>(account.parentAccountId);
  const [description, setDescription] = useState(account.description ?? '');
  const [cashBasisRole, setCashBasisRole] = useState<CashBasisRole | null>(account.cashBasisRole);

  const nextDescription = toWireDescription(description);

  /**
   * Only what changed, because the body is a patch: an absent field is left alone, and the
   * schema refuses a body with nothing in it at all.
   */
  const patch: UpdateAccountBody = {
    ...(name.trim() === account.name ? {} : { name: name.trim() }),
    ...(type === account.type ? {} : { type }),
    ...(normalBalance === account.normalBalance ? {} : { normalBalance }),
    ...(parentAccountId === account.parentAccountId ? {} : { parentAccountId }),
    ...(nextDescription === account.description ? {} : { description: nextDescription }),
    ...(cashBasisRole === account.cashBasisRole ? {} : { cashBasisRole }),
  };

  const changed = Object.keys(patch).length > 0;
  const reclassifies = type !== account.type || normalBalance !== account.normalBalance;
  const postingsLocked = preconditionToken(error) === 'account_has_postings';

  function submit(): void {
    if (!changed || name.trim() === '') return;
    onSubmit(patch, intentKey(JSON.stringify(patch)));
  }

  function revertClassification(): void {
    setType(account.type);
    setNormalBalance(account.normalBalance);
  }

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onOpenChange(false);
      }}
    >
      <DialogContent
        title={`Edit ${account.code}`}
        description="Type and normal balance can’t change once the account has activity."
        footer={
          <>
            <DialogClose asChild>
              <Button>Cancel</Button>
            </DialogClose>
            <Button
              type="submit"
              form={formId}
              variant="primary"
              loading={pending}
              disabled={!changed || name.trim() === ''}
            >
              Save changes
            </Button>
          </>
        }
      >
        <form
          id={formId}
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          {error !== null && error !== undefined && (
            <Refusal error={error}>
              {postingsLocked && reclassifies && (
                <Button size="sm" onClick={revertClassification}>
                  Put the type and normal balance back
                </Button>
              )}
            </Refusal>
          )}

          {/*
            The code sits first, where the field would be, and says why it is not one
            (D-27). A form that simply omitted it would leave the user hunting; one that
            offered it would be a field whose value silently fails to save, since `code` is
            absent from `updateAccountRequestSchema` and sending it is a validation failure
            naming the field.
          */}
          <div className="flex flex-col gap-1">
            <p className="text-sm font-medium text-text">Code</p>
            <p className="text-base tabular-nums text-text">{account.code}</p>
            <p className="text-sm text-text-subtle">
              Can’t be changed. To fix a typo, delete the account and create it again (only possible
              before anything is posted).
            </p>
          </div>

          <Field required>
            <FieldLabel>Name</FieldLabel>
            <TextInput
              value={name}
              autoComplete="off"
              onChange={(event) => {
                setName(event.target.value);
              }}
            />
          </Field>

          <Field required hint="Which report the account appears on.">
            <FieldLabel>Type</FieldLabel>
            <Select
              value={type}
              options={TYPE_OPTIONS}
              onValueChange={(value) => {
                if (!isAccountType(value)) return;
                setType(value);
                if (!balanceChosen) setNormalBalance(conventionalBalance(value));
              }}
            />
          </Field>

          <Field required hint="Debit or credit. Most asset and expense accounts are debit.">
            <FieldLabel>Normal balance</FieldLabel>
            <Select
              value={normalBalance}
              options={NORMAL_BALANCE_OPTIONS}
              onValueChange={(value) => {
                if (!isNormalBalance(value)) return;
                setNormalBalance(value);
                setBalanceChosen(true);
              }}
            />
          </Field>

          <ContraNote type={type} normalBalance={normalBalance} />

          <Field hint={PARENT_HINT}>
            <FieldLabel>Rolls up into</FieldLabel>
            <Combobox
              value={parentAccountId ?? TOP_LEVEL}
              options={parentOptions(accounts, account.id)}
              onValueChange={(value) => {
                setParentAccountId(value === null || value === TOP_LEVEL ? null : value);
              }}
            />
          </Field>

          <Field hint="Clearing this removes the description.">
            <FieldLabel>Description</FieldLabel>
            <TextInput
              value={description}
              autoComplete="off"
              onChange={(event) => {
                setDescription(event.target.value);
              }}
            />
          </Field>

          <CashBasisRoleField value={cashBasisRole} onChange={setCashBasisRole} />
        </form>
      </DialogContent>
    </Dialog>
  );
}

export interface DeleteAccountDialogProps {
  readonly account: Account;
  readonly onOpenChange: (open: boolean) => void;
  readonly onDelete: (idempotencyKey: string) => void;
  readonly onDeactivate: (idempotencyKey: string) => void;
  readonly pending: boolean;
  readonly error: unknown;
}

/**
 * Deletion and deactivation, offered side by side rather than as one control.
 *
 * They are not two spellings of the same thing. Deletion is possible only for an account
 * with no postings, and it removes a piece of configuration that never appeared in the
 * books — including its hold on the code, which `uq_accounts_org_code` keeps reserved even
 * for an inactive row. Deactivation is what remains available afterwards: the account keeps
 * every posting it carries, keeps its code, and can no longer be chosen for new entries.
 *
 * So both are on this dialog from the moment it opens, and the refusal — `precondition
 * _failed` naming `account_has_postings` — does not introduce the alternative, it narrows
 * the choice to the one that was always the other half of it.
 */
export function DeleteAccountDialog({
  account,
  onOpenChange,
  onDelete,
  onDeactivate,
  pending,
  error,
}: DeleteAccountDialogProps): ReactElement {
  const intentKey = useIntentKey();
  const token = preconditionToken(error);
  const deletionRefused = token === 'account_has_postings' || token === 'account_has_children';

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onOpenChange(false);
      }}
    >
      <DialogContent
        title={`Remove ${account.code} — ${account.name}`}
        description="Delete permanently, or deactivate to keep history."
        footer={
          <>
            <DialogClose asChild>
              <Button>Cancel</Button>
            </DialogClose>
            {account.isActive && (
              <Button
                loading={pending}
                onClick={() => {
                  onDeactivate(intentKey(`deactivate:${account.id}`));
                }}
              >
                Deactivate
              </Button>
            )}
            <Button
              variant="danger"
              loading={pending}
              disabled={deletionRefused}
              onClick={() => {
                onDelete(intentKey(`delete:${account.id}`));
              }}
            >
              Delete permanently
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          {error !== null && error !== undefined && (
            <Refusal error={error}>
              {token === 'account_has_postings' && account.isActive && (
                <Button
                  size="sm"
                  disabled={pending}
                  onClick={() => {
                    onDeactivate(intentKey(`deactivate:${account.id}`));
                  }}
                >
                  Deactivate instead
                </Button>
              )}
            </Refusal>
          )}

          <div className="flex flex-col gap-1">
            <p className="text-sm font-semibold text-text">Delete</p>
            <p className="text-sm text-text-muted">
              Only possible before anything is posted to the account. Frees the code. Can’t be
              undone.
            </p>
          </div>

          <div className="flex flex-col gap-1">
            <p className="text-sm font-semibold text-text">Deactivate</p>
            <p className="text-sm text-text-muted">
              Keeps every entry and the code; the account just can’t be chosen for new entries. You
              can reactivate it later.
            </p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
