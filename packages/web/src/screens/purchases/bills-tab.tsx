import type { ReactElement } from 'react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';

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
import { daysBetween, formatDate, todayLocal } from '../../lib/dates';
import { documentRoute } from '../../lib/routes';
import { useCursorPages } from '../../lib/use-cursor-pages';
import { useDebouncedText } from '../../lib/use-debounced-text';
import { useUrlFilters } from '../../lib/use-url-filters';
import { useIsCompact } from '../../lib/use-viewport';
import { DOCUMENT_STATUS } from '../../lib/vocab';
import { useCaptureUpload } from '../bill-captures/use-capture-upload';
import { sumMinorUnits } from '../pay-bills/amounts';
import { PayPanel, billLabel } from '../pay-bills/pay-panel';
import type { PanelBill } from '../pay-bills/plan';
import type { BillCardFilter } from './ap-document';
import { TH_CLASSES } from '../settings/section';
import { BillsPageHeader } from './page-header';
import { useBillsSummary, useReferenceData } from './queries';
import { useBillRegister } from './register-queries';
import type { BillRegisterRow, BillRegisterSort, BillRegisterState } from './register-queries';
import { BillsSummaryCards } from './summary-cards';

/**
 * The bills: what is owed, and paying it from where it is listed (D-UX-16).
 *
 * Search, sort and paging are the server's (`/v1/bill-register`), because this list grows
 * without bound and a browser can only sort the page it holds. Nothing here is computed that
 * the server computes: the state, what is owed and what is waiting all arrive derived.
 *
 * ## Which bills can be picked
 *
 * One with something owed and nothing waiting against it. A bill part-covered by a waiting
 * payment could be paid further, but its discount or credit is not in `committed`, so the
 * figure left over is not safely payable. It offers the waiting payment instead.
 *
 * A selection holds the rows themselves, not their ids: it survives paging and sorting, and
 * the panel needs the details of bills no longer on screen.
 */
const FILTER_DEFAULTS = { vendor: '', state: '', q: '', sort: '', order: 'asc' };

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

const SORTS: readonly { readonly key: BillRegisterSort; readonly label: string }[] = [
  { key: 'payee', label: 'Vendor' },
  { key: 'due', label: 'Due date' },
  { key: 'state', label: 'Status' },
  { key: 'owed', label: 'Still owed' },
];

/** What each summary card counts, as the filter that lists exactly those bills. */
const CARD_STATE: Readonly<Record<BillCardFilter, string>> = {
  unpaid: 'open',
  overdue: 'overdue',
  paid: 'paid',
};

export function BillsTab(): ReactElement {
  const navigate = useNavigate();
  const can = useCan();
  const isCompact = useIsCompact();
  const [params, setParams] = useUrlFilters(FILTER_DEFAULTS);
  const [pageSize, setPageSize] = useState(25);
  const [selected, setSelected] = useState<ReadonlyMap<string, BillRegisterRow>>(new Map());
  const [paying, setPaying] = useState<readonly PanelBill[] | null>(null);
  const [search, setSearch] = useDebouncedText(params.q, (q) => {
    setParams({ q });
  });

  const today = todayLocal();
  const state = STATES.some((option) => option.value === params.state && option.value !== 'all')
    ? (params.state as BillRegisterState | 'open')
    : null;
  const sort = SORTS.find((entry) => entry.key === params.sort)?.key ?? null;
  const order: SortOrder = params.order === 'desc' ? 'desc' : 'asc';
  const filters = {
    q: params.q.trim(),
    contactId: params.vendor === '' ? null : params.vendor,
    state,
    sort,
    order,
    limit: pageSize,
  };
  const pages = useCursorPages(JSON.stringify(filters));
  const register = useBillRegister({ ...filters, asOf: today, cursor: pages.cursor });
  const summary = useBillsSummary();
  const reference = useReferenceData();
  const upload = useCaptureUpload({
    // A new capture is still being read, which the tab's usual "needs review" filter hides.
    onUploaded: () => void navigate('/purchases?tab=capture&status=all'),
  });

  const mayPay = can('pending_payments.write');
  const mayEnter = can('bills.write');
  const rows = register.data?.items ?? [];
  const payableRows = rows.filter(isPayable);
  const wholePage = payableRows.length > 0 && payableRows.every((row) => selected.has(row.id));

  const activeFilterCount =
    (filters.contactId !== null ? 1 : 0) + (state !== null ? 1 : 0) + (filters.q !== '' ? 1 : 0);
  const clearFilters = (): void => {
    setParams({ vendor: '', state: '', q: '' });
  };

  function toggle(row: BillRegisterRow): void {
    setSelected((current) => {
      const next = new Map(current);
      if (!next.delete(row.id)) next.set(row.id, row);
      return next;
    });
  }

  function togglePage(): void {
    setSelected((current) => {
      const next = new Map(current);
      for (const row of payableRows) {
        if (wholePage) next.delete(row.id);
        else next.set(row.id, row);
      }
      return next;
    });
  }

  const activeCard =
    (Object.keys(CARD_STATE) as BillCardFilter[]).find((card) => CARD_STATE[card] === state) ??
    null;

  const shared = {
    today,
    mayPay,
    selected,
    onToggle: toggle,
    onPay: (row: BillRegisterRow) => {
      setPaying([asPanelBill(row)]);
    },
  };

  return (
    <div className="flex flex-col gap-6">
      <BillsPageHeader
        tab="bills"
        {...(mayEnter
          ? {
              actions: (
                <>
                  <Button loading={upload.isPending} onClick={upload.choose}>
                    Upload a bill
                  </Button>
                  <Button
                    // One primary per view (DS-A1): with bills picked, paying them is it.
                    variant={selected.size > 0 ? 'secondary' : 'primary'}
                    onClick={() => void navigate(documentRoute('bill', 'new'))}
                  >
                    New bill
                  </Button>
                </>
              ),
            }
          : {})}
      />
      {upload.input}
      {upload.error !== null && <ErrorBanner error={upload.error} onRetry={upload.clearError} />}

      <BillsSummaryCards
        summary={summary}
        activeFilter={activeCard}
        onSelectFilter={(card) => {
          setParams({ state: activeCard === card ? '' : CARD_STATE[card] });
        }}
      />

      <div className="flex flex-wrap items-end gap-3">
        <Field className="min-w-48 flex-1">
          <FieldLabel>Search</FieldLabel>
          <TextInput
            type="search"
            placeholder="Vendor or invoice number"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
            }}
          />
        </Field>
        <FilterPanel activeCount={activeFilterCount - (filters.q === '' ? 0 : 1)}>
          <Field className="w-56 max-w-full">
            <FieldLabel>Vendor</FieldLabel>
            <Select
              value={params.vendor === '' ? 'all' : params.vendor}
              options={[
                { value: 'all', label: 'Any vendor' },
                ...(reference.data?.vendors ?? []).map((vendor) => ({
                  value: vendor.id,
                  label: vendor.displayName,
                })),
              ]}
              onValueChange={(value) => {
                setParams({ vendor: value === 'all' ? '' : value });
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
                  { value: 'priority', label: 'What to pay first' },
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
        <p className="text-text-subtle">Loading bills…</p>
      ) : rows.length === 0 && pages.page === 0 ? (
        <EmptyState
          title="No bills yet"
          body="Enter the first bill to start tracking what you owe."
          action={
            <Button onClick={() => void navigate(documentRoute('bill', 'new'))}>New bill</Button>
          }
          {...(activeFilterCount > 0 ? { filtered: { onClear: clearFilters } } : {})}
        />
      ) : (
        <div className="flex flex-col gap-3">
          {selected.size > 0 && (
            <SelectionBar
              rows={[...selected.values()]}
              onClear={() => {
                setSelected(new Map());
              }}
              onPay={() => {
                setPaying([...selected.values()].map(asPanelBill));
              }}
            />
          )}
          {isCompact ? (
            <ul className="flex flex-col gap-3" aria-label="Bills">
              {rows.map((row) => (
                <BillCard key={row.id} row={row} {...shared} />
              ))}
            </ul>
          ) : (
            <BillTable
              rows={rows}
              {...shared}
              sort={sort}
              order={order}
              wholePage={wholePage}
              anyPayable={payableRows.length > 0}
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

      {paying !== null && (
        <PayPanel
          bills={paying}
          onClose={() => {
            setPaying(null);
          }}
          onPaid={() => {
            setSelected(new Map());
          }}
        />
      )}
    </div>
  );
}

const ASCENDING: Readonly<Record<BillRegisterSort, string>> = {
  payee: 'A to Z',
  due: 'earliest first',
  state: 'overdue first',
  owed: 'smallest first',
};

const DESCENDING: Readonly<Record<BillRegisterSort, string>> = {
  payee: 'Z to A',
  due: 'latest first',
  state: 'void first',
  owed: 'largest first',
};

function isPayable(row: BillRegisterRow): boolean {
  return row.outstanding !== '0' && row.committed === '0';
}

function asPanelBill(row: BillRegisterRow): PanelBill {
  return {
    billId: row.id,
    contactId: row.contactId,
    payeeName: row.payeeName,
    reference: row.reference,
    documentNumber: row.documentNumber,
    outstanding: row.outstanding,
  };
}

function statusOf(state: BillRegisterState): (typeof DOCUMENT_STATUS)['paid'] {
  return DOCUMENT_STATUS[state === 'part_paid' ? 'partly_paid' : state];
}

/** What a draft shows is what it will owe; everything else shows what it does owe. */
function shownAmount(row: BillRegisterRow): string {
  return row.state === 'draft' ? row.gross : row.outstanding;
}

/** The two numbers a bill has, the vendor's first: it is the one someone has in their hand. */
function numbersOf(row: BillRegisterRow): string {
  const ours = row.documentNumber === null ? 'Draft' : `Bill #${row.documentNumber}`;
  return row.reference === null || row.reference === '' ? ours : `${row.reference} · ${ours}`;
}

/** DS-D3: the one thing about this bill that decides what to do with it. */
function noteFor(
  row: BillRegisterRow,
  today: string,
): { readonly text: string; readonly late: boolean } | null {
  if (row.committed !== '0') return { text: 'Payment waiting', late: false };
  if (row.dueDate === null || row.outstanding === '0') return null;
  const days = daysBetween(row.dueDate, today);
  if (days > 0)
    return { text: `${String(days)} ${days === 1 ? 'day' : 'days'} overdue`, late: true };
  if (days === 0) return { text: 'Due today', late: false };
  return days >= -7
    ? { text: `Due in ${String(-days)} ${days === -1 ? 'day' : 'days'}`, late: false }
    : null;
}

function SelectionBar({
  rows,
  onClear,
  onPay,
}: {
  readonly rows: readonly BillRegisterRow[];
  readonly onClear: () => void;
  readonly onPay: () => void;
}): ReactElement {
  const payees = new Set(rows.map((row) => row.contactId)).size;
  const bills = `${String(rows.length)} ${rows.length === 1 ? 'bill' : 'bills'}`;
  return (
    // Sticks to the top of the scrolling page, so the action is in reach from row 25. The
    // negative offset cancels `#main`'s own padding, which rows would otherwise show through.
    <div className="sticky -top-4 z-20 flex flex-wrap items-center gap-3 rounded-lg border border-border bg-surface-selected p-3 shadow-overlay md:-top-6">
      <p className="min-w-48 flex-1 font-medium text-text" role="status">
        {bills} selected{payees > 1 ? ` from ${String(payees)} vendors` : ''} ·{' '}
        <span className="font-mono tabular-nums">
          {formatMoney(sumMinorUnits(rows.map((row) => row.outstanding)))}
        </span>
      </p>
      <Button onClick={onClear}>Clear</Button>
      <Button variant="primary" onClick={onPay}>
        Pay {bills}
      </Button>
    </div>
  );
}

interface RowProps {
  readonly today: string;
  readonly mayPay: boolean;
  readonly selected: ReadonlyMap<string, BillRegisterRow>;
  readonly onToggle: (row: BillRegisterRow) => void;
  readonly onPay: (row: BillRegisterRow) => void;
}

const CHECKBOX = 'size-4 rounded-sm border border-control accent-accent';

function BillTable({
  rows,
  today,
  mayPay,
  selected,
  sort,
  order,
  wholePage,
  anyPayable,
  onToggle,
  onTogglePage,
  onPay,
  onSort,
}: RowProps & {
  readonly rows: readonly BillRegisterRow[];
  readonly sort: BillRegisterSort | null;
  readonly order: SortOrder;
  readonly wholePage: boolean;
  readonly anyPayable: boolean;
  readonly onTogglePage: () => void;
  readonly onSort: (key: BillRegisterSort, order: SortOrder) => void;
}): ReactElement {
  const heading = { active: sort, order, onSort, className: TH_CLASSES };
  return (
    <ResponsiveTable>
      <table className="w-full border-collapse text-left">
        <caption className="sr-only">Bills</caption>
        <thead>
          <tr>
            {mayPay && (
              <th scope="col" className={cx(TH_CLASSES, 'w-10')}>
                <label className="flex size-6 items-center justify-center">
                  <input
                    type="checkbox"
                    aria-label="Select every bill on this page you can pay"
                    checked={wholePage}
                    disabled={!anyPayable}
                    className={CHECKBOX}
                    onChange={onTogglePage}
                  />
                </label>
              </th>
            )}
            <SortHeader sortKey="payee" {...heading}>
              Bill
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
            const note = noteFor(row, today);
            const status = statusOf(row.state);
            return (
              <tr key={row.id} className={cx('border-b border-border', ROW_LINK_ROW_CLASSES)}>
                {mayPay && (
                  <td className="p-2">
                    {isPayable(row) && (
                      // Above the row's stretched link, or a click here would open the bill.
                      <label className="relative z-10 flex size-6 items-center justify-center">
                        <input
                          type="checkbox"
                          aria-label={`Select ${row.payeeName}, ${billLabel(row)}`}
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
                  <span className="inline-flex flex-wrap items-center gap-2 font-medium">
                    <RowLink to={documentRoute('bill', row.id)}>{row.payeeName}</RowLink>
                    {row.isExpense && <Pill tone="neutral">Expense</Pill>}
                  </span>
                  <span className="block text-sm text-text-subtle">{numbersOf(row)}</span>
                </td>
                <td className="p-2 text-base whitespace-nowrap tabular-nums text-text">
                  {formatDate(row.dueDate)}
                  {note !== null && (
                    <span
                      className={cx(
                        'block text-sm',
                        note.late ? 'text-danger-text' : 'text-text-subtle',
                      )}
                    >
                      {note.text}
                    </span>
                  )}
                </td>
                <td className="p-2">
                  <Pill tone={status.tone}>{status.label}</Pill>
                </td>
                <td className="p-2 text-right font-mono text-base tabular-nums text-text">
                  {formatMoney(shownAmount(row))}
                </td>
                <td className="p-2 text-right">
                  <RowAction row={row} mayPay={mayPay} onPay={onPay} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </ResponsiveTable>
  );
}

function RowAction({
  row,
  mayPay,
  touch = false,
  onPay,
}: {
  readonly row: BillRegisterRow;
  readonly mayPay: boolean;
  readonly touch?: boolean;
  readonly onPay: (row: BillRegisterRow) => void;
}): ReactElement | null {
  const size = touch ? 'min-h-[44px]' : undefined;
  if (row.committed !== '0') {
    return (
      <Link
        to={`/purchases?${new URLSearchParams({ tab: 'payments', q: row.reference ?? row.payeeName }).toString()}`}
        aria-label={`View the payment waiting for ${row.payeeName}, ${billLabel(row)}`}
        className={cx(
          'relative z-10 inline-flex items-center text-sm text-accent-text hover:underline',
          size,
        )}
      >
        View payment
      </Link>
    );
  }
  if (!mayPay || !isPayable(row)) return null;
  return (
    <Button
      size="sm"
      className={cx('relative z-10', size)}
      aria-label={`Pay ${row.payeeName}, ${billLabel(row)}`}
      onClick={() => {
        onPay(row);
      }}
    >
      Pay
    </Button>
  );
}

/** One bill below `md`, where the whole card opens it (D-123). */
function BillCard({
  row,
  today,
  mayPay,
  selected,
  onToggle,
  onPay,
}: RowProps & { readonly row: BillRegisterRow }): ReactElement {
  const note = noteFor(row, today);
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
        {mayPay && isPayable(row) && (
          <label className="relative z-10 -m-2 flex size-11 shrink-0 items-center justify-center">
            <input
              type="checkbox"
              aria-label={`Select ${row.payeeName}, ${billLabel(row)}`}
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
            <RowLink to={documentRoute('bill', row.id)}>{row.payeeName}</RowLink>
          </p>
          <p className="truncate text-sm text-text-subtle">{numbersOf(row)}</p>
        </div>
        <div className="flex shrink-0 flex-wrap justify-end gap-1">
          <Pill tone={status.tone}>{status.label}</Pill>
          {row.isExpense && <Pill tone="neutral">Expense</Pill>}
        </div>
      </div>
      <div className="flex items-end justify-between gap-3 border-t border-border pt-3">
        <div>
          <p className="text-sm font-medium text-text-muted">Due date</p>
          <p className="text-sm tabular-nums text-text">{formatDate(row.dueDate)}</p>
          {note !== null && (
            <p className={cx('text-sm', note.late ? 'text-danger-text' : 'text-text-subtle')}>
              {note.text}
            </p>
          )}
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
      <RowAction row={row} mayPay={mayPay} touch onPay={onPay} />
    </li>
  );
}
