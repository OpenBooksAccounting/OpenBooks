import type { ReactElement } from 'react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { useCan } from '../../auth/use-can';
import {
  Button,
  EmptyState,
  ErrorBanner,
  Field,
  FieldLabel,
  FilterPanel,
  Pager,
  Pill,
  ROW_LINK_ROW_CLASSES,
  ResponsiveTable,
  RowLink,
  Select,
  SortHeader,
  TextInput,
  formatMoney,
} from '../../components';
import type { SelectOption, SortOrder } from '../../components';
import { cx } from '../../lib/cx';
import { daysBetween, formatDate, formatDayShort, todayLocal } from '../../lib/dates';
import { documentRoute } from '../../lib/routes';
import { useCursorPages } from '../../lib/use-cursor-pages';
import { useDebouncedText } from '../../lib/use-debounced-text';
import { useUrlFilters } from '../../lib/use-url-filters';
import { useIsCompact } from '../../lib/use-viewport';
import { DOCUMENT_STATUS } from '../../lib/vocab';
import { sumMinorUnits } from '../pay-bills/amounts';
import { ReceivePanel } from '../receive/receive-panel';
import type { PanelInvoice } from '../receive/receive-panel';
import { TH_CLASSES } from '../settings/section';
import { numberLabel } from './document-header';
import { NewDocumentDialog } from './new-document-dialog';
import { InvoicesPageHeader, invoicesTabPath } from './page-header';
import { useInvoicesSummary, useSalesReferenceData } from './queries';
import { useInvoiceRegister } from './register-queries';
import type {
  InvoiceRegisterRow,
  InvoiceRegisterSort,
  InvoiceRegisterState,
} from './register-queries';
import { RemindDialog } from './remind-dialog';
import type { RemindTarget } from './remind-dialog';
import { ReminderSchedule } from './reminder-schedule';
import { InvoicesSummaryCards } from './summary-cards';
import type { InvoiceSummaryFilter } from './summary-cards';

/**
 * The invoices: what customers owe, and receiving or chasing it from where it is listed
 * (D-UX-17), the receivables mirror of `purchases/bills-tab.tsx`.
 *
 * Search, sort and paging are the server's (`/v1/invoice-register`), because this list
 * grows without bound and a browser can only sort the page it holds. The state and what is
 * owed arrive derived.
 *
 * A selection holds the rows themselves, not their ids: it survives paging and sorting, and
 * the panel and the reminder dialog need details of invoices no longer on screen.
 */
const FILTER_DEFAULTS = {
  customer: '',
  state: '',
  q: '',
  sort: '',
  order: 'asc',
  reminders: '',
};

const STATES: readonly SelectOption[] = [
  { value: 'all', label: 'Any status' },
  { value: 'open', label: 'Still owed' },
  { value: 'overdue', label: DOCUMENT_STATUS.overdue.label },
  { value: 'unpaid', label: DOCUMENT_STATUS.unpaid.label },
  { value: 'part_paid', label: DOCUMENT_STATUS.partly_paid.label },
  { value: 'draft', label: DOCUMENT_STATUS.draft.label },
  { value: 'paid', label: DOCUMENT_STATUS.paid.label },
  { value: 'void', label: DOCUMENT_STATUS.void.label },
];

const SORTS: readonly { readonly key: InvoiceRegisterSort; readonly label: string }[] = [
  { key: 'customer', label: 'Customer' },
  { key: 'due', label: 'Due date' },
  { key: 'state', label: 'Status' },
  { key: 'owed', label: 'Still owed' },
];

const ASCENDING: Readonly<Record<InvoiceRegisterSort, string>> = {
  customer: 'A to Z',
  due: 'earliest first',
  state: 'overdue first',
  owed: 'smallest first',
};

const DESCENDING: Readonly<Record<InvoiceRegisterSort, string>> = {
  customer: 'Z to A',
  due: 'latest first',
  state: 'void first',
  owed: 'largest first',
};

/** What each filtering card counts, as the filter that lists exactly those invoices. */
const CARD_STATE: Readonly<Record<InvoiceSummaryFilter, string>> = {
  unpaid: 'open',
  overdue: 'overdue',
};

export function InvoicesTab(): ReactElement {
  const navigate = useNavigate();
  const can = useCan();
  const isCompact = useIsCompact();
  const [params, setParams] = useUrlFilters(FILTER_DEFAULTS);
  const [pageSize, setPageSize] = useState(25);
  const [selected, setSelected] = useState<ReadonlyMap<string, InvoiceRegisterRow>>(new Map());
  const [receiving, setReceiving] = useState<readonly PanelInvoice[] | null>(null);
  const [reminding, setReminding] = useState<readonly RemindTarget[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [search, setSearch] = useDebouncedText(params.q, (q) => {
    setParams({ q });
  });

  const today = todayLocal();
  const state = STATES.some((option) => option.value === params.state && option.value !== 'all')
    ? (params.state as InvoiceRegisterState | 'open')
    : null;
  const sort = SORTS.find((entry) => entry.key === params.sort)?.key ?? null;
  const order: SortOrder = params.order === 'desc' ? 'desc' : 'asc';
  const q = params.q.trim();
  const filters = {
    ...(q === '' ? {} : { q }),
    ...(params.customer === '' ? {} : { contactId: params.customer }),
    ...(state === null ? {} : { state }),
    ...(sort === null ? {} : { sort, order }),
    limit: pageSize,
  };
  const pages = useCursorPages(JSON.stringify(filters));
  const register = useInvoiceRegister({
    ...filters,
    asOf: today,
    ...(pages.cursor === undefined ? {} : { cursor: pages.cursor }),
  });
  const summary = useInvoicesSummary();
  const reference = useSalesReferenceData();

  const mayWrite = can('invoices.write');
  const mayReceive = can('payments_received.write');
  const maySend = can('invoices.send');
  const maySelect = mayReceive || maySend;
  const rows = register.data?.items ?? [];
  const owingRows = rows.filter(isOwing);
  const wholePage = owingRows.length > 0 && owingRows.every((row) => selected.has(row.id));
  const customers = reference.data?.contacts.filter((contact) => contact.isCustomer) ?? [];
  const noCustomers = reference.data !== null && customers.length === 0;

  const activeFilterCount =
    (params.customer !== '' ? 1 : 0) + (state !== null ? 1 : 0) + (q !== '' ? 1 : 0);
  const clearFilters = (): void => {
    setParams({ customer: '', state: '', q: '' });
  };

  function toggle(row: InvoiceRegisterRow): void {
    setSelected((current) => {
      const next = new Map(current);
      if (!next.delete(row.id)) next.set(row.id, row);
      return next;
    });
  }

  function togglePage(): void {
    setSelected((current) => {
      const next = new Map(current);
      for (const row of owingRows) {
        if (wholePage) next.delete(row.id);
        else next.set(row.id, row);
      }
      return next;
    });
  }

  function clearSelection(): void {
    setSelected(new Map());
  }

  const activeCard =
    (Object.keys(CARD_STATE) as InvoiceSummaryFilter[]).find(
      (card) => CARD_STATE[card] === state,
    ) ?? null;

  const shared = {
    today,
    maySelect,
    mayReceive,
    selected,
    onToggle: toggle,
    onReceive: (row: InvoiceRegisterRow) => {
      setReceiving([asPanelInvoice(row)]);
    },
  };

  const newButton = mayWrite && !noCustomers && (
    <Button
      // One primary per view (DS-A1): with invoices picked, receiving for them is it.
      variant={selected.size > 0 ? 'secondary' : 'primary'}
      disabled={reference.data === null}
      onClick={() => {
        setCreating(true);
      }}
    >
      New invoice
    </Button>
  );

  return (
    <div className="flex flex-col gap-6">
      <InvoicesPageHeader tab="invoices" {...(newButton === false ? {} : { actions: newButton })} />

      {reference.error != null && (
        <ErrorBanner error={reference.error} onRetry={reference.refetch} />
      )}

      {noCustomers ? (
        <EmptyState
          title="No customers yet"
          body="An invoice is addressed to a customer. Add your first customer, then come back."
          {...(can('contacts.write')
            ? {
                action: (
                  <Button variant="primary" onClick={() => void navigate('/customers')}>
                    New customer
                  </Button>
                ),
              }
            : {})}
        />
      ) : (
        <>
          <InvoicesSummaryCards
            summary={summary}
            activeFilter={activeCard}
            onSelectFilter={(card) => {
              setParams({ state: activeCard === card ? '' : CARD_STATE[card] });
            }}
            {...(can('payments_received.read')
              ? {
                  onShowPayments: () => void navigate(`${invoicesTabPath('payments')}&dates=30`),
                }
              : {})}
          />

          <ReminderSchedule
            open={params.reminders === 'open'}
            onOpenChange={(open) => {
              setParams({ reminders: open ? 'open' : '' });
            }}
          />

          <div className="flex flex-wrap items-end gap-3">
            <Field className="min-w-48 flex-1">
              <FieldLabel>Search</FieldLabel>
              <TextInput
                type="search"
                placeholder="Customer or invoice number"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                }}
              />
            </Field>
            <FilterPanel activeCount={activeFilterCount - (q === '' ? 0 : 1)}>
              <Field className="w-56 max-w-full">
                <FieldLabel>Customer</FieldLabel>
                <Select
                  value={params.customer === '' ? 'all' : params.customer}
                  options={[
                    { value: 'all', label: 'Any customer' },
                    ...customers.map((customer) => ({
                      value: customer.id,
                      label: customer.displayName,
                    })),
                  ]}
                  onValueChange={(value) => {
                    setParams({ customer: value === 'all' ? '' : value });
                  }}
                />
              </Field>
              <Field className="w-40 max-w-full">
                <FieldLabel>Status</FieldLabel>
                <Select
                  value={state ?? 'all'}
                  options={STATES}
                  onValueChange={(value) => {
                    setParams({ state: value === 'all' ? '' : value });
                  }}
                />
              </Field>
              {isCompact && (
                <Field className="w-56 max-w-full">
                  <FieldLabel>Sort by</FieldLabel>
                  <Select
                    value={sort === null ? 'priority' : `${sort}:${order}`}
                    options={[
                      { value: 'priority', label: 'What to collect first' },
                      ...SORTS.flatMap(({ key, label }) => [
                        { value: `${key}:asc`, label: `${label}, ${ASCENDING[key]}` },
                        { value: `${key}:desc`, label: `${label}, ${DESCENDING[key]}` },
                      ]),
                    ]}
                    onValueChange={(value) => {
                      const [key = '', direction = 'asc'] = value.split(':');
                      setParams({ sort: key === 'priority' ? '' : key, order: direction });
                    }}
                  />
                </Field>
              )}
            </FilterPanel>
          </div>

          {register.isError ? (
            <ErrorBanner
              error={register.error}
              onRetry={() => {
                void register.refetch();
              }}
            />
          ) : register.data === undefined ? (
            <p className="text-text-subtle">Loading invoices…</p>
          ) : rows.length === 0 && pages.page === 0 ? (
            <EmptyState
              title="No invoices yet"
              body="Create the first invoice to start tracking what you’re owed."
              action={newButton}
              {...(activeFilterCount > 0 ? { filtered: { onClear: clearFilters } } : {})}
            />
          ) : (
            <div className="flex flex-col gap-3">
              {selected.size > 0 && (
                <SelectionBar
                  rows={[...selected.values()]}
                  today={today}
                  mayReceive={mayReceive}
                  maySend={maySend}
                  onClear={clearSelection}
                  onRemind={(late) => {
                    setReminding(late.map(asRemindTarget));
                  }}
                  onReceive={() => {
                    setReceiving([...selected.values()].map(asPanelInvoice));
                  }}
                />
              )}
              {isCompact ? (
                <ul className="flex flex-col gap-3" aria-label="Invoices">
                  {rows.map((row) => (
                    <InvoiceCard key={row.id} row={row} {...shared} />
                  ))}
                </ul>
              ) : (
                <InvoiceTable
                  rows={rows}
                  {...shared}
                  sort={sort}
                  order={order}
                  wholePage={wholePage}
                  anyOwing={owingRows.length > 0}
                  onTogglePage={togglePage}
                  onSort={(key, next) => {
                    setParams({ sort: key, order: next });
                  }}
                />
              )}
              <Pager
                page={pages.page}
                pageSize={pageSize}
                count={rows.length}
                total={register.data.total}
                hasNext={register.data.nextCursor !== null}
                busy={register.isPlaceholderData}
                onPrevious={pages.previous}
                onNext={() => {
                  if (register.data.nextCursor !== null) pages.next(register.data.nextCursor);
                }}
                onPageSize={setPageSize}
              />
            </div>
          )}
        </>
      )}

      {receiving !== null && (
        <ReceivePanel
          start={{ kind: 'invoices', invoices: receiving }}
          onClose={() => {
            setReceiving(null);
          }}
          onReceived={clearSelection}
        />
      )}
      {reminding !== null && (
        <RemindDialog
          invoices={reminding}
          onClose={() => {
            setReminding(null);
          }}
          onSent={clearSelection}
        />
      )}
      {reference.data !== null && (
        <NewDocumentDialog
          kind="invoice"
          open={creating}
          onOpenChange={setCreating}
          reference={reference.data}
          onCreated={(created) => {
            void navigate(documentRoute('invoice', created.id));
          }}
        />
      )}
    </div>
  );
}

function isOwing(row: InvoiceRegisterRow): boolean {
  return row.outstanding !== '0';
}

function daysLate(row: InvoiceRegisterRow, today: string): number {
  if (row.dueDate === null || !isOwing(row)) return 0;
  return Math.max(0, daysBetween(row.dueDate, today));
}

function asPanelInvoice(row: InvoiceRegisterRow): PanelInvoice {
  return {
    invoiceId: row.id,
    contactId: row.contactId,
    customerName: row.customerName,
    documentNumber: row.documentNumber,
    dueDate: row.dueDate,
    outstanding: row.outstanding,
  };
}

function asRemindTarget(row: InvoiceRegisterRow): RemindTarget {
  return {
    invoiceId: row.id,
    documentNumber: row.documentNumber,
    customerName: row.customerName,
    customerEmail: row.customerEmail,
  };
}

function statusOf(state: InvoiceRegisterState): (typeof DOCUMENT_STATUS)['paid'] {
  return DOCUMENT_STATUS[state === 'part_paid' ? 'partly_paid' : state];
}

/** What a draft shows is what it will be owed; everything else shows what is owed. */
function shownAmount(row: InvoiceRegisterRow): string {
  return row.state === 'draft' ? row.gross : row.outstanding;
}

function numberOf(row: InvoiceRegisterRow): string {
  return row.documentNumber === null ? 'Draft' : numberLabel(row.documentNumber);
}

/** The reminder is an instant; it is dated in the viewer's own zone. */
function remindedOn(instant: string): string {
  return `Reminded ${formatDayShort(todayLocal(new Date(instant)))}`;
}

function DueNotes({
  row,
  today,
}: {
  readonly row: InvoiceRegisterRow;
  readonly today: string;
}): ReactElement {
  const days = daysLate(row, today);
  return (
    <>
      {days > 0 && (
        <span className="block text-sm text-danger-text">
          {days} {days === 1 ? 'day' : 'days'} overdue
        </span>
      )}
      {row.lastRemindedAt !== null && (
        <span className="block text-sm text-text-subtle">{remindedOn(row.lastRemindedAt)}</span>
      )}
    </>
  );
}

function SelectionBar({
  rows,
  today,
  mayReceive,
  maySend,
  onClear,
  onRemind,
  onReceive,
}: {
  readonly rows: readonly InvoiceRegisterRow[];
  readonly today: string;
  readonly mayReceive: boolean;
  readonly maySend: boolean;
  readonly onClear: () => void;
  readonly onRemind: (late: readonly InvoiceRegisterRow[]) => void;
  readonly onReceive: () => void;
}): ReactElement {
  const customers = new Set(rows.map((row) => row.contactId)).size;
  const invoices = `${String(rows.length)} ${rows.length === 1 ? 'invoice' : 'invoices'}`;
  const late = rows.filter((row) => daysLate(row, today) > 0);
  return (
    // Sticks to the top of the scrolling page, so the action is in reach from row 25. The
    // negative offset cancels `#main`'s own padding, which rows would otherwise show through.
    <div className="sticky -top-4 z-20 flex flex-wrap items-center gap-3 rounded-lg border border-border bg-surface-selected p-3 shadow-overlay md:-top-6">
      <p className="min-w-48 flex-1 font-medium text-text" role="status">
        {invoices} selected{customers > 1 ? ` from ${String(customers)} customers` : ''} ·{' '}
        <span className="font-mono tabular-nums">
          {formatMoney(sumMinorUnits(rows.map((row) => row.outstanding)))}
        </span>
      </p>
      {maySend && late.length > 0 && (
        <Button
          onClick={() => {
            onRemind(late);
          }}
        >
          Remind {late.length} overdue
        </Button>
      )}
      <Button onClick={onClear}>Clear</Button>
      {mayReceive && (
        <Button variant="primary" onClick={onReceive}>
          Receive payment
        </Button>
      )}
    </div>
  );
}

interface RowProps {
  readonly today: string;
  readonly maySelect: boolean;
  readonly mayReceive: boolean;
  readonly selected: ReadonlyMap<string, InvoiceRegisterRow>;
  readonly onToggle: (row: InvoiceRegisterRow) => void;
  readonly onReceive: (row: InvoiceRegisterRow) => void;
}

const CHECKBOX = 'size-4 rounded-sm border border-control accent-accent';

function InvoiceTable({
  rows,
  today,
  maySelect,
  mayReceive,
  selected,
  sort,
  order,
  wholePage,
  anyOwing,
  onToggle,
  onTogglePage,
  onReceive,
  onSort,
}: RowProps & {
  readonly rows: readonly InvoiceRegisterRow[];
  readonly sort: InvoiceRegisterSort | null;
  readonly order: SortOrder;
  readonly wholePage: boolean;
  readonly anyOwing: boolean;
  readonly onTogglePage: () => void;
  readonly onSort: (key: InvoiceRegisterSort, order: SortOrder) => void;
}): ReactElement {
  const heading = { active: sort, order, onSort, className: TH_CLASSES };
  return (
    <ResponsiveTable>
      <table className="w-full border-collapse text-left">
        <caption className="sr-only">Invoices</caption>
        <thead>
          <tr>
            {maySelect && (
              <th scope="col" className={cx(TH_CLASSES, 'w-10')}>
                <label className="flex size-6 items-center justify-center">
                  <input
                    type="checkbox"
                    aria-label="Select all unpaid invoices on this page"
                    checked={wholePage}
                    disabled={!anyOwing}
                    className={CHECKBOX}
                    onChange={onTogglePage}
                  />
                </label>
              </th>
            )}
            <SortHeader sortKey="customer" {...heading}>
              Invoice
            </SortHeader>
            <SortHeader sortKey="due" {...heading}>
              Due
            </SortHeader>
            <SortHeader sortKey="state" {...heading}>
              Status
            </SortHeader>
            <SortHeader sortKey="owed" firstOrder="desc" align="right" {...heading}>
              Still owed
            </SortHeader>
            <th scope="col" className={TH_CLASSES}>
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const status = statusOf(row.state);
            return (
              <tr key={row.id} className={cx('border-b border-border', ROW_LINK_ROW_CLASSES)}>
                {maySelect && (
                  <td className="p-2">
                    {isOwing(row) && (
                      // Above the row's stretched link, or a click here would open the invoice.
                      <label className="relative z-10 flex size-6 items-center justify-center">
                        <input
                          type="checkbox"
                          aria-label={`Select ${numberOf(row)} for ${row.customerName}`}
                          checked={selected.has(row.id)}
                          className={CHECKBOX}
                          onChange={() => {
                            onToggle(row);
                          }}
                        />
                      </label>
                    )}
                  </td>
                )}
                <td className="p-2 text-base">
                  <span className="font-medium">
                    <RowLink to={documentRoute('invoice', row.id)}>{row.customerName}</RowLink>
                  </span>
                  <span className="block text-sm text-text-subtle">
                    {numberOf(row)} · Issued {formatDayShort(row.issueDate)}
                  </span>
                </td>
                <td className="p-2 text-base whitespace-nowrap tabular-nums text-text">
                  {formatDate(row.dueDate)}
                  <DueNotes row={row} today={today} />
                </td>
                <td className="p-2">
                  <Pill tone={status.tone}>{status.label}</Pill>
                </td>
                <td className="p-2 text-right font-mono text-base tabular-nums text-text">
                  {formatMoney(shownAmount(row))}
                </td>
                <td className="p-2 text-right">
                  {mayReceive && <ReceiveButton row={row} onReceive={onReceive} />}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </ResponsiveTable>
  );
}

function ReceiveButton({
  row,
  touch = false,
  onReceive,
}: {
  readonly row: InvoiceRegisterRow;
  readonly touch?: boolean;
  readonly onReceive: (row: InvoiceRegisterRow) => void;
}): ReactElement | null {
  if (!isOwing(row)) return null;
  return (
    <Button
      size="sm"
      className={cx('relative z-10', touch && 'min-h-[44px]')}
      aria-label={`Receive payment for ${numberOf(row)}`}
      onClick={() => {
        onReceive(row);
      }}
    >
      Receive
    </Button>
  );
}

/** One invoice below `md`, where the whole card opens it (D-123). */
function InvoiceCard({
  row,
  today,
  maySelect,
  mayReceive,
  selected,
  onToggle,
  onReceive,
}: RowProps & { readonly row: InvoiceRegisterRow }): ReactElement {
  const status = statusOf(row.state);
  const settled = row.state === 'paid' || row.state === 'void';
  return (
    <li
      className={cx(
        'flex flex-col gap-3 rounded-lg border border-border bg-surface p-4',
        ROW_LINK_ROW_CLASSES,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        {maySelect && isOwing(row) && (
          <label className="relative z-10 -m-2 flex size-11 shrink-0 items-center justify-center">
            <input
              type="checkbox"
              aria-label={`Select ${numberOf(row)} for ${row.customerName}`}
              checked={selected.has(row.id)}
              className={CHECKBOX}
              onChange={() => {
                onToggle(row);
              }}
            />
          </label>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-lg font-semibold text-text">
            <RowLink to={documentRoute('invoice', row.id)}>{row.customerName}</RowLink>
          </p>
          <p className="truncate text-sm text-text-subtle">
            {numberOf(row)} · Issued {formatDayShort(row.issueDate)}
          </p>
        </div>
        <Pill tone={status.tone}>{status.label}</Pill>
      </div>
      <div className="flex items-end justify-between gap-3 border-t border-border pt-3">
        <div>
          <p className="text-sm font-medium text-text-muted">Due date</p>
          <p className="text-sm tabular-nums text-text">{formatDate(row.dueDate)}</p>
          <DueNotes row={row} today={today} />
        </div>
        <div className="text-right">
          <p className="text-sm font-medium text-text-muted">
            {settled ? 'Total amount' : 'Still owed'}
          </p>
          <p className="font-mono text-base font-semibold tabular-nums text-text">
            {formatMoney(settled ? row.gross : shownAmount(row))}
          </p>
        </div>
      </div>
      {mayReceive && <ReceiveButton row={row} touch onReceive={onReceive} />}
    </li>
  );
}
