import type { ReactElement } from 'react';
import { useEffect, useState } from 'react';

import { useCan } from '../../auth/use-can';
import {
  Button,
  Combobox,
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
import { daysBefore } from '../purchases/payments-queries';
import { useCustomerOptions } from '../receive/queries';
import { ReceivePanel } from '../receive/receive-panel';
import { TD_CLASSES, TH_CLASSES } from '../settings/section';
import { numberLabel } from './document-header';
import { InvoicesPageHeader } from './page-header';
import { useCustomerPayments } from './payments-queries';
import type { CustomerPayment, CustomerPaymentQuery } from './payments-queries';

type SortKey = NonNullable<CustomerPaymentQuery['sort']>;

const SORT_KEYS: readonly SortKey[] = ['date', 'customer', 'state', 'amount'];

const FILTER_DEFAULTS = {
  q: '',
  customer: '',
  dates: '',
  state: '',
  sort: '',
  order: '',
  payment: '',
};

const DATE_OPTIONS = [
  { value: 'any', label: 'Any date' },
  { value: '30', label: 'Last 30 days' },
  { value: '90', label: 'Last 90 days' },
];

const STATUS_OPTIONS = [
  { value: 'any', label: 'Any status' },
  { value: 'applied', label: 'Applied' },
  { value: 'to_apply', label: 'To apply' },
  { value: 'void', label: 'Void' },
];

const SORT_OPTIONS = [
  { value: 'date:desc', label: 'Date, newest first' },
  { value: 'date:asc', label: 'Date, oldest first' },
  { value: 'customer:asc', label: 'Received from, A to Z' },
  { value: 'customer:desc', label: 'Received from, Z to A' },
  { value: 'state:asc', label: 'Status, A to Z' },
  { value: 'state:desc', label: 'Status, Z to A' },
  { value: 'amount:desc', label: 'Amount, largest first' },
  { value: 'amount:asc', label: 'Amount, smallest first' },
];

/** What it paid, and what of it is still to be applied. */
function summary({ invoices, unapplied }: CustomerPayment): string {
  const numbers = invoices.map((invoice) => numberLabel(invoice.documentNumber));
  const named =
    numbers.length > 2
      ? `${numbers.slice(0, 2).join(', ')} and ${String(numbers.length - 2)} more`
      : numbers.join(', ');
  const left = unapplied === '0' ? '' : `${formatMoney(unapplied)} to apply`;
  return [named, left].filter((part) => part !== '').join(' · ');
}

function StatusPill({ state }: { readonly state: CustomerPayment['state'] }): ReactElement {
  if (state === 'void') return <Pill tone="muted">Void</Pill>;
  if (state === 'to_apply') return <Pill tone="accent">To apply</Pill>;
  return <Pill tone="positive">Applied</Pill>;
}

/** What a row's button opens the payment to do, or nothing when it is just opened. */
type StartWith = 'apply' | 'void';

interface RowsProps {
  readonly payments: readonly CustomerPayment[];
  readonly canWrite: boolean;
  readonly onOpen: (id: string, startWith?: StartWith) => void;
}

/** Every payment that has come in. The list grows without end, so the server does the work. */
export function PaymentsTab(): ReactElement {
  const can = useCan();
  const canWrite = can('payments_received.write');
  const compact = useIsCompact();
  const [filters, setFilters] = useUrlFilters(FILTER_DEFAULTS);
  const [term, setTerm] = useDebouncedText(filters.q, (q) => {
    setFilters({ q });
  });
  const [pageSize, setPageSize] = useState<number>(PAGE_SIZES[0]);
  const [startWith, setStartWith] = useState<StartWith | undefined>(undefined);
  const [receiving, setReceiving] = useState(false);
  const customers = useCustomerOptions(false);

  const sort = SORT_KEYS.find((key) => key === filters.sort) ?? 'date';
  const order: SortOrder =
    filters.order === 'asc' || filters.order === 'desc'
      ? filters.order
      : sort === 'date' || sort === 'amount'
        ? 'desc'
        : 'asc';
  const state =
    filters.state === 'applied' || filters.state === 'to_apply' || filters.state === 'void'
      ? filters.state
      : undefined;
  const days = filters.dates === '30' ? 30 : filters.dates === '90' ? 90 : null;
  const search = filters.q.trim();

  const criteria: CustomerPaymentQuery = {
    ...(search === '' ? {} : { q: search }),
    ...(filters.customer === '' ? {} : { contactId: filters.customer }),
    ...(state === undefined ? {} : { state }),
    ...(days === null ? {} : { from: daysBefore(todayLocal(), days) }),
    sort,
    order,
    limit: pageSize,
  };
  const pages = useCursorPages(JSON.stringify(criteria));
  const list = useCustomerPayments({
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
    Number(filters.customer !== '') + Number(state !== undefined) + Number(days !== null);
  const filtered = search !== '' || activeFilters > 0;
  const open = (id: string, next?: StartWith): void => {
    setStartWith(next);
    setFilters({ payment: id });
  };
  const rowsProps: RowsProps = { payments, canWrite, onOpen: open };

  return (
    <div className="flex flex-col gap-4">
      <InvoicesPageHeader
        tab="payments"
        {...(canWrite
          ? {
              actions: (
                <Button
                  variant="primary"
                  onClick={() => {
                    setReceiving(true);
                  }}
                >
                  Receive payment
                </Button>
              ),
            }
          : {})}
      />

      <div className="flex flex-wrap items-end gap-3">
        <Field className="w-64">
          <FieldLabel>Search</FieldLabel>
          <TextInput
            type="search"
            placeholder="Customer, invoice or reference"
            value={term}
            onChange={(event) => {
              setTerm(event.target.value);
            }}
          />
        </Field>
        <FilterPanel activeCount={activeFilters}>
          <Field className="w-56">
            <FieldLabel>Customer</FieldLabel>
            <Combobox
              value={filters.customer === '' ? 'any' : filters.customer}
              options={[
                { value: 'any', label: 'Any customer' },
                ...customers.map((customer) => ({ value: customer.id, label: customer.name })),
              ]}
              onValueChange={(value) => {
                setFilters({ customer: value === null || value === 'any' ? '' : value });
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
              value={state ?? 'any'}
              options={STATUS_OPTIONS}
              onValueChange={(value) => {
                setFilters({ state: value === 'any' ? '' : value });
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
                    setFilters({ q: '', customer: '', dates: '', state: '' });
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
            {data.hasVoided && state !== 'void' && ', not counting voided ones'}
          </p>

          {compact ? (
            <ReceivedCards {...rowsProps} />
          ) : (
            <ReceivedTable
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

      {filters.payment !== '' && (
        <PaymentDetail
          key={filters.payment}
          paymentId={filters.payment}
          startVoiding={startWith === 'void'}
          startApplying={startWith === 'apply'}
          onClose={() => {
            setStartWith(undefined);
            setFilters({ payment: '' });
          }}
        />
      )}

      {receiving && (
        <ReceivePanel
          start={{ kind: 'choose' }}
          onClose={() => {
            setReceiving(false);
          }}
          onReceived={() => {
            // The panel refreshes the list; there is no selection here to clear.
          }}
        />
      )}
    </div>
  );
}

function CustomerButton({
  payment,
  onOpen,
}: {
  readonly payment: CustomerPayment;
  readonly onOpen: RowsProps['onOpen'];
}): ReactElement {
  return (
    <button
      type="button"
      className="inline-flex min-h-[44px] items-center rounded-sm text-left font-medium text-accent-text hover:underline md:min-h-6"
      onClick={() => {
        onOpen(payment.id);
      }}
    >
      {payment.customerName}
    </button>
  );
}

/** What can still be done to one payment: apply what is left of it, or void it. */
function RowActions({
  payment,
  canWrite,
  onOpen,
  compact = false,
}: {
  readonly payment: CustomerPayment;
  readonly canWrite: boolean;
  readonly onOpen: RowsProps['onOpen'];
  readonly compact?: boolean;
}): ReactElement | null {
  if (!canWrite || payment.state === 'void') return null;
  const sizing = compact ? { className: 'min-h-[44px] flex-1' } : { size: 'sm' as const };

  return (
    <>
      {payment.unapplied !== '0' && (
        <Button
          {...sizing}
          aria-label={`Apply the payment from ${payment.customerName}`}
          onClick={() => {
            onOpen(payment.id, 'apply');
          }}
        >
          Apply
        </Button>
      )}
      <Button
        {...sizing}
        variant={compact ? 'secondary' : 'ghost'}
        aria-label={`Void the payment from ${payment.customerName}`}
        onClick={() => {
          onOpen(payment.id, 'void');
        }}
      >
        Void
      </Button>
    </>
  );
}

function ReceivedTable({
  payments,
  canWrite,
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
        <caption className="sr-only">Payments received</caption>
        <thead>
          <tr>
            <SortHeader {...heading} sortKey="customer" className={TH_CLASSES}>
              Received from
            </SortHeader>
            <SortHeader {...heading} sortKey="date" firstOrder="desc" className={TH_CLASSES}>
              Date
            </SortHeader>
            <SortHeader {...heading} sortKey="state" className={TH_CLASSES}>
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
                  <CustomerButton payment={payment} onOpen={onOpen} />
                </div>
                <span className="block text-sm text-text-subtle">{summary(payment)}</span>
              </td>
              <td className={cx(TD_CLASSES, 'whitespace-nowrap tabular-nums')}>
                {formatDate(payment.date)}
                <span className="block text-sm text-text-subtle">{payment.reference}</span>
              </td>
              <td className={TD_CLASSES}>
                <StatusPill state={payment.state} />
              </td>
              <td className={cx(TD_CLASSES, 'text-right font-mono tabular-nums')}>
                {formatMoney(payment.amount)}
              </td>
              <td className={cx(TD_CLASSES, 'whitespace-nowrap text-right')}>
                <div className="flex justify-end gap-2">
                  <RowActions payment={payment} canWrite={canWrite} onOpen={onOpen} />
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </ResponsiveTable>
  );
}

function ReceivedCards({ payments, canWrite, onOpen }: RowsProps): ReactElement {
  return (
    <ul className="flex flex-col gap-3" aria-label="Payments received">
      {payments.map((payment) => (
        <li
          key={payment.id}
          className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-3"
        >
          <div className="flex items-center justify-between gap-3">
            <CustomerButton payment={payment} onOpen={onOpen} />
            <StatusPill state={payment.state} />
          </div>
          {summary(payment) !== '' && (
            <p className="text-sm text-text-subtle">{summary(payment)}</p>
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
            {payment.reference !== null && (
              <div className="col-span-2">
                <dt className="text-text-subtle">Reference</dt>
                <dd className="text-text">{payment.reference}</dd>
              </div>
            )}
          </dl>

          {canWrite && payment.state !== 'void' && (
            <div className="flex gap-2">
              <RowActions payment={payment} canWrite={canWrite} onOpen={onOpen} compact />
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
