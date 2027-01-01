import type { ReactElement } from 'react';
import { useId, useState } from 'react';
import { Link } from 'react-router-dom';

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
  Select,
  TextInput,
  formatMoney,
  useToast,
} from '../../components';
import { formatDate, todayLocal } from '../../lib/dates';
import { isZeroAmount, sumMinorUnits } from './amounts';
import { DisbursementDetailsDialog } from './disbursement-details-dialog';
import { groupByPayee, planPayee, requestFor } from './plan';
import type { CreditOffer, DiscountOffer, LineProblem, PanelBill, PayeePlan } from './plan';
import {
  RAIL_OPTIONS,
  issueFailureMessage,
  useBankAccountOptions,
  useIntentKey,
  useIssuePendingPayments,
  useOffers,
  usePayBills,
  usePendingPayments,
} from './queries';
import type { IssueResult, PendingPayment, Rail } from './queries';

/**
 * Paying bills, from wherever they were picked (D-UX-16).
 *
 * ## "Pay now" is two writes, on purpose
 *
 * It queues the payments and then issues them, through the two endpoints that already do each
 * (D-64, D-65), so there is one way a payment is made and the clerk-and-controller split
 * (D-109) needs no exception: without `disbursements.issue` the second write is not offered.
 * What that costs is a gap in which the first has landed and the second has not. The panel
 * says so when it happens, keeps what was created, and "Try again" issues those same payments
 * rather than creating more.
 *
 * ## The bills are a snapshot
 *
 * Creating a payment reserves its bills, and the list behind this panel refetches at once. The
 * panel keeps the bills it was opened with, so it does not empty itself half-way through.
 */
export interface PayPanelProps {
  readonly bills: readonly PanelBill[];
  readonly onClose: () => void;
  /** After any payment was created, issued or not. */
  readonly onPaid: () => void;
}

interface PayeeSettings {
  readonly rail: Rail;
  readonly memo: string;
}

const DEFAULT_SETTINGS: PayeeSettings = { rail: 'check', memo: '' };

const PROBLEM: Readonly<Record<LineProblem, (bill: PanelBill) => string>> = {
  missing: () => 'Enter an amount.',
  zero: () => 'Enter more than $0.00.',
  too_much: (bill) => `Enter ${formatMoney(bill.outstanding)} or less.`,
};

export function billLabel(bill: Pick<PanelBill, 'reference' | 'documentNumber'>): string {
  if (bill.reference !== null && bill.reference !== '') return bill.reference;
  return bill.documentNumber === null ? 'Bill' : `Bill #${bill.documentNumber}`;
}

function countOf(count: number, noun: string): string {
  return `${String(count)} ${noun}${count === 1 ? '' : 's'}`;
}

export function PayPanel({ bills: opened, onClose, onPaid }: PayPanelProps): ReactElement {
  const [bills] = useState(opened);
  const formId = useId();
  const can = useCan();
  const mayIssue = can('disbursements.issue');
  const toast = useToast();

  const [amounts, setAmounts] = useState<ReadonlyMap<string, string | null>>(
    () => new Map(bills.map((bill) => [bill.billId, bill.outstanding])),
  );
  const [declinedDiscounts, setDeclinedDiscounts] = useState<ReadonlySet<string>>(new Set());
  const [declinedCredits, setDeclinedCredits] = useState<ReadonlySet<string>>(new Set());
  const [settings, setSettings] = useState<ReadonlyMap<string, PayeeSettings>>(new Map());
  const [chosenAccount, setChosenAccount] = useState<string | null>(null);
  const [date, setDate] = useState(() => todayLocal());
  const [attempted, setAttempted] = useState(false);
  const [editingDetails, setEditingDetails] = useState<PanelBill | null>(null);
  /** Payments that exist but are not issued, after an issue that did not answer. */
  const [stranded, setStranded] = useState<readonly PendingPayment[] | null>(null);
  const [outcome, setOutcome] = useState<{
    readonly payments: readonly PendingPayment[];
    readonly result: IssueResult;
  } | null>(null);

  const groups = groupByPayee(bills);
  const offers = useOffers(
    groups.flatMap((group) => (group[0] === undefined ? [] : [group[0].contactId])),
    bills.map((bill) => bill.billId),
    date,
  );
  const queue = usePendingPayments('open', can('pending_payments.read'));
  const bankAccounts = useBankAccountOptions();
  const create = usePayBills();
  const issue = useIssuePendingPayments();
  const createKey = useIntentKey();
  const issueKey = useIntentKey();
  const busy = create.isPending || issue.isPending;

  // With one account there is nothing to choose.
  const bankAccountId =
    chosenAccount ?? (bankAccounts.length === 1 ? (bankAccounts[0]?.id ?? null) : null);

  // A credit a waiting payment already names is spoken for, though nothing is applied yet.
  const heldCredits = new Set(
    (queue.data ?? []).flatMap((payment) =>
      payment.intents.map((intent) => intent.appliedVendorCreditId),
    ),
  );
  const discounts = new Map<string, DiscountOffer>(
    [...offers.discountsByBill].map(([billId, offer]) => [
      billId,
      { amount: offer.discountAmountMinor, accountId: offer.accountId },
    ]),
  );

  const plans = groups.map((group) => {
    const contactId = group[0]?.contactId ?? '';
    const credits = (offers.creditsByVendor.get(contactId) ?? [])
      .filter((credit) => !heldCredits.has(credit.id))
      .map((credit): CreditOffer => ({
        id: credit.id,
        number: credit.reference ?? credit.documentNumber,
        outstanding: credit.settlement.outstanding,
      }));
    const plan = planPayee(
      group.map((bill) => ({
        bill,
        settle: amounts.get(bill.billId) ?? null,
        offer: discounts.get(bill.billId) ?? null,
        takeDiscount: !declinedDiscounts.has(bill.billId),
      })),
      credits,
      declinedCredits,
    );
    return { contactId, name: group[0]?.payeeName ?? '', plan };
  });

  const total = sumMinorUnits(plans.map((entry) => entry.plan.cash));
  const settingsFor = (contactId: string): PayeeSettings =>
    settings.get(contactId) ?? DEFAULT_SETTINGS;
  const title = bills.length === 1 ? 'Pay bill' : `Pay ${countOf(bills.length, 'bill')}`;

  async function issueAll(payments: readonly PendingPayment[]): Promise<void> {
    const ids = payments.map((payment) => payment.id);
    let result: IssueResult;
    try {
      result = await issue.mutateAsync({
        pendingPaymentIds: ids,
        date,
        idempotencyKey: issueKey(`pay-now:${date}:${ids.join(',')}`),
      });
    } catch {
      setStranded(payments);
      return;
    }
    setStranded(null);
    if (result.outcomes.every((entry) => entry.status === 'issued')) {
      const paid = sumMinorUnits(payments.map((payment) => payment.totalAmount));
      toast.success(`${countOf(payments.length, 'payment')} made for ${formatMoney(paid)}`);
      onPaid();
      onClose();
      return;
    }
    setOutcome({ payments, result });
  }

  async function submit(now: boolean): Promise<void> {
    setAttempted(true);
    if (bankAccountId === null || (now && date === '') || offers.isPending) return;
    const payments = plans.map((entry) =>
      requestFor(entry.plan, discounts, { bankAccountId, ...settingsFor(entry.contactId) }),
    );
    if (!payments.every((payment) => payment !== null)) return;

    let created: readonly PendingPayment[];
    try {
      created = await create.mutateAsync({
        payments,
        idempotencyKey: createKey(JSON.stringify(payments)),
      });
    } catch {
      return; // Shown from `create.error`; nothing was created.
    }
    if (now) {
      await issueAll(created);
      return;
    }
    toast.success(
      `${countOf(created.length, 'payment')} for ${formatMoney(total)} waiting to be issued`,
    );
    onPaid();
    onClose();
  }

  function close(): void {
    if (busy) return;
    if (stranded !== null || outcome !== null) onPaid();
    onClose();
  }

  if (outcome !== null) {
    return (
      <Dialog open onOpenChange={close}>
        <Outcome payments={outcome.payments} result={outcome.result} onDone={close} />
      </Dialog>
    );
  }

  return (
    <>
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open) close();
        }}
      >
        <DialogContent
          title={title}
          placement="side"
          footer={
            <div className="flex w-full flex-col gap-3">
              <p className="flex items-baseline justify-between gap-3 text-md font-semibold text-text">
                <span>Total to pay</span>
                <span className="font-mono tabular-nums">{formatMoney(total)}</span>
              </p>
              {stranded === null ? (
                <div className="flex flex-wrap justify-end gap-2">
                  {mayIssue ? (
                    <>
                      <Button
                        disabled={busy || offers.isPending}
                        onClick={() => {
                          void submit(false);
                        }}
                      >
                        Issue later
                      </Button>
                      <Button
                        type="submit"
                        form={formId}
                        variant="primary"
                        disabled={offers.isPending}
                        loading={busy}
                      >
                        Pay now
                      </Button>
                    </>
                  ) : (
                    <Button
                      type="submit"
                      form={formId}
                      variant="primary"
                      disabled={offers.isPending}
                      loading={busy}
                    >
                      Send to be issued
                    </Button>
                  )}
                </div>
              ) : (
                <div className="flex flex-wrap justify-end gap-2">
                  <Button disabled={busy} onClick={close}>
                    Leave them waiting
                  </Button>
                  <Button
                    variant="primary"
                    loading={busy}
                    onClick={() => {
                      void issueAll(stranded);
                    }}
                  >
                    Try again
                  </Button>
                </div>
              )}
            </div>
          }
        >
          <form
            id={formId}
            noValidate
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              void submit(mayIssue);
            }}
          >
            {create.isError && <ErrorBanner error={create.error} />}
            {stranded !== null && (
              <>
                <ErrorBanner error={issue.error} />
                <p role="alert" className="text-base text-text">
                  {stranded.length === 1 ? 'The payment was' : 'The payments were'} created but not
                  issued, so nothing has been paid. Try again, or issue{' '}
                  {stranded.length === 1 ? 'it' : 'them'} later from Payments.
                </p>
              </>
            )}

            {plans.map(({ contactId, name, plan }) => (
              <PayeeCard
                key={contactId}
                name={name}
                plan={plan}
                amounts={amounts}
                offers={offers.discountsByBill}
                declinedDiscounts={declinedDiscounts}
                declinedCredits={declinedCredits}
                settings={settingsFor(contactId)}
                showProblems={attempted}
                disabled={busy || stranded !== null}
                onAmount={(billId, amount) => {
                  setAmounts((current) => new Map(current).set(billId, amount));
                }}
                onToggleDiscount={(billId) => {
                  setDeclinedDiscounts((current) => toggled(current, billId));
                }}
                onToggleCredit={(creditId) => {
                  setDeclinedCredits((current) => toggled(current, creditId));
                }}
                onSettings={(patch) => {
                  setSettings((current) =>
                    new Map(current).set(contactId, { ...settingsFor(contactId), ...patch }),
                  );
                }}
                onEditDetails={() => {
                  setEditingDetails(plan.lines[0]?.bill ?? null);
                }}
              />
            ))}

            <Field
              required
              error={
                attempted && bankAccountId === null ? 'Choose the account to pay from.' : undefined
              }
            >
              <FieldLabel>Pay from</FieldLabel>
              <Combobox
                value={bankAccountId}
                options={bankAccounts.map((account) => ({
                  value: account.id,
                  label: account.name,
                  ...(account.institutionName === null ? {} : { detail: account.institutionName }),
                }))}
                disabled={busy || stranded !== null}
                placeholder="Search bank accounts…"
                onValueChange={setChosenAccount}
              />
            </Field>

            {mayIssue && (
              <Field
                required
                hint="Must be in an open period."
                error={attempted && date === '' ? 'Enter the payment date.' : undefined}
              >
                <FieldLabel>Payment date</FieldLabel>
                <TextInput
                  type="date"
                  value={date}
                  disabled={busy || stranded !== null}
                  onChange={(event) => {
                    setDate(event.target.value);
                  }}
                />
              </Field>
            )}

            {plans.some((entry) => settingsFor(entry.contactId).rail !== 'check') && (
              <p className="text-sm text-text-muted">
                OpenBooks records ACH and wire payments. You still send the money from your bank.
              </p>
            )}
          </form>
        </DialogContent>
      </Dialog>

      <DisbursementDetailsDialog
        contactId={editingDetails?.contactId ?? null}
        vendorName={editingDetails?.payeeName ?? ''}
        onOpenChange={(open) => {
          if (!open) setEditingDetails(null);
        }}
      />
    </>
  );
}

function toggled(current: ReadonlySet<string>, id: string): ReadonlySet<string> {
  const next = new Set(current);
  if (!next.delete(id)) next.add(id);
  return next;
}

function PayeeCard({
  name,
  plan,
  amounts,
  offers,
  declinedDiscounts,
  declinedCredits,
  settings,
  showProblems,
  disabled,
  onAmount,
  onToggleDiscount,
  onToggleCredit,
  onSettings,
  onEditDetails,
}: {
  readonly name: string;
  readonly plan: PayeePlan;
  readonly amounts: ReadonlyMap<string, string | null>;
  readonly offers: ReadonlyMap<
    string,
    { readonly discountAmountMinor: string; readonly deadline: string }
  >;
  readonly declinedDiscounts: ReadonlySet<string>;
  readonly declinedCredits: ReadonlySet<string>;
  readonly settings: PayeeSettings;
  readonly showProblems: boolean;
  readonly disabled: boolean;
  readonly onAmount: (billId: string, amount: string | null) => void;
  readonly onToggleDiscount: (billId: string) => void;
  readonly onToggleCredit: (creditId: string) => void;
  readonly onSettings: (patch: Partial<PayeeSettings>) => void;
  readonly onEditDetails: () => void;
}): ReactElement {
  return (
    <section
      aria-label={`Payment to ${name}`}
      className="flex flex-col gap-3 rounded-lg border border-border p-3"
    >
      <p className="flex items-baseline justify-between gap-3 font-semibold text-text">
        <span className="min-w-0 break-words">{name}</span>
        <span className="font-mono tabular-nums">{formatMoney(plan.cash)}</span>
      </p>

      {plan.lines.map((line) => {
        const offer = offers.get(line.bill.billId);
        return (
          <div key={line.bill.billId} className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-base text-text">{billLabel(line.bill)}</p>
                <p className="text-sm text-text-subtle">
                  {formatMoney(line.bill.outstanding)} owed
                </p>
              </div>
              <div className="w-32 shrink-0">
                <MoneyInput
                  aria-label={`Amount to pay on ${billLabel(line.bill)}`}
                  value={amounts.get(line.bill.billId) ?? null}
                  disabled={disabled}
                  onValueChange={(amount) => {
                    onAmount(line.bill.billId, amount);
                  }}
                />
              </div>
            </div>
            {showProblems && line.problem !== null && (
              <p role="alert" className="text-right text-sm text-danger-text">
                {PROBLEM[line.problem](line.bill)}
              </p>
            )}
            {line.discountAvailable && offer !== undefined && (
              <Reduction
                label={`Take the discount for paying by ${formatDate(offer.deadline)}`}
                amount={offer.discountAmountMinor}
                checked={!declinedDiscounts.has(line.bill.billId)}
                disabled={disabled}
                onToggle={() => {
                  onToggleDiscount(line.bill.billId);
                }}
              />
            )}
          </div>
        );
      })}

      {plan.usableCredits.map((credit) => (
        <Reduction
          key={credit.id}
          label={`Use vendor credit${credit.number === null ? '' : ` ${credit.number}`}`}
          amount={credit.outstanding}
          checked={!declinedCredits.has(credit.id)}
          disabled={disabled}
          onToggle={() => {
            onToggleCredit(credit.id);
          }}
        />
      ))}
      {plan.tooLarge.map((credit) => (
        <p key={credit.id} className="text-sm text-text-muted">
          Vendor credit{credit.number === null ? '' : ` ${credit.number}`} (
          {formatMoney(credit.outstanding)}) is too large to use here.{' '}
          <Link
            to={`/purchases/vendor-credits/${credit.id}`}
            className="text-accent-text hover:underline"
          >
            Apply it to a bill instead
          </Link>
          .
        </p>
      ))}

      <div className="flex flex-wrap items-end gap-3">
        <Field className="w-32">
          <FieldLabel>Payment method</FieldLabel>
          <Select
            value={settings.rail}
            options={RAIL_OPTIONS}
            disabled={disabled}
            onValueChange={(value) => {
              onSettings({ rail: value as Rail });
            }}
          />
        </Field>
        <Field className="min-w-32 flex-1">
          <FieldLabel>Memo</FieldLabel>
          <TextInput
            value={settings.memo}
            disabled={disabled}
            autoComplete="off"
            onChange={(event) => {
              onSettings({ memo: event.target.value });
            }}
          />
        </Field>
      </div>
      {settings.rail !== 'check' && (
        <div>
          <Button size="sm" disabled={disabled} onClick={onEditDetails}>
            Vendor bank details
          </Button>
        </div>
      )}
    </section>
  );
}

/** Something that comes off the payment, and the choice not to take it. */
function Reduction({
  label,
  amount,
  checked,
  disabled,
  onToggle,
}: {
  readonly label: string;
  readonly amount: string;
  readonly checked: boolean;
  readonly disabled: boolean;
  readonly onToggle: () => void;
}): ReactElement {
  return (
    <label className="flex min-h-[44px] items-center gap-2 text-base text-text md:min-h-7">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        className="size-4 shrink-0 rounded-sm border border-control accent-accent"
        onChange={onToggle}
      />
      <span className="flex-1">{label}</span>
      <span className="font-mono tabular-nums">
        {isZeroAmount(amount) ? formatMoney(amount) : formatMoney(`-${amount}`)}
      </span>
    </label>
  );
}

/** Each payment's own answer, when they were not all the same (D-63: one failing stops no other). */
function Outcome({
  payments,
  result,
  onDone,
}: {
  readonly payments: readonly PendingPayment[];
  readonly result: IssueResult;
  readonly onDone: () => void;
}): ReactElement {
  const byId = new Map(payments.map((payment) => [payment.id, payment]));
  const issued = result.outcomes.filter((entry) => entry.status === 'issued').length;

  return (
    <DialogContent
      title={`${String(issued)} of ${String(result.outcomes.length)} paid`}
      description="Anything that wasn’t paid is waiting under Payments, where you can fix it and issue it."
      placement="side"
      footer={
        <Button variant="primary" onClick={onDone}>
          Done
        </Button>
      }
    >
      <ul className="flex flex-col gap-3" aria-label="Payments">
        {result.outcomes.map((entry) => {
          const payment = byId.get(entry.pendingPaymentId);
          return (
            <li key={entry.pendingPaymentId} className="flex flex-col gap-0.5 text-base">
              <span className="flex justify-between gap-3 text-text">
                <span>{payment?.vendorName ?? 'Payment'}</span>
                <span className="font-mono tabular-nums">
                  {formatMoney(payment?.totalAmount ?? '0')}
                </span>
              </span>
              {entry.status === 'issued' ? (
                <span className="text-sm text-success-text">
                  Paid{entry.checkNumber === null ? '' : `, check ${entry.checkNumber}`}
                </span>
              ) : (
                <span className="text-sm text-danger-text">{issueFailureMessage(entry.error)}</span>
              )}
            </li>
          );
        })}
      </ul>
    </DialogContent>
  );
}
