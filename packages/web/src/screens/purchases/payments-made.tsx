import type { ReactElement } from 'react';
import { useEffect, useState } from 'react';

import { useCan } from '../../auth/use-can';
import {
  Button,
  EmptyState,
  ErrorBanner,
  Field,
  FieldLabel,
  FilterPanel,
  PAGE_SIZES,
  Pager,
  Pill,
  ResponsiveTable,
  Select,
  SortHeader,
  TextInput,
  formatMoney,
} from '../../components';
import type { SortOrder } from '../../components';
import { cx } from '../../lib/cx';
import { formatDate, todayLocal } from '../../lib/dates';
import { useCursorPages } from '../../lib/use-cursor-pages';
import { useDebouncedText } from '../../lib/use-debounced-text';
import { useUrlFilters } from '../../lib/use-url-filters';
import { useIsCompact } from '../../lib/use-viewport';
import { PaymentDetail } from '../money-in/payment-detail';
import { RAIL_OPTIONS, railLabel } from '../pay-bills/queries';
import { TD_CLASSES, TH_CLASSES } from '../settings/section';
import { PAYMENT_FILTER_DEFAULTS, daysBefore, useVendorPayments } from './payments-queries';
import type { VendorPayment, VendorPaymentQuery } from './payments-queries';

type SortKey = NonNullable<VendorPaymentQuery['sort']>;

const SORT_KEYS: readonly SortKey[] = ['date', 'payee', 'rail', 'status', 'amount'];

const METHOD_OPTIONS = [{ value: 'any', label: 'Any method' }, ...RAIL_OPTIONS];

const DATE_OPTIONS = [
  { value: 'any', label: 'Any date' },
  { value: '30', label: 'Last 30 days' },
  { value: '90', label: 'Last 90 days' },
];

const STATUS_OPTIONS = [
  { value: 'any', label: 'Any status' },
  { value: 'recorded', label: 'Issued' },
  { value: 'void', label: 'Void' },
];

const SORT_OPTIONS = [
  { value: 'date:desc', label: 'Date, newest first' },
  { value: 'date:asc', label: 'Date, oldest first' },
  { value: 'payee:asc', label: 'Paid to, A to Z' },
  { value: 'payee:desc', label: 'Paid to, Z to A' },
  { value: 'rail:asc', label: 'Method, A to Z' },
  { value: 'rail:desc', label: 'Method, Z to A' },
  { value: 'status:asc', label: 'Status, A to Z' },
  { value: 'status:desc', label: 'Status, Z to A' },
  { value: 'amount:desc', label: 'Amount, largest first' },
  { value: 'amount:asc', label: 'Amount, smallest first' },
];

function billNames(payment: VendorPayment): string {
  return payment.bills
    .flatMap((bill) => {
      if (bill.reference !== null) return [bill.reference];
      return bill.documentNumber === null ? [] : [`Bill #${bill.documentNumber}`];
    })
    .join(', ');
}

function methodText({ rail, reference }: VendorPayment): string {
  // A payment recorded by hand has no method; its reference is the only clue to how.
  if (rail === null) return reference ?? '—';
  if (rail === 'check' && reference !== null) return `Check ${reference}`;
  return railLabel(rail);
}

function StatusPill({ status }: { readonly status: VendorPayment['status'] }): ReactElement {
  return status === 'void' ? <Pill tone="muted">Void</Pill> : <Pill tone="positive">Issued</Pill>;
}

interface Opened {
  readonly id: string;
  readonly voiding: boolean;
}

interface RowsProps {
  readonly payments: readonly VendorPayment[];
  readonly canVoid: boolean;
  readonly onOpen: (opened: Opened) => void;
}

/** Every payment that has gone out. The list grows without end, so the server does the work. */
export function PaymentsMade(): ReactElement {
  const can = useCan();
  const canVoid = can('payments_made.write');
  const compact = useIsCompact();
  const [filters, setFilters] = useUrlFilters(PAYMENT_FILTER_DEFAULTS);
  const [term, setTerm] = useDebouncedText(filters.q, (q) => {
    setFilters({ q });
  });
  const [pageSize, setPageSize] = useState<number>(PAGE_SIZES[0]);
  const [opened, setOpened] = useState<Opened | null>(null);

  const sort = SORT_KEYS.find((key) => key === filters.sort) ?? 'date';
  const order: SortOrder =
    filters.order === 'asc' || filters.order === 'desc'
      ? filters.order
      : sort === 'date' || sort === 'amount'
        ? 'desc'
        : 'asc';
  const rail = RAIL_OPTIONS.find((option) => option.value === filters.rail)?.value;
  const status =
    filters.status === 'recorded' || filters.status === 'void' ? filters.status : undefined;
  const days = filters.dates === '30' ? 30 : filters.dates === '90' ? 90 : null;
  const search = filters.q.trim();

  const criteria: VendorPaymentQuery = {
    ...(search === '' ? {} : { q: search }),
    ...(rail === undefined ? {} : { rail }),
    ...(status === undefined ? {} : { status }),
    ...(days === null ? {} : { from: daysBefore(todayLocal(), days) }),
    sort,
    order,
    limit: pageSize,
  };
  const pages = useCursorPages(JSON.stringify(criteria));
  const list = useVendorPayments({
    ...criteria,
    ...(pages.cursor === undefined ? {} : { cursor: pages.cursor }),
  });

  const data = list.data;
  const payments = data?.items ?? [];

  // Voiding under a status filter can take the last row off a later page.
  const emptiedPage = pages.page > 0 && !list.isPlaceholderData && data?.items.length === 0;
  const { previous } = pages;
  useEffect(() => {
    if (emptiedPage) previous();
  }, [emptiedPage, previous]);

  const activeFilters =
    Number(rail !== undefined) + Number(status !== undefined) + Number(days !== null);
  const filtered = search !== '' || activeFilters > 0;
  const rowsProps: RowsProps = { payments, canVoid, onOpen: setOpened };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field className="w-64">
          <FieldLabel>Search</FieldLabel>
          <TextInput
            type="search"
            placeholder="Vendor, bill or check number"
            value={term}
            onChange={(event) => {
              setTerm(event.target.value);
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
          <Field className="w-44">
            <FieldLabel>Dates</FieldLabel>
            <Select
              value={days === null ? 'any' : String(days)}
              options={DATE_OPTIONS}
              onValueChange={(value) => {
                setFilters({ dates: value === 'any' ? '' : value });
              }}
            />
          </Field>
          <Field className="w-40">
            <FieldLabel>Status</FieldLabel>
            <Select
              value={status ?? 'any'}
              options={STATUS_OPTIONS}
              onValueChange={(value) => {
                setFilters({ status: value === 'any' ? '' : value });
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

      {list.isPending && (
        <p role="status" className="p-4 text-center text-text-muted">
          Loading…
        </p>
      )}

      {data !== undefined && data.total === 0 && (
        <EmptyState
          title="No payments yet"
          {...(filtered
            ? {
                filtered: {
                  onClear: () => {
                    setFilters({ q: '', rail: '', dates: '', status: '' });
                  },
                },
              }
            : {})}
        />
      )}

      {data !== undefined && data.total > 0 && (
        <>
          <p className="text-sm tabular-nums text-text-muted">
            {data.total} {data.total === 1 ? 'payment' : 'payments'} ·{' '}
            <span className="font-mono">{formatMoney(data.totalAmount)}</span>
            {data.hasVoided && status !== 'void' && ', not counting voided ones'}
          </p>

          {compact ? (
            <MadeCards {...rowsProps} />
          ) : (
            <MadeTable
              {...rowsProps}
              sort={sort}
              order={order}
              onSort={(key, next) => {
                setFilters({ sort: key, order: next });
              }}
            />
          )}

          <Pager
            page={pages.page}
            pageSize={pageSize}
            count={payments.length}
            total={data.total}
            hasNext={data.nextCursor !== null}
            busy={list.isPlaceholderData}
            onPrevious={pages.previous}
            onNext={() => {
              if (data.nextCursor !== null) pages.next(data.nextCursor);
            }}
            onPageSize={setPageSize}
          />
        </>
      )}

      {opened !== null && (
        <PaymentDetail
          paymentId={opened.id}
          startVoiding={opened.voiding}
          onClose={() => {
            setOpened(null);
          }}
        />
      )}
    </div>
  );
}

function PayeeButton({
  payment,
  onOpen,
}: {
  readonly payment: VendorPayment;
  readonly onOpen: RowsProps['onOpen'];
}): ReactElement {
  return (
    <button
      type="button"
      className="inline-flex min-h-[44px] items-center rounded-sm text-left font-medium text-accent-text hover:underline md:min-h-6"
      onClick={() => {
        onOpen({ id: payment.id, voiding: false });
      }}
    >
      {payment.payeeName}
    </button>
  );
}

function MadeTable({
  payments,
  canVoid,
  onOpen,
  sort,
  order,
  onSort,
}: RowsProps & {
  readonly sort: SortKey;
  readonly order: SortOrder;
  readonly onSort: (key: SortKey, order: SortOrder) => void;
}): ReactElement {
  const heading = { active: sort, order, onSort };

  return (
    <ResponsiveTable>
      <table className="w-full border-collapse text-left text-base">
        <caption className="sr-only">Payments made</caption>
        <thead>
          <tr>
            <SortHeader {...heading} sortKey="payee" className={TH_CLASSES}>
              Paid to
            </SortHeader>
            <SortHeader {...heading} sortKey="date" firstOrder="desc" className={TH_CLASSES}>
              Date
            </SortHeader>
            <SortHeader {...heading} sortKey="rail" className={TH_CLASSES}>
              Method
            </SortHeader>
            <SortHeader {...heading} sortKey="status" className={TH_CLASSES}>
              Status
            </SortHeader>
            <SortHeader
              {...heading}
              sortKey="amount"
              firstOrder="desc"
              align="right"
              className={TH_CLASSES}
            >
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
              <td className={TD_CLASSES}>
                <div>
                  <PayeeButton payment={payment} onOpen={onOpen} />
                </div>
                <span className="block text-sm text-text-subtle">{billNames(payment)}</span>
              </td>
              <td className={cx(TD_CLASSES, 'whitespace-nowrap tabular-nums')}>
                {formatDate(payment.date)}
              </td>
              <td className={cx(TD_CLASSES, 'tabular-nums')}>{methodText(payment)}</td>
              <td className={TD_CLASSES}>
                <StatusPill status={payment.status} />
              </td>
              <td className={cx(TD_CLASSES, 'text-right font-mono tabular-nums')}>
                {formatMoney(payment.amount)}
              </td>
              <td className={cx(TD_CLASSES, 'text-right')}>
                {canVoid && payment.status === 'recorded' && (
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Void the payment to ${payment.payeeName}`}
                    onClick={() => {
                      onOpen({ id: payment.id, voiding: true });
                    }}
                  >
                    Void
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </ResponsiveTable>
  );
}

function MadeCards({ payments, canVoid, onOpen }: RowsProps): ReactElement {
  return (
    <ul className="flex flex-col gap-3" aria-label="Payments made">
      {payments.map((payment) => (
        <li
          key={payment.id}
          className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-3"
        >
          <div className="flex items-center justify-between gap-3">
            <PayeeButton payment={payment} onOpen={onOpen} />
            <StatusPill status={payment.status} />
          </div>
          {billNames(payment) !== '' && (
            <p className="text-sm text-text-subtle">{billNames(payment)}</p>
          )}

          <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
            <div>
              <dt className="text-text-subtle">Date</dt>
              <dd className="tabular-nums text-text">{formatDate(payment.date)}</dd>
            </div>
            <div>
              <dt className="text-text-subtle">Amount</dt>
              <dd className="font-mono tabular-nums text-text">{formatMoney(payment.amount)}</dd>
            </div>
            <div className="col-span-2">
              <dt className="text-text-subtle">Method</dt>
              <dd className="tabular-nums text-text">{methodText(payment)}</dd>
            </div>
          </dl>

          {canVoid && payment.status === 'recorded' && (
            <Button
              className="min-h-[44px]"
              aria-label={`Void the payment to ${payment.payeeName}`}
              onClick={() => {
                onOpen({ id: payment.id, voiding: true });
              }}
            >
              Void
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}
