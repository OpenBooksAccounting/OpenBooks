import type { ReactElement } from 'react';
import { useState } from 'react';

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
import { formatDate, todayLocal } from '../../lib/dates';
import { useCursorPages } from '../../lib/use-cursor-pages';
import { useDebouncedText } from '../../lib/use-debounced-text';
import { useUrlFilters } from '../../lib/use-url-filters';
import { useIsCompact } from '../../lib/use-viewport';
import { ContactFormDialog } from '../contacts/contact-form';
import { subtractMinorUnits, sumMinorUnits } from '../pay-bills/amounts';
import { TH_CLASSES } from '../settings/section';
import { CustomersPageHeader } from './page-header';
import { useCustomers, useCustomersSummary } from './queries';
import type { CustomerAccount, CustomersQuery, CustomersSummary } from './queries';
import { StatementPanel } from './statement-panel';
import type { StatementTarget } from './statement-panel';

/**
 * The customers and where each stands. Search, sort and paging are the server's, and so is
 * every figure. A selection holds the rows themselves, so it survives paging.
 */
const FILTER_DEFAULTS = { q: '', show: 'active', age: '', sort: 'overdue', order: 'desc' };

type Show = NonNullable<CustomersQuery['show']>;
type Age = NonNullable<CustomersQuery['age']>;
type Sort = NonNullable<CustomersQuery['sort']>;

const SHOW: readonly (SelectOption & { readonly value: Show })[] = [
  { value: 'active', label: 'Active customers' },
  { value: 'owes', label: 'Owe you money' },
  { value: 'inactive', label: 'Inactive' },
  { value: 'all', label: 'Everyone' },
];

const AGE_LABELS: Readonly<Record<Age, string>> = {
  current: 'Not due yet',
  days1To30: '1–30 days late',
  days31To60: '31–60 days late',
  days61To90: '61–90 days late',
  days90Plus: 'Over 90 days late',
};

const SORT_OPTIONS: readonly SelectOption[] = [
  { value: 'overdue:desc', label: 'Overdue, largest first' },
  { value: 'overdue:asc', label: 'Overdue, smallest first' },
  { value: 'owed:desc', label: 'Owes you, largest first' },
  { value: 'owed:asc', label: 'Owes you, smallest first' },
  { value: 'name:asc', label: 'Name, A to Z' },
  { value: 'name:desc', label: 'Name, Z to A' },
  { value: 'lastPayment:desc', label: 'Last payment, newest first' },
  { value: 'lastPayment:asc', label: 'Last payment, oldest first' },
];

function asTarget(row: CustomerAccount): StatementTarget {
  return {
    contactId: row.id,
    name: row.name,
    email: row.email,
    balance: subtractMinorUnits(row.owed, row.creditAvailable),
  };
}

function owes(row: CustomerAccount): boolean {
  return row.owed !== '0';
}

export function CustomersTab(): ReactElement {
  const can = useCan();
  const isCompact = useIsCompact();
  const [params, setParams] = useUrlFilters(FILTER_DEFAULTS);
  const [pageSize, setPageSize] = useState(25);
  const [selected, setSelected] = useState<ReadonlyMap<string, CustomerAccount>>(new Map());
  const [sending, setSending] = useState<readonly StatementTarget[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [search, setSearch] = useDebouncedText(params.q, (q) => {
    setParams({ q });
  });

  const today = todayLocal();
  const show = SHOW.find((option) => option.value === params.show)?.value ?? 'active';
  const age = Object.hasOwn(AGE_LABELS, params.age) ? (params.age as Age) : null;
  const sort: Sort = (['name', 'owed', 'overdue', 'lastPayment'] as const).includes(
    params.sort as Sort,
  )
    ? (params.sort as Sort)
    : 'overdue';
  const order: SortOrder = params.order === 'asc' ? 'asc' : 'desc';
  const q = params.q.trim();
  const filters: CustomersQuery = {
    ...(q === '' ? {} : { q }),
    ...(age === null ? {} : { age }),
    show,
    sort,
    order,
    limit: pageSize,
  };
  const pages = useCursorPages(JSON.stringify(filters));
  const list = useCustomers({
    ...filters,
    asOf: today,
    ...(pages.cursor === undefined ? {} : { cursor: pages.cursor }),
  });
  const summary = useCustomersSummary(today);

  const mayAdd = can('contacts.write');
  const maySend = can('reports.read');
  const rows = list.data?.items ?? [];
  const owingRows = rows.filter(owes);
  const wholePage = owingRows.length > 0 && owingRows.every((row) => selected.has(row.id));
  const panelFilters = (show !== 'active' ? 1 : 0) + (age !== null ? 1 : 0);
  const filtered = panelFilters > 0 || q !== '';

  function toggle(row: CustomerAccount): void {
    setSelected((current) => {
      const next = new Map(current);
      if (!next.delete(row.id)) next.set(row.id, row);
      return next;
    });
  }

  const shared = {
    maySend,
    selected,
    onToggle: toggle,
    onStatement: (row: CustomerAccount) => {
      setSending([asTarget(row)]);
    },
  };

  const newButton = (
    <Button
      variant={selected.size > 0 ? 'secondary' : 'primary'}
      onClick={() => {
        setCreating(true);
      }}
    >
      New customer
    </Button>
  );

  return (
    <div className="flex flex-col gap-6">
      <CustomersPageHeader tab="customers" {...(mayAdd ? { actions: newButton } : {})} />

      {summary.isError ? (
        <ErrorBanner
          error={summary.error}
          onRetry={() => {
            void summary.refetch();
          }}
        />
      ) : (
        <AgeCards
          summary={summary.data}
          active={age}
          onSelect={(bucket) => {
            setParams({ age: age === bucket ? '' : bucket });
          }}
        />
      )}

      <div className="flex flex-wrap items-end gap-3">
        <Field className="w-64 flex-1">
          <FieldLabel>Search</FieldLabel>
          <TextInput
            type="search"
            placeholder="Name, email or phone"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
            }}
          />
        </Field>
        <FilterPanel activeCount={panelFilters}>
          <Field className="w-52 max-w-full">
            <FieldLabel>Show</FieldLabel>
            <Select
              value={show}
              options={SHOW}
              onValueChange={(value) => {
                setParams({ show: value });
              }}
            />
          </Field>
          {isCompact && (
            <Field className="w-64 max-w-full">
              <FieldLabel>Sort by</FieldLabel>
              <Select
                value={`${sort}:${order}`}
                options={SORT_OPTIONS}
                onValueChange={(value) => {
                  const [key = '', direction = 'desc'] = value.split(':');
                  setParams({ sort: key, order: direction });
                }}
              />
            </Field>
          )}
        </FilterPanel>
      </div>

      {list.isError ? (
        <ErrorBanner
          error={list.error}
          onRetry={() => {
            void list.refetch();
          }}
        />
      ) : list.data === undefined ? (
        <p className="text-text-subtle">Loading customers…</p>
      ) : rows.length === 0 && pages.page === 0 ? (
        <EmptyState
          title="No customers yet"
          body="Add the people and companies you sell to, then invoice them."
          {...(mayAdd
            ? {
                action: (
                  <Button
                    onClick={() => {
                      setCreating(true);
                    }}
                  >
                    New customer
                  </Button>
                ),
              }
            : {})}
          {...(filtered
            ? {
                filtered: {
                  onClear: () => {
                    setParams({ q: '', show: 'active', age: '' });
                  },
                },
              }
            : {})}
        />
      ) : (
        <div className="flex flex-col gap-3">
          {selected.size > 0 && (
            <SelectionBar
              rows={[...selected.values()]}
              onClear={() => {
                setSelected(new Map());
              }}
              onSend={() => {
                setSending([...selected.values()].map(asTarget));
              }}
            />
          )}
          {isCompact ? (
            <ul className="flex flex-col gap-3" aria-label="Customers">
              {rows.map((row) => (
                <CustomerCard key={row.id} row={row} {...shared} />
              ))}
            </ul>
          ) : (
            <CustomerTable
              rows={rows}
              {...shared}
              sort={sort}
              order={order}
              wholePage={wholePage}
              anyOwing={owingRows.length > 0}
              onTogglePage={() => {
                setSelected((current) => {
                  const next = new Map(current);
                  for (const row of owingRows) {
                    if (wholePage) next.delete(row.id);
                    else next.set(row.id, row);
                  }
                  return next;
                });
              }}
              onSort={(key, next) => {
                setParams({ sort: key, order: next });
              }}
            />
          )}
          <Pager
            page={pages.page}
            pageSize={pageSize}
            count={rows.length}
            total={list.data.total}
            hasNext={list.data.nextCursor !== null}
            busy={list.isPlaceholderData}
            onPrevious={pages.previous}
            onNext={() => {
              if (list.data.nextCursor !== null) pages.next(list.data.nextCursor);
            }}
            onPageSize={setPageSize}
          />
        </div>
      )}

      <ContactFormDialog
        contact={null}
        open={creating}
        initialIsCustomer
        onOpenChange={setCreating}
      />
      {sending !== null && (
        <StatementPanel
          customers={sending}
          onClose={() => {
            setSending(null);
          }}
          onDone={() => {
            setSelected(new Map());
          }}
        />
      )}
    </div>
  );
}

function AgeCards({
  summary,
  active,
  onSelect,
}: {
  readonly summary: CustomersSummary | undefined;
  readonly active: Age | null;
  readonly onSelect: (bucket: Age) => void;
}): ReactElement {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      {(Object.keys(AGE_LABELS) as Age[]).map((bucket) => {
        const entry = summary?.buckets.find((item) => item.bucket === bucket);
        const late = bucket !== 'current' && entry !== undefined && entry.amount !== '0';
        return (
          <button
            key={bucket}
            type="button"
            aria-pressed={active === bucket}
            onClick={() => {
              onSelect(bucket);
            }}
            className={cx(
              'rounded-lg border bg-surface p-3 text-left transition-colors hover:bg-surface-hover',
              active === bucket ? 'border-accent ring-1 ring-accent' : 'border-border',
            )}
          >
            <span className="block text-sm font-medium text-text-muted">{AGE_LABELS[bucket]}</span>
            {entry === undefined ? (
              <span
                className="mt-2 block h-10 w-24 animate-pulse rounded bg-surface-sunken"
                aria-hidden
              />
            ) : (
              <>
                <span
                  className={cx(
                    'block text-lg font-semibold tabular-nums',
                    late ? 'text-danger-text' : 'text-text',
                  )}
                >
                  {formatMoney(entry.amount)}
                </span>
                <span className="block text-sm text-text-subtle">
                  {entry.customers} {entry.customers === 1 ? 'customer' : 'customers'}
                </span>
              </>
            )}
          </button>
        );
      })}
    </div>
  );
}

function SelectionBar({
  rows,
  onClear,
  onSend,
}: {
  readonly rows: readonly CustomerAccount[];
  readonly onClear: () => void;
  readonly onSend: () => void;
}): ReactElement {
  const count = rows.length;
  return (
    // The negative offset cancels `#main`'s own padding, which rows would otherwise show through.
    <div className="sticky -top-4 z-20 flex flex-wrap items-center gap-3 rounded-lg border border-border bg-surface-selected p-3 shadow-overlay md:-top-6">
      <p className="min-w-48 flex-1 font-medium text-text" role="status">
        {count} {count === 1 ? 'customer' : 'customers'} selected ·{' '}
        <span className="font-mono tabular-nums">
          {formatMoney(sumMinorUnits(rows.map((row) => row.owed)))}
        </span>{' '}
        owed
      </p>
      <Button onClick={onClear}>Clear</Button>
      <Button variant="primary" onClick={onSend}>
        Send {count} {count === 1 ? 'statement' : 'statements'}
      </Button>
    </div>
  );
}

interface RowProps {
  readonly maySend: boolean;
  readonly selected: ReadonlyMap<string, CustomerAccount>;
  readonly onToggle: (row: CustomerAccount) => void;
  readonly onStatement: (row: CustomerAccount) => void;
}

const CHECKBOX = 'size-4 rounded-sm border border-control accent-accent';

function CustomerName({ row }: { readonly row: CustomerAccount }): ReactElement {
  return (
    <>
      <span className="inline-flex flex-wrap items-center gap-2 font-medium">
        <RowLink to={`/customers/${row.id}`}>{row.name}</RowLink>
        {!row.isActive && <Pill tone="muted">Inactive</Pill>}
      </span>
      <span className="block text-sm break-words text-text-subtle">
        {row.email ?? row.phone ?? 'No email or phone'}
      </span>
    </>
  );
}

function lastPayment(row: CustomerAccount): string {
  return formatDate(row.lastPaymentDate);
}

function CustomerTable({
  rows,
  maySend,
  selected,
  sort,
  order,
  wholePage,
  anyOwing,
  onToggle,
  onTogglePage,
  onStatement,
  onSort,
}: RowProps & {
  readonly rows: readonly CustomerAccount[];
  readonly sort: Sort;
  readonly order: SortOrder;
  readonly wholePage: boolean;
  readonly anyOwing: boolean;
  readonly onTogglePage: () => void;
  readonly onSort: (key: Sort, order: SortOrder) => void;
}): ReactElement {
  const heading = { active: sort, order, onSort, className: TH_CLASSES };
  return (
    <ResponsiveTable>
      <table className="w-full border-collapse text-left">
        <caption className="sr-only">Customers</caption>
        <thead>
          <tr>
            {maySend && (
              <th scope="col" className={cx(TH_CLASSES, 'w-10')}>
                <label className="flex size-6 items-center justify-center">
                  <input
                    type="checkbox"
                    aria-label="Select all customers on this page who owe you"
                    checked={wholePage}
                    disabled={!anyOwing}
                    className={CHECKBOX}
                    onChange={onTogglePage}
                  />
                </label>
              </th>
            )}
            <SortHeader sortKey="name" {...heading}>
              Customer
            </SortHeader>
            <SortHeader sortKey="owed" firstOrder="desc" align="right" {...heading}>
              Owes you
            </SortHeader>
            <SortHeader sortKey="overdue" firstOrder="desc" align="right" {...heading}>
              Overdue
            </SortHeader>
            {/* The first column to go when the window is narrow: it is on the customer's page. */}
            <SortHeader
              sortKey="lastPayment"
              firstOrder="desc"
              {...heading}
              className={cx(TH_CLASSES, 'hidden pl-6 lg:table-cell')}
            >
              Last payment
            </SortHeader>
            <th scope="col" className={TH_CLASSES}>
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className={cx('border-b border-border', ROW_LINK_ROW_CLASSES)}>
              {maySend && (
                <td className="p-2">
                  {owes(row) && (
                    <label className="relative z-10 flex size-6 items-center justify-center">
                      <input
                        type="checkbox"
                        aria-label={`Select ${row.name}`}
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
                <CustomerName row={row} />
              </td>
              <td className="p-2 text-right font-mono text-base tabular-nums text-text">
                {formatMoney(row.owed)}
              </td>
              <td
                className={cx(
                  'p-2 text-right font-mono text-base tabular-nums',
                  row.overdue === '0' ? 'text-text-subtle' : 'text-danger-text',
                )}
              >
                {row.overdue === '0' ? '—' : formatMoney(row.overdue)}
              </td>
              <td className="hidden p-2 pl-6 text-base whitespace-nowrap tabular-nums text-text lg:table-cell">
                {lastPayment(row)}
              </td>
              <td className="p-2 text-right">
                {maySend && owes(row) && (
                  <Button
                    size="sm"
                    className="relative z-10"
                    aria-label={`Send a statement to ${row.name}`}
                    onClick={() => {
                      onStatement(row);
                    }}
                  >
                    Statement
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

/** One customer below `md`, where the whole card opens their page. */
function CustomerCard({
  row,
  maySend,
  selected,
  onToggle,
  onStatement,
}: RowProps & { readonly row: CustomerAccount }): ReactElement {
  return (
    <li
      className={cx(
        'flex flex-col gap-3 rounded-lg border border-border bg-surface p-4',
        ROW_LINK_ROW_CLASSES,
      )}
    >
      <div className="flex items-start gap-3">
        {maySend && owes(row) && (
          <label className="relative z-10 -m-2 flex size-11 shrink-0 items-center justify-center">
            <input
              type="checkbox"
              aria-label={`Select ${row.name}`}
              checked={selected.has(row.id)}
              className={CHECKBOX}
              onChange={() => {
                onToggle(row);
              }}
            />
          </label>
        )}
        <div className="min-w-0 flex-1 text-base">
          <CustomerName row={row} />
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-3 border-t border-border pt-3">
        <div>
          <dt className="text-sm font-medium text-text-muted">Owes you</dt>
          <dd className="font-mono text-base font-semibold tabular-nums text-text">
            {formatMoney(row.owed)}
          </dd>
        </div>
        <div className="text-right">
          <dt className="text-sm font-medium text-text-muted">Overdue</dt>
          <dd
            className={cx(
              'font-mono text-base tabular-nums',
              row.overdue === '0' ? 'text-text-subtle' : 'text-danger-text',
            )}
          >
            {row.overdue === '0' ? '—' : formatMoney(row.overdue)}
          </dd>
        </div>
      </dl>
      <p className="text-sm text-text-subtle">Last payment: {lastPayment(row)}</p>
      {maySend && owes(row) && (
        <Button
          size="sm"
          className="relative z-10 min-h-[44px]"
          aria-label={`Send a statement to ${row.name}`}
          onClick={() => {
            onStatement(row);
          }}
        >
          Statement
        </Button>
      )}
    </li>
  );
}
