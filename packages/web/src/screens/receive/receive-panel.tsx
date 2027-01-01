import type { ReactElement } from 'react';
import { useId, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import { ApiError } from '../../api';
import { useCan } from '../../auth/use-can';
import {
  Button,
  Combobox,
  Dialog,
  DialogContent,
  ErrorBanner,
  Field,
  FieldLabel,
  MoneyInput,
  TextInput,
  formatMoney,
  useToast,
} from '../../components';
import { todayLocal } from '../../lib/dates';
import { ContactFormDialog } from '../contacts/contact-form';
import { DiscountHint } from '../money-in/allocation-editor';
import { useIntentKey, useMoneyAccountOptions } from '../money-in/queries';
import { sumMinorUnits } from '../pay-bills/amounts';
import { numberLabel } from '../sales/document-header';
import { useInvoiceRegister } from '../sales/register-queries';
import { planReceipt } from './plan';
import type { PanelInvoice, ReceiptPlan } from './plan';
import {
  customerOptionsKey,
  useCreditOffers,
  useCustomerOptions,
  useRecordReceipts,
} from './queries';
import type { CustomerOption, RecordReceiptsRequest } from './queries';

export type { PanelInvoice } from './plan';

/**
 * Receiving money, from wherever it was picked (D-UX-17), the receivables mirror of the pay
 * panel. One amount per customer, spread over their invoices oldest first, and one write for
 * all of them: a refusal records nothing, so what was typed stays to be corrected.
 */

/**
 * What the panel was opened with: invoices someone picked, one customer (all of whose unpaid
 * invoices it then loads), or nothing yet, in which case it asks who paid.
 */
export type ReceiveStart =
  | { readonly kind: 'invoices'; readonly invoices: readonly PanelInvoice[] }
  | { readonly kind: 'customer'; readonly contactId: string; readonly name: string }
  | { readonly kind: 'choose' };

export interface ReceivePanelProps {
  readonly start: ReceiveStart;
  readonly onClose: () => void;
  /** After the payments are recorded. The caches are already being refreshed. */
  readonly onReceived: () => void;
}

interface CustomerEntry {
  readonly typed: string | null | undefined;
  readonly useCredit: boolean;
  readonly reference: string;
}

const UNTOUCHED: CustomerEntry = { typed: undefined, useCredit: true, reference: '' };

/** The most one register page holds, which is also the most one receipt can settle. */
const INVOICE_LIMIT = 200;

function groupByCustomer(
  invoices: readonly PanelInvoice[],
): readonly (CustomerOption & { readonly invoices: readonly PanelInvoice[] })[] {
  const groups = new Map<string, PanelInvoice[]>();
  for (const invoice of invoices) {
    const group = groups.get(invoice.contactId);
    if (group === undefined) groups.set(invoice.contactId, [invoice]);
    else group.push(invoice);
  }
  return [...groups].map(([id, group]) => ({
    id,
    name: group[0]?.customerName ?? '',
    invoices: group,
  }));
}

export function ReceivePanel({
  start: opened,
  onClose,
  onReceived,
}: ReceivePanelProps): ReactElement {
  const [start] = useState(opened);
  const formId = useId();
  const can = useCan();
  const toast = useToast();

  const [chosen, setChosen] = useState<CustomerOption | null>(null);
  const [entries, setEntries] = useState<ReadonlyMap<string, CustomerEntry>>(new Map());
  const [chosenAccount, setChosenAccount] = useState<string | null>(null);
  const [date, setDate] = useState(() => todayLocal());
  const [attempted, setAttempted] = useState(false);

  const single: CustomerOption | null =
    start.kind === 'customer'
      ? { id: start.contactId, name: start.name }
      : start.kind === 'choose'
        ? chosen
        : null;
  const register = useInvoiceRegister(
    {
      contactId: single?.id ?? '',
      state: 'open',
      sort: 'due',
      order: 'asc',
      limit: INVOICE_LIMIT,
    },
    single !== null,
  );
  // The hook keeps the last answer up while it loads, which here is another customer's.
  const loaded = register.isPlaceholderData ? undefined : register.data;

  const picked = start.kind === 'invoices' ? groupByCustomer(start.invoices) : [];
  const customers =
    start.kind === 'invoices'
      ? picked
      : single === null || loaded === undefined
        ? []
        : [
            {
              ...single,
              invoices: loaded.items.map((row): PanelInvoice => ({
                invoiceId: row.id,
                contactId: row.contactId,
                customerName: row.customerName,
                documentNumber: row.documentNumber,
                dueDate: row.dueDate,
                outstanding: row.outstanding,
              })),
            },
          ];

  const offers = useCreditOffers(
    customers.map((customer) => customer.id),
    can('credit_notes.write'),
  );
  const accounts = useMoneyAccountOptions();
  const record = useRecordReceipts();
  const intentKey = useIntentKey();

  const loading =
    (single !== null && loaded === undefined && !register.isError) || offers.isPending;
  const accountId = chosenAccount ?? (accounts.length === 1 ? (accounts[0]?.id ?? null) : null);

  const entryFor = (contactId: string): CustomerEntry => entries.get(contactId) ?? UNTOUCHED;
  const plans = loading
    ? []
    : customers.map((customer) => ({
        customer,
        plan: planReceipt({
          contactId: customer.id,
          invoices: customer.invoices,
          credits: offers.byContact.get(customer.id) ?? [],
          ...entryFor(customer.id),
        }),
      }));
  const total = sumMinorUnits(plans.map(({ plan }) => plan.amount ?? '0'));
  const bad = plans.find(({ plan }) => plan.problem !== null);

  function change(contactId: string, patch: Partial<CustomerEntry>): void {
    setEntries((current) =>
      new Map(current).set(contactId, { ...(current.get(contactId) ?? UNTOUCHED), ...patch }),
    );
  }

  async function submit(): Promise<void> {
    setAttempted(true);
    const receipts = plans.flatMap(({ plan }) => (plan.receipt === null ? [] : [plan.receipt]));
    if (
      record.isPending ||
      accountId === null ||
      date === '' ||
      receipts.length === 0 ||
      receipts.length !== plans.length
    ) {
      return;
    }
    const body: RecordReceiptsRequest = { date, accountId, receipts };
    let recorded;
    try {
      recorded = await record.mutateAsync({
        ...body,
        idempotencyKey: intentKey(JSON.stringify(body)),
      });
    } catch {
      return; // Shown from `record.error`, with everything typed still here.
    }
    const count = recorded.payments.length;
    toast.success(
      count === 0
        ? 'Credit applied'
        : `${String(count)} ${count === 1 ? 'payment' : 'payments'} recorded for ${formatMoney(total)}`,
    );
    onReceived();
    onClose();
  }

  function close(): void {
    if (!record.isPending) onClose();
  }

  // Only a refusal says for certain that nothing happened; a dropped connection does not.
  const refused = record.error instanceof ApiError && record.error.status < 500;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        title="Receive payment"
        description="Oldest invoices are paid first."
        placement="side"
        footer={
          <div className="flex w-full flex-col gap-3">
            <p className="flex items-baseline justify-between gap-3 text-md font-semibold text-text">
              <span>Total received</span>
              <span className="font-mono tabular-nums">{formatMoney(total)}</span>
            </p>
            {attempted && bad !== undefined && (
              <p role="alert" className="text-sm text-danger-text">
                Enter the amount received from {bad.customer.name}.
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <Button disabled={record.isPending} onClick={close}>
                Cancel
              </Button>
              <Button
                type="submit"
                form={formId}
                variant="primary"
                disabled={loading || plans.length === 0}
                loading={record.isPending}
              >
                {plans.length > 1 ? `Record ${String(plans.length)} payments` : 'Record payment'}
              </Button>
            </div>
          </div>
        }
      >
        <form
          id={formId}
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          {record.isError && (
            <div className="flex flex-col gap-1">
              <ErrorBanner error={record.error} />
              {refused && <p className="text-sm text-text">Nothing was recorded.</p>}
            </div>
          )}

          {start.kind === 'choose' && (
            <CustomerPicker
              chosen={chosen}
              disabled={record.isPending}
              onChoose={(customer) => {
                setChosen(customer);
                setAttempted(false);
                record.reset();
              }}
            />
          )}

          {register.isError && single !== null && (
            <ErrorBanner
              error={register.error}
              onRetry={() => {
                void register.refetch();
              }}
            />
          )}
          {offers.error !== null && <ErrorBanner error={offers.error} onRetry={offers.retry} />}
          {loading && (
            <p role="status" className="text-center text-text-muted">
              Loading…
            </p>
          )}

          {plans.map(({ customer, plan }) => (
            <CustomerCard
              key={customer.id}
              name={customer.name}
              date={date}
              plan={plan}
              entry={entryFor(customer.id)}
              disabled={record.isPending}
              onChange={(patch) => {
                change(customer.id, patch);
              }}
            />
          ))}
          {loaded !== undefined && loaded.total > loaded.items.length && (
            <p className="text-sm text-text-muted">
              Showing the {loaded.items.length} oldest of {loaded.total} unpaid invoices.
            </p>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field
              required
              error={attempted && accountId === null ? 'Choose where the money went.' : undefined}
            >
              <FieldLabel>Deposit to</FieldLabel>
              <Combobox
                value={accountId}
                options={accounts.map((account) => ({
                  value: account.id,
                  label: account.name,
                  detail: account.code,
                }))}
                disabled={record.isPending}
                placeholder="Search accounts…"
                onValueChange={setChosenAccount}
              />
            </Field>
            <Field
              required
              hint="Must be in an open period."
              error={attempted && date === '' ? 'Enter the date it arrived.' : undefined}
            >
              <FieldLabel>Date received</FieldLabel>
              <TextInput
                type="date"
                value={date}
                disabled={record.isPending}
                onChange={(event) => {
                  setDate(event.target.value);
                }}
              />
            </Field>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CustomerPicker({
  chosen,
  disabled,
  onChoose,
}: {
  readonly chosen: CustomerOption | null;
  readonly disabled: boolean;
  readonly onChoose: (customer: CustomerOption | null) => void;
}): ReactElement {
  const can = useCan();
  const queryClient = useQueryClient();
  const customers = useCustomerOptions(true);
  const [newName, setNewName] = useState<string | null>(null);
  // A customer just created is not in the list until it is read again.
  const options =
    chosen === null || customers.some((customer) => customer.id === chosen.id)
      ? customers
      : [chosen, ...customers];

  return (
    <>
      <Field required>
        <FieldLabel>Customer</FieldLabel>
        <Combobox
          value={chosen?.id ?? null}
          options={options.map((customer) => ({ value: customer.id, label: customer.name }))}
          disabled={disabled}
          placeholder="Search customers…"
          onValueChange={(id) => {
            onChoose(options.find((customer) => customer.id === id) ?? null);
          }}
          onCreate={
            can('contacts.write')
              ? {
                  label: (q) => (q.trim() === '' ? 'New customer' : `Create "${q.trim()}"`),
                  onSelect: (q) => {
                    setNewName(q.trim());
                  },
                }
              : undefined
          }
        />
      </Field>
      {chosen === null && (
        <p className="text-base text-text-muted">
          Choose who paid, and their unpaid invoices show here.
        </p>
      )}
      <ContactFormDialog
        contact={null}
        open={newName !== null}
        onOpenChange={(open) => {
          if (!open) setNewName(null);
        }}
        initialDisplayName={newName ?? ''}
        initialIsCustomer
        onCreated={(created) => {
          void queryClient.invalidateQueries({ queryKey: customerOptionsKey });
          onChoose({ id: created.id, name: created.displayName });
        }}
      />
    </>
  );
}

function CustomerCard({
  name,
  date,
  plan,
  entry,
  disabled,
  onChange,
}: {
  readonly name: string;
  readonly date: string;
  readonly plan: ReceiptPlan;
  readonly entry: CustomerEntry;
  readonly disabled: boolean;
  readonly onChange: (patch: Partial<CustomerEntry>) => void;
}): ReactElement {
  const over = BigInt(plan.leftover) > 0n;

  return (
    <section
      aria-label={`Payment from ${name}`}
      className="flex flex-col gap-3 rounded-lg border border-border p-3"
    >
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 break-words font-semibold text-text">{name}</p>
        <div className="w-32 shrink-0">
          <MoneyInput
            aria-label={`Amount received from ${name}`}
            value={plan.amount}
            disabled={disabled}
            onValueChange={(typed) => {
              onChange({ typed });
            }}
          />
        </div>
      </div>

      {plan.lines.map(({ invoice, applied, left }) => (
        <div key={invoice.invoiceId}>
          <div className="flex justify-between gap-3 text-base text-text">
            <div className="min-w-0">
              <p className="truncate">
                {invoice.documentNumber === null ? 'Invoice' : numberLabel(invoice.documentNumber)}
              </p>
              <p className="text-sm text-text-subtle">{formatMoney(invoice.outstanding)} owed</p>
            </div>
            <div className="text-right">
              <p className="font-mono tabular-nums">{formatMoney(applied)}</p>
              <p className="text-sm text-text-subtle">
                {left === '0' ? 'Paid in full' : `${formatMoney(left)} left`}
              </p>
            </div>
          </div>
          {/* A discount ends before the due date, so a late invoice is not worth asking about. */}
          {date !== '' && invoice.dueDate !== null && invoice.dueDate >= date && (
            <DiscountHint targetId={invoice.invoiceId} asOfDate={date} />
          )}
        </div>
      ))}

      {plan.creditOffered !== '0' && (
        <label className="flex min-h-[44px] items-center gap-2 text-base text-text md:min-h-7">
          <input
            type="checkbox"
            checked={entry.useCredit}
            disabled={disabled}
            className="size-4 shrink-0 rounded-sm border border-control accent-accent"
            onChange={() => {
              onChange({ useCredit: !entry.useCredit });
            }}
          />
          <span className="flex-1">Use their credit note</span>
          <span className="font-mono tabular-nums">{formatMoney(`-${plan.creditOffered}`)}</span>
        </label>
      )}

      {plan.lines.length === 0 ? (
        <p className="text-sm text-text-muted">
          {name} has no unpaid invoices. The whole amount stays as a credit for them.
        </p>
      ) : (
        over && (
          <p className="text-sm text-text-muted">
            {formatMoney(plan.leftover)} more than they owe here. It stays as a credit for {name}.
          </p>
        )
      )}

      <Field>
        <FieldLabel>Reference</FieldLabel>
        <TextInput
          value={entry.reference}
          disabled={disabled}
          autoComplete="off"
          placeholder="Check number or transfer ID"
          onChange={(event) => {
            onChange({ reference: event.target.value });
          }}
        />
      </Field>
    </section>
  );
}
