import type { ReactElement } from 'react';
import { useState } from 'react';

import { useCan } from '../../auth/use-can';
import {
  ActionMenu,
  Button,
  EmptyState,
  ErrorBanner,
  Field,
  FieldLabel,
  FilterPanel,
  PAGE_SIZES,
  Pager,
  ResponsiveTable,
  Select,
  SortHeader,
  TextInput,
  formatMoney,
  useToast,
} from '../../components';
import type { SortOrder } from '../../components';
import { cx } from '../../lib/cx';
import { daysBetween, formatDate, todayLocal } from '../../lib/dates';
import { useUrlFilters } from '../../lib/use-url-filters';
import { useIsCompact } from '../../lib/use-viewport';
import { sumMinorUnits } from '../pay-bills/amounts';
import { BatchIssueDialog } from '../pay-bills/batch-issue-dialog';
import { CancelDialog } from '../pay-bills/cancel-dialog';
import { IssueDialog } from '../pay-bills/issue-dialog';
import type { PendingPayment, Rail } from '../pay-bills/queries';
import {
  RAIL_OPTIONS,
  railLabel,
  useBankAccountOptions,
  useIntentKey,
  usePendingPayments,
  useUpdatePendingPayment,
} from '../pay-bills/queries';
import { TD_CLASSES, TH_CLASSES } from '../settings/section';
import { PAYMENT_FILTER_DEFAULTS } from './payments-queries';

type SortKey = 'payee' | 'due' | 'rail' | 'amount';

const SORT_KEYS: readonly SortKey[] = ['payee', 'due', 'rail', 'amount'];

const METHOD_OPTIONS = [{ value: 'any', label: 'Any method' }, ...RAIL_OPTIONS];

const DUE_OPTIONS = [
  { value: 'any', label: 'Any due date' },
  { value: '7', label: 'Due within 7 days' },
  { value: '14', label: 'Due within 14 days' },
];

const SORT_OPTIONS = [
  { value: 'due:asc', label: 'Bill due, earliest first' },
  { value: 'due:desc', label: 'Bill due, latest first' },
  { value: 'payee:asc', label: 'Pay to, A to Z' },
  { value: 'payee:desc', label: 'Pay to, Z to A' },
  { value: 'rail:asc', label: 'Method, A to Z' },
  { value: 'rail:desc', label: 'Method, Z to A' },
  { value: 'amount:desc', label: 'Amount, largest first' },
  { value: 'amount:asc', label: 'Amount, smallest first' },
];

const CHECKBOX_CLASSES = 'size-4 shrink-0 rounded-sm border border-control accent-accent';

const NOTHING: ReadonlySet<string> = new Set();

function dueDate(payment: PendingPayment): string | null {
  const dates = payment.intents.flatMap((intent) =>
    intent.billDueDate === null ? [] : [intent.billDueDate],
  );
  return dates.sort()[0] ?? null;
}

/** The bills the payment settles, in the vendor's own numbering where there is one. */
function billNames(payment: PendingPayment): string {
  return payment.intents
    .flatMap((intent) => {
      if (intent.billReference !== null) return [intent.billReference];
      return intent.billNumber === null ? [] : [`Bill #${intent.billNumber}`];
    })
    .join(', ');
}

function detail(payment: PendingPayment): string {
  return [billNames(payment), payment.memo ?? ''].filter((part) => part !== '').join(' · ');
}

function matchesSearch(payment: PendingPayment, term: string): boolean {
  if (term === '') return true;
  return [
    payment.vendorName,
    ...payment.intents.flatMap((intent) => [intent.billReference, intent.billNumber]),
  ].some((value) => value?.toLowerCase().includes(term) === true);
}

function compare(a: PendingPayment, b: PendingPayment, key: SortKey, order: SortOrder): number {
  const direction = order === 'asc' ? 1 : -1;
  if (key === 'due') {
    const left = dueDate(a);
    const right = dueDate(b);
    // No due date goes last whichever way the column is sorted: it is not "earliest".
    if (left === null || right === null) {
      return Number(left === null) - Number(right === null);
    }
    return direction * left.localeCompare(right);
  }
  if (key === 'amount') {
    const difference = BigInt(a.totalAmount) - BigInt(b.totalAmount);
    return direction * (difference > 0n ? 1 : difference < 0n ? -1 : 0);
  }
  return (
    direction *
    (key === 'payee'
      ? a.vendorName.localeCompare(b.vendorName)
      : railLabel(a.rail).localeCompare(railLabel(b.rail)))
  );
}

function paymentCount(count: number): string {
  return `${String(count)} ${count === 1 ? 'payment' : 'payments'}`;
}

interface RowsProps {
  readonly payments: readonly PendingPayment[];
  readonly selected: ReadonlySet<string>;
  readonly railPendingId: string | null;
  readonly canIssue: boolean;
  readonly canWrite: boolean;
  readonly onToggle: (id: string) => void;
  readonly onTogglePage: () => void;
  readonly onChangeRail: (payment: PendingPayment, rail: Rail) => void;
  readonly onIssue: (payment: PendingPayment) => void;
  readonly onCancel: (payment: PendingPayment) => void;
}

/**
 * The queue of payments not yet issued. It arrives whole in one response, which it has to:
 * a selection runs across pages, so search, filter, sort and paging all happen here.
 */
export function WaitingPayments(): ReactElement {
  const can = useCan();
  const canIssue = can('disbursements.issue');
  const canWrite = can('pending_payments.write');
  const compact = useIsCompact();
  const toast = useToast();
  const [filters, setFilters] = useUrlFilters(PAYMENT_FILTER_DEFAULTS);

  const list = usePendingPayments('open');
  const bankAccounts = useBankAccountOptions();
  const updateRail = useUpdatePendingPayment();
  const intentKey = useIntentKey();

  const [issuing, setIssuing] = useState<PendingPayment | null>(null);
  const [cancelling, setCancelling] = useState<PendingPayment | null>(null);
  // A copy taken when the dialog opens: issued payments leave the queue while the dialog
  // is still naming them in its outcomes.
  const [batch, setBatch] = useState<readonly PendingPayment[] | null>(null);
  const [railPendingId, setRailPendingId] = useState<string | null>(null);
  const [pageSize, setPageSize] = useState<number>(PAGE_SIZES[0]);

  const sort = SORT_KEYS.find((key) => key === filters.sort) ?? 'due';
  const order: SortOrder = filters.order === 'desc' ? 'desc' : 'asc';
  const term = filters.q.trim().toLowerCase();
  const rail = RAIL_OPTIONS.find((option) => option.value === filters.rail)?.value ?? null;
  const dueWithin = filters.due === '7' ? 7 : filters.due === '14' ? 14 : null;

  const filterKey = JSON.stringify([term, rail, dueWithin]);
  const pageKey = JSON.stringify([filterKey, sort, order, pageSize]);

  const [selection, setSelection] = useState({ key: filterKey, ids: NOTHING });
  // A selection made under other filters includes rows that can no longer be seen.
  if (selection.key !== filterKey) setSelection({ key: filterKey, ids: NOTHING });
  const [paging, setPaging] = useState({ key: pageKey, page: 0 });

  const today = todayLocal();
  const matches = (list.data ?? [])
    .filter((payment) => {
      if (!matchesSearch(payment, term)) return false;
      if (rail !== null && payment.rail !== rail) return false;
      if (dueWithin === null) return true;
      const due = dueDate(payment);
      return due !== null && daysBetween(today, due) <= dueWithin;
    })
    .sort((a, b) => compare(a, b, sort, order) || a.vendorName.localeCompare(b.vendorName));

  const lastPage = Math.max(0, Math.ceil(matches.length / pageSize) - 1);
  const page = Math.min(paging.key === pageKey ? paging.page : 0, lastPage);
  const rows = matches.slice(page * pageSize, (page + 1) * pageSize);

  const selectedPayments = matches.filter((payment) => selection.ids.has(payment.id));
  const selected: ReadonlySet<string> = new Set(selectedPayments.map((payment) => payment.id));
  const pageSelected = rows.length > 0 && rows.every((payment) => selected.has(payment.id));

  function select(ids: ReadonlySet<string>): void {
    setSelection({ key: filterKey, ids });
  }

  function toggle(id: string): void {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    select(next);
  }

  function togglePage(): void {
    const next = new Set(selected);
    for (const payment of rows) {
      if (pageSelected) next.delete(payment.id);
      else next.add(payment.id);
    }
    select(next);
  }

  function changeRail(payment: PendingPayment, next: Rail): void {
    setRailPendingId(payment.id);
    updateRail.mutate(
      {
        pendingPaymentId: payment.id,
        patch: { rail: next },
        idempotencyKey: intentKey(`rail:${payment.id}:${next}`),
      },
      {
        onSuccess: () => {
          toast.success(`Payment method changed to ${railLabel(next)}`);
        },
        onSettled: () => {
          setRailPendingId(null);
        },
      },
    );
  }

  const activeFilters = Number(rail !== null) + Number(dueWithin !== null);
  const filtered = term !== '' || activeFilters > 0;

  const rowsProps: RowsProps = {
    payments: rows,
    selected,
    railPendingId,
    canIssue,
    canWrite,
    onToggle: toggle,
    onTogglePage: togglePage,
    onChangeRail: changeRail,
    onIssue: setIssuing,
    onCancel: setCancelling,
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field className="w-64">
          <FieldLabel>Search</FieldLabel>
          <TextInput
            type="search"
            placeholder="Vendor or bill number"
            value={filters.q}
            onChange={(event) => {
              setFilters({ q: event.target.value });
            }}
          />
        </Field>
        <FilterPanel activeCount={activeFilters}>
          <Field className="w-44">
            <FieldLabel>Payment method</FieldLabel>
            <Select
              value={rail ?? 'any'}
              options={METHOD_OPTIONS}
              onValueChange={(value) => {
                setFilters({ rail: value === 'any' ? '' : value });
              }}
            />
          </Field>
          <Field className="w-48">
            <FieldLabel>Due date</FieldLabel>
            <Select
              value={dueWithin === null ? 'any' : String(dueWithin)}
              options={DUE_OPTIONS}
              onValueChange={(value) => {
                setFilters({ due: value === 'any' ? '' : value });
              }}
            />
          </Field>
          {compact && (
            <Field className="w-56">
              <FieldLabel>Sort by</FieldLabel>
              <Select
                value={`${sort}:${order}`}
                options={SORT_OPTIONS}
                onValueChange={(value) => {
                  const [nextSort = '', nextOrder = ''] = value.split(':');
                  setFilters({ sort: nextSort, order: nextOrder });
                }}
              />
            </Field>
          )}
        </FilterPanel>
      </div>

      {list.isError && (
        <ErrorBanner
          error={list.error}
          onRetry={() => {
            void list.refetch();
          }}
        />
      )}
      {updateRail.isError && <ErrorBanner error={updateRail.error} />}

      {list.isPending && (
        <p role="status" className="p-4 text-center text-text-muted">
          Loading…
        </p>
      )}

      {list.data !== undefined && matches.length === 0 && (
        <EmptyState
          title="No payments waiting"
          body="When you pay a bill and choose to issue it later, it waits here."
          {...(filtered && list.data.length > 0
            ? {
                filtered: {
                  onClear: () => {
                    setFilters({ q: '', rail: '', due: '' });
                  },
                },
              }
            : {})}
        />
      )}

      {matches.length > 0 && (
        <>
          <p className="text-sm tabular-nums text-text-muted">
            {paymentCount(matches.length)} to issue ·{' '}
            <span className="font-mono">
              {formatMoney(sumMinorUnits(matches.map((payment) => payment.totalAmount)))}
            </span>
          </p>

          {canIssue && selectedPayments.length > 0 && (
            <div
              role="group"
              aria-label="Selected payments"
              // The negative offset cancels `#main`'s padding, which rows would show through.
              className="sticky -top-4 z-20 flex flex-wrap items-center gap-3 rounded-lg border border-border bg-surface-selected p-3 shadow-overlay md:-top-6"
            >
              <p role="status" className="text-sm font-medium tabular-nums text-text">
                {paymentCount(selectedPayments.length)} selected ·{' '}
                <span className="font-mono">
                  {formatMoney(
                    sumMinorUnits(selectedPayments.map((payment) => payment.totalAmount)),
                  )}
                </span>
              </p>
              {pageSelected && selectedPayments.length < matches.length && (
                <Button
                  variant="ghost"
                  className="min-h-[44px] md:min-h-0"
                  onClick={() => {
                    select(new Set(matches.map((payment) => payment.id)));
                  }}
                >
                  Select all {matches.length}
                </Button>
              )}
              <div className="ml-auto flex gap-2">
                <Button
                  className="min-h-[44px] md:min-h-0"
                  onClick={() => {
                    select(NOTHING);
                  }}
                >
                  Clear
                </Button>
                <Button
                  variant="primary"
                  className="min-h-[44px] md:min-h-0"
                  onClick={() => {
                    setBatch(selectedPayments);
                  }}
                >
                  Issue {paymentCount(selectedPayments.length)}
                </Button>
              </div>
            </div>
          )}

          {compact ? (
            <WaitingCards {...rowsProps} />
          ) : (
            <WaitingTable
              {...rowsProps}
              sort={sort}
              order={order}
              onSort={(key, next) => {
                setFilters({ sort: key, order: next });
              }}
            />
          )}

          <Pager
            page={page}
            pageSize={pageSize}
            count={rows.length}
            total={matches.length}
            hasNext={page < lastPage}
            onPrevious={() => {
              setPaging({ key: pageKey, page: page - 1 });
            }}
            onNext={() => {
              setPaging({ key: pageKey, page: page + 1 });
            }}
            onPageSize={setPageSize}
          />
        </>
      )}

      <IssueDialog
        payment={issuing}
        bankAccounts={bankAccounts}
        onOpenChange={(open) => {
          if (!open) setIssuing(null);
        }}
      />
      <CancelDialog
        payment={cancelling}
        onOpenChange={(open) => {
          if (!open) setCancelling(null);
        }}
      />
      <BatchIssueDialog
        payments={batch ?? []}
        bankAccounts={bankAccounts}
        open={batch !== null}
        onOpenChange={(open) => {
          if (open) return;
          setBatch(null);
          select(NOTHING);
        }}
      />
    </div>
  );
}

function PageCheckbox({
  payments,
  selected,
  onTogglePage,
}: Pick<RowsProps, 'payments' | 'selected' | 'onTogglePage'>): ReactElement {
  const count = payments.filter((payment) => selected.has(payment.id)).length;
  return (
    <input
      type="checkbox"
      aria-label="Select all payments on this page"
      className={CHECKBOX_CLASSES}
      checked={count > 0 && count === payments.length}
      ref={(input) => {
        if (input !== null) input.indeterminate = count > 0 && count < payments.length;
      }}
      onChange={onTogglePage}
    />
  );
}

function RailSelect({
  payment,
  railPendingId,
  canWrite,
  onChangeRail,
}: Pick<RowsProps, 'railPendingId' | 'canWrite' | 'onChangeRail'> & {
  readonly payment: PendingPayment;
}): ReactElement {
  if (!canWrite) return <span>{railLabel(payment.rail)}</span>;
  return (
    <Select
      aria-label={`Payment method for the payment to ${payment.vendorName}`}
      value={payment.rail}
      options={RAIL_OPTIONS}
      disabled={railPendingId === payment.id}
      onValueChange={(value) => {
        onChangeRail(payment, value as Rail);
      }}
    />
  );
}

function WaitingTable({
  sort,
  order,
  onSort,
  ...props
}: RowsProps & {
  readonly sort: SortKey;
  readonly order: SortOrder;
  readonly onSort: (key: SortKey, order: SortOrder) => void;
}): ReactElement {
  const { payments, selected, canIssue, canWrite, onToggle, onIssue, onCancel } = props;
  const heading = { active: sort, order, onSort };

  return (
    <ResponsiveTable>
      <table className="w-full border-collapse text-left text-base">
        <caption className="sr-only">Payments waiting to be issued</caption>
        <thead>
          <tr>
            {canIssue && (
              <th scope="col" className={cx(TH_CLASSES, 'w-10')}>
                <label className="flex size-6 items-center justify-center">
                  <PageCheckbox {...props} />
                </label>
              </th>
            )}
            <SortHeader {...heading} sortKey="payee" className={TH_CLASSES}>
              Pay to
            </SortHeader>
            <SortHeader {...heading} sortKey="due" className={TH_CLASSES}>
              Bill due
            </SortHeader>
            <SortHeader {...heading} sortKey="rail" className={TH_CLASSES}>
              Method
            </SortHeader>
            <SortHeader {...heading} sortKey="amount" align="right" className={TH_CLASSES}>
              Amount
            </SortHeader>
            <th scope="col" className={TH_CLASSES}>
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {payments.map((payment) => (
            <tr key={payment.id}>
              {canIssue && (
                <td className={TD_CLASSES}>
                  <label className="flex size-6 items-center justify-center">
                    <input
                      type="checkbox"
                      aria-label={`Select the payment to ${payment.vendorName}`}
                      className={CHECKBOX_CLASSES}
                      checked={selected.has(payment.id)}
                      onChange={() => {
                        onToggle(payment.id);
                      }}
                    />
                  </label>
                </td>
              )}
              <td className={TD_CLASSES}>
                <span className="block">{payment.vendorName}</span>
                <span className="block text-sm text-text-subtle">{detail(payment)}</span>
              </td>
              <td className={cx(TD_CLASSES, 'whitespace-nowrap tabular-nums')}>
                {formatDate(dueDate(payment))}
              </td>
              <td className={cx(TD_CLASSES, 'w-32')}>
                <RailSelect {...props} payment={payment} />
              </td>
              <td className={cx(TD_CLASSES, 'text-right font-mono tabular-nums')}>
                {formatMoney(payment.totalAmount)}
              </td>
              <td className={TD_CLASSES}>
                <div className="flex justify-end gap-1">
                  {canIssue && (
                    <Button
                      size="sm"
                      onClick={() => {
                        onIssue(payment);
                      }}
                    >
                      Issue
                    </Button>
                  )}
                  {canWrite && (
                    <ActionMenu
                      size="sm"
                      aria-label={`More actions for the payment to ${payment.vendorName}`}
                      items={[
                        {
                          label: 'Cancel payment',
                          tone: 'danger',
                          onSelect: () => {
                            onCancel(payment);
                          },
                        },
                      ]}
                    />
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </ResponsiveTable>
  );
}

function WaitingCards(props: RowsProps): ReactElement {
  const { payments, selected, canIssue, canWrite, onToggle, onIssue, onCancel } = props;

  return (
    <div className="flex flex-col gap-3">
      {canIssue && (
        <label className="flex min-h-[44px] items-center gap-3 px-3 text-sm text-text">
          <PageCheckbox {...props} />
          Select this page
        </label>
      )}
      <ul className="flex flex-col gap-3" aria-label="Payments waiting to be issued">
        {payments.map((payment) => (
          <li
            key={payment.id}
            className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-3"
          >
            <label className="flex min-h-[44px] items-center gap-3">
              {canIssue && (
                <input
                  type="checkbox"
                  aria-label={`Select the payment to ${payment.vendorName}`}
                  className={CHECKBOX_CLASSES}
                  checked={selected.has(payment.id)}
                  onChange={() => {
                    onToggle(payment.id);
                  }}
                />
              )}
              <span className="font-medium text-text">{payment.vendorName}</span>
            </label>
            {detail(payment) !== '' && (
              <p className="text-sm text-text-subtle">{detail(payment)}</p>
            )}

            <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
              <div>
                <dt className="text-text-subtle">Bill due</dt>
                <dd className="tabular-nums text-text">{formatDate(dueDate(payment))}</dd>
              </div>
              <div>
                <dt className="text-text-subtle">Amount</dt>
                <dd className="font-mono tabular-nums text-text">
                  {formatMoney(payment.totalAmount)}
                </dd>
              </div>
              <div className="col-span-2">
                <dt className="text-text-subtle">Method</dt>
                <dd className="text-text">
                  <RailSelect {...props} payment={payment} />
                </dd>
              </div>
            </dl>

            {(canIssue || canWrite) && (
              <div className="flex gap-2">
                {canIssue && (
                  <Button
                    className="min-h-[44px] flex-1"
                    onClick={() => {
                      onIssue(payment);
                    }}
                  >
                    Issue
                  </Button>
                )}
                {canWrite && (
                  <ActionMenu
                    aria-label={`More actions for the payment to ${payment.vendorName}`}
                    items={[
                      {
                        label: 'Cancel payment',
                        tone: 'danger',
                        onSelect: () => {
                          onCancel(payment);
                        },
                      },
                    ]}
                  />
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
