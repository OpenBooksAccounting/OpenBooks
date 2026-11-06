import type { ReactElement } from 'react';
import { useMemo } from 'react';
import { Link, Navigate, Route, Routes, useNavigate, useParams } from 'react-router-dom';

import {
  ErrorBanner,
  Field,
  FieldLabel,
  FilterPanel,
  PageHeader,
  Select,
  TextInput,
} from '../components';
import type { SelectOption } from '../components';
import { useUrlFilters } from '../lib/use-url-filters';
import { PurchaseOrderDetailView } from './purchase-orders/detail-view';
import { PurchaseOrderList } from './purchase-orders/list';
import { PurchaseOrderEditor } from './purchase-orders/order-editor';
import {
  comparePurchaseOrdersForList,
  matchesCardFilter,
} from './purchase-orders/order-presentation';
import {
  usePurchaseOrder,
  usePurchaseOrderListItems,
  usePurchaseOrderReferenceData,
  usePurchaseOrdersSummary,
} from './purchase-orders/queries';
import type { PurchaseOrderStatus, PurchaseOrderSummary } from './purchase-orders/queries';
import { PurchaseOrdersSummaryCards } from './purchase-orders/summary-cards';
import { PLURAL, SINGULAR } from './purchase-orders/vocabulary';

/**
 * Purchase orders (initiative M, OB-170…174; ROADMAP D-M3, D-M4, D-M6, D-M7) — a
 * **non-posting pre-document** that carries lines and its own gapless number but never a
 * journal, moving `draft` → `approved` → `converted`. The AP-side mirror of an estimate,
 * given the same list/detail/editor redesign the bills and estimates screens have.
 *
 * ## What this screen is careful not to compute
 *
 * `status`, `documentNumber` and `totals` are all read off the response, never derived —
 * `PurchaseOrder.status`'s own words ("stored, not computed") are why: there is no ledger
 * here for D-38's usual "derive status from the journals" trick to apply to. Approving
 * allocates a number and nothing else; converting builds a draft bill from the header and
 * lines and hands back *that* bill, which the Purchases screen then approves on its own.
 *
 * ## The list and a document are two routes now, mirroring bills and estimates
 *
 * `/purchase-orders` is the list; `/purchase-orders/new` is an unsaved new order (nothing is
 * created on the server until the first save — P-3); `/purchase-orders/:id` is one open order —
 * a draft renders the editor, an approved or converted one the read-only detail. Routing rather than holding
 * a `view` in state makes a purchase order a shareable, refresh-safe link and gives its
 * breadcrumb something real to return to.
 */
const STATUS_FILTER_OPTIONS: readonly SelectOption[] = [
  { value: 'all', label: 'Any status' },
  { value: 'draft', label: 'Draft' },
  { value: 'approved', label: 'Approved' },
  { value: 'converted', label: 'Converted' },
];

const PURCHASE_ORDER_STATUSES: readonly PurchaseOrderStatus[] = ['draft', 'approved', 'converted'];

function asStatus(value: string): PurchaseOrderStatus | null {
  return PURCHASE_ORDER_STATUSES.find((status) => status === value) ?? null;
}

/** The URL an open purchase order lives at, in one place so a link and the route table cannot
 * spell the same order two ways. */
function purchaseOrderPath(id: string): string {
  return `/purchase-orders/${id}`;
}

export function PurchaseOrdersScreen(): ReactElement {
  return (
    <Routes>
      <Route index element={<PurchaseOrdersList />} />
      {/* Static `new` outranks `:purchaseOrderId`, so it is never read as an id. */}
      <Route path="new" element={<NewPurchaseOrderRoute />} />
      <Route path=":purchaseOrderId" element={<PurchaseOrderRoute />} />
      {/* A stray purchase-orders path is the list, not a 404 — there is nothing else here to be. */}
      <Route path="*" element={<Navigate to="/purchase-orders" replace />} />
    </Routes>
  );
}

/** Filter state lives in the URL (DS-P2) so a filtered list survives reload and can be linked.
 * Module-level so `useUrlFilters` sees a stable defaults object. */
const FILTER_DEFAULTS = { q: '', vendor: '', status: '', card: '' };

const NEW_LINK_CLASSES =
  'inline-flex h-9 items-center justify-center gap-2 rounded-md border border-transparent bg-accent px-3 text-base font-medium text-accent-on transition-colors hover:bg-accent-hover';

function PurchaseOrdersList(): ReactElement {
  const [filters, setFilters, clearFilters] = useUrlFilters(FILTER_DEFAULTS);
  const status = asStatus(filters.status);
  const cardFilter = asStatus(filters.card);

  const reference = usePurchaseOrderReferenceData();
  const summary = usePurchaseOrdersSummary();

  const list = usePurchaseOrderListItems({
    ...(filters.vendor === '' ? {} : { contactId: filters.vendor }),
    ...(status === null ? {} : { status }),
  });

  const vendors = reference.data?.vendors ?? [];

  /** What the list actually shows: the tapped summary card narrows to its subset
   * (`matchesCardFilter`), the search box is a case-insensitive substring over the number or
   * the vendor's name, and the default order is open-first then by expected date
   * (`comparePurchaseOrdersForList`). Search and card are client-side; `/v1/purchase-orders`
   * filters only on vendor and status. */
  const displayedOrders = useMemo<readonly PurchaseOrderSummary[]>(() => {
    const term = filters.q.trim().toLowerCase();
    const filtered = list.items.filter((item) => {
      if (cardFilter !== null && !matchesCardFilter(item, cardFilter)) return false;
      if (term === '') return true;
      const vendorName = reference.data?.vendorsById.get(item.contactId)?.displayName ?? '';
      return (
        (item.documentNumber ?? '').toLowerCase().includes(term) ||
        vendorName.toLowerCase().includes(term)
      );
    });
    return [...filtered].sort(comparePurchaseOrdersForList);
  }, [list.items, cardFilter, filters.q, reference.data]);

  const activeFilterCount =
    (filters.vendor !== '' ? 1 : 0) +
    (status !== null ? 1 : 0) +
    (filters.q.trim() !== '' ? 1 : 0) +
    (cardFilter !== null ? 1 : 0);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={PLURAL}
        subtitle="Raise orders to your vendors and convert the approved ones to bills."
        actions={
          <Link to="/purchase-orders/new" className={NEW_LINK_CLASSES}>
            New {SINGULAR.toLowerCase()}
          </Link>
        }
      />

      {reference.error != null && (
        <ErrorBanner error={reference.error} onRetry={reference.refetch} />
      )}

      <PurchaseOrdersSummaryCards
        summary={summary}
        activeFilter={cardFilter}
        onSelectFilter={(filter) => {
          setFilters({ card: cardFilter === filter ? '' : filter });
        }}
      />

      <FilterPanel activeCount={activeFilterCount}>
        <Field className="w-72 max-w-full">
          <FieldLabel>Search</FieldLabel>
          <TextInput
            placeholder="Number or vendor"
            value={filters.q}
            onChange={(event) => {
              setFilters({ q: event.target.value });
            }}
          />
        </Field>

        <Field className="w-64 max-w-full">
          <FieldLabel>Vendor</FieldLabel>
          <Select
            value={filters.vendor === '' ? 'all' : filters.vendor}
            options={[
              { value: 'all', label: 'Any vendor' },
              ...vendors.map((vendor) => ({ value: vendor.id, label: vendor.displayName })),
            ]}
            onValueChange={(value) => {
              setFilters({ vendor: value === 'all' ? '' : value });
            }}
          />
        </Field>

        <Field className="w-40 max-w-full">
          <FieldLabel>Status</FieldLabel>
          <Select
            value={status ?? 'all'}
            options={STATUS_FILTER_OPTIONS}
            onValueChange={(value) => {
              setFilters({ status: value === 'all' ? '' : value });
            }}
          />
        </Field>
      </FilterPanel>

      {list.error != null ? (
        <ErrorBanner error={list.error} onRetry={list.refetch} />
      ) : list.isPending || reference.data === null ? (
        <p className="text-text-subtle">Loading {PLURAL.toLowerCase()}…</p>
      ) : (
        <PurchaseOrderList
          orders={displayedOrders}
          reference={reference.data}
          truncated={list.truncated}
          noVendors={vendors.length === 0}
          onClearFilters={activeFilterCount > 0 ? clearFilters : undefined}
        />
      )}
    </div>
  );
}

/**
 * `/purchase-orders/new`: the editor with nothing saved. The first save creates the draft and
 * replaces this URL with its own, so Back does not return to a blank form.
 */
function NewPurchaseOrderRoute(): ReactElement {
  const navigate = useNavigate();
  const reference = usePurchaseOrderReferenceData();

  if (reference.error != null) {
    return <ErrorBanner error={reference.error} onRetry={reference.refetch} />;
  }
  if (reference.data === null) {
    return <p className="text-text-subtle">Loading vendors and accounts…</p>;
  }

  return (
    <PurchaseOrderEditor
      order={null}
      reference={reference.data}
      onCreated={(created) => void navigate(purchaseOrderPath(created.id), { replace: true })}
      onApproved={(approved) => void navigate(purchaseOrderPath(approved.id), { replace: true })}
      onDiscarded={() => void navigate('/purchase-orders')}
    />
  );
}

/**
 * One purchase order, addressed by the URL. A draft renders the editor; an approved or
 * converted one renders the read-only detail — the status split made off the fetched order so a
 * cold URL lands on the right component.
 */
function PurchaseOrderRoute(): ReactElement {
  const navigate = useNavigate();
  const { purchaseOrderId } = useParams();
  const id = purchaseOrderId ?? null;

  const reference = usePurchaseOrderReferenceData();
  const opened = usePurchaseOrder(id);

  function toList(): void {
    void navigate('/purchase-orders');
  }

  if (reference.error != null) {
    return <ErrorBanner error={reference.error} onRetry={reference.refetch} />;
  }
  if (reference.data === null) {
    return <p className="text-text-subtle">Loading vendors and accounts…</p>;
  }
  if (opened.error != null) {
    return <ErrorBanner error={opened.error} onRetry={() => void opened.refetch()} />;
  }
  if (opened.data === undefined) {
    return <p className="text-text-subtle">Loading the {SINGULAR.toLowerCase()}…</p>;
  }

  if (opened.data.status === 'draft') {
    return (
      <PurchaseOrderEditor
        key={opened.data.id}
        order={opened.data}
        reference={reference.data}
        onCreated={() => undefined}
        onApproved={(approved) => {
          // Approving allocated the number; the mutation invalidated the order's cache, so
          // landing on the same URL re-renders it as the read-only detail.
          void navigate(purchaseOrderPath(approved.id));
        }}
        onDiscarded={toList}
      />
    );
  }

  return (
    <PurchaseOrderDetailView
      key={opened.data.id}
      order={opened.data}
      reference={reference.data}
      onConverted={(bill) => void navigate(`/purchases/bills/${bill.id}`)}
      onChanged={() => void opened.refetch()}
    />
  );
}
