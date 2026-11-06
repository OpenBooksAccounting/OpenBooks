import { useQueryClient } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { useMemo } from 'react';
import { Navigate, Route, Routes, useNavigate, useParams } from 'react-router-dom';

import { newIdempotencyKey } from '../api';
import {
  Button,
  ErrorBanner,
  Field,
  FieldLabel,
  FilterPanel,
  PageHeader,
  Select,
  TextInput,
} from '../components';
import type { SelectOption } from '../components';
import { todayLocal } from '../lib/dates';
import { documentRoute } from '../lib/routes';
import { useUrlFilters } from '../lib/use-url-filters';
import { EstimateDetailView } from './estimates/detail-view';
import { EstimateEditor } from './estimates/estimate-editor';
import { compareEstimatesForList, matchesCardFilter } from './estimates/estimate-presentation';
import type { EstimateCardFilter } from './estimates/estimate-presentation';
import { EstimateList } from './estimates/list';
import {
  useCreateEstimate,
  useEstimate,
  useEstimateListItems,
  useEstimateReferenceData,
  useEstimatesSummary,
} from './estimates/queries';
import type { EstimateStatus, EstimateSummary } from './estimates/queries';
import { EstimatesSummaryCards } from './estimates/summary-cards';
import { PLURAL, SINGULAR } from './estimates/vocabulary';

/**
 * Estimates (initiative M, OB-172, OB-176; ROADMAP D-M3, D-M4, D-M6, D-M7) — the AR
 * mirror of a purchase order: a **non-posting pre-document** that carries lines and its
 * own gapless number but never a journal, moving `draft` → `approved` → `converted`.
 *
 * ## What this screen is careful not to compute
 *
 * `status`, `documentNumber` and `totals` are all read off the response, never derived —
 * `Estimate.status`'s own words ("stored, not computed") are why: there is no ledger here
 * for D-38's usual "derive status from the journals" trick to apply to. Approving allocates
 * a number and nothing else; converting builds a draft invoice from the header and lines and
 * hands back *that* invoice.
 *
 * ## The list and a document are two routes now, mirroring sales
 *
 * `/estimates` is the list; `/estimates/:id` is one open estimate — a draft renders the
 * editor, an approved or converted one the read-only detail. Routing rather than holding a
 * `view` in state makes an estimate a shareable, refresh-safe link and gives its breadcrumb
 * something real to return to. "Expired" is the estimates analog of an overdue invoice: an
 * approved estimate past its `expiryDate` that has not been converted (`estimate-presentation.ts`).
 */
const STATUS_FILTER_OPTIONS: readonly SelectOption[] = [
  { value: 'all', label: 'Any status' },
  { value: 'draft', label: 'Draft' },
  { value: 'approved', label: 'Ready to send' },
  { value: 'converted', label: 'Converted' },
];

const ESTIMATE_STATUSES: readonly EstimateStatus[] = ['draft', 'approved', 'converted'];

function asStatus(value: string): EstimateStatus | null {
  return ESTIMATE_STATUSES.find((status) => status === value) ?? null;
}

export function EstimatesScreen(): ReactElement {
  return (
    <Routes>
      <Route index element={<EstimatesList />} />
      <Route path=":estimateId" element={<EstimateRoute />} />
      {/* A stray estimates path is the list, not a 404 — there is nothing else here to be. */}
      <Route path="*" element={<Navigate to="/estimates" replace />} />
    </Routes>
  );
}

/** Filter state lives in the URL (DS-P2) so a filtered list survives reload and can be linked.
 * Module-level so `useUrlFilters` sees a stable defaults object. */
const FILTER_DEFAULTS = { q: '', customer: '', status: '', card: '' };

const CARD_FILTERS: readonly EstimateCardFilter[] = ['open', 'expired', 'converted'];

function asCardFilter(value: string): EstimateCardFilter | null {
  return CARD_FILTERS.find((filter) => filter === value) ?? null;
}

function EstimatesList(): ReactElement {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [filters, setFilters, clearFilters] = useUrlFilters(FILTER_DEFAULTS);
  const status = asStatus(filters.status);
  const cardFilter = asCardFilter(filters.card);

  const reference = useEstimateReferenceData();
  const summary = useEstimatesSummary();
  /** Today, so the "Expired" pills and the summary cards draw the line on the same day. */
  const asOf = summary.data?.asOf ?? todayLocal();

  const list = useEstimateListItems({
    ...(filters.customer === '' ? {} : { contactId: filters.customer }),
    ...(status === null ? {} : { status }),
  });

  const create = useCreateEstimate();
  const customers = reference.data?.customers ?? [];

  async function handleNew(): Promise<void> {
    const contactId = customers[0]?.id;
    if (contactId === undefined) return;
    // A draft is created up front (its lines are optional) and opened at its own URL; the
    // number is null until approval (D-M6), so the editor titles it "New estimate" until then.
    try {
      const created = await create.mutateAsync({
        idempotencyKey: newIdempotencyKey(),
        contactId,
        issueDate: todayLocal(),
        taxMode: 'exclusive',
      });
      void queryClient.invalidateQueries({ queryKey: ['estimates'] });
      void navigate(documentRoute('estimate', created.id));
    } catch {
      // `create.error` renders in the banner below; swallowing here avoids an unhandled
      // rejection from the click handler.
    }
  }

  /** What the list actually shows: the tapped summary card narrows to its subset
   * (`matchesCardFilter`), the search box is a case-insensitive substring over the number or
   * the customer's name, and the default order is open-first then by expiry
   * (`compareEstimatesForList`). Search and card are client-side; `/v1/estimates` filters only
   * on customer and status. */
  const displayedEstimates = useMemo<readonly EstimateSummary[]>(() => {
    const term = filters.q.trim().toLowerCase();
    const filtered = list.items.filter((item) => {
      if (cardFilter !== null && !matchesCardFilter(item, cardFilter, asOf)) return false;
      if (term === '') return true;
      const customerName = reference.data?.contactsById.get(item.contactId)?.displayName ?? '';
      return (
        (item.documentNumber ?? '').toLowerCase().includes(term) ||
        customerName.toLowerCase().includes(term)
      );
    });
    return [...filtered].sort(compareEstimatesForList);
  }, [list.items, cardFilter, filters.q, asOf, reference.data]);

  const activeFilterCount =
    (filters.customer !== '' ? 1 : 0) +
    (status !== null ? 1 : 0) +
    (filters.q.trim() !== '' ? 1 : 0) +
    (cardFilter !== null ? 1 : 0);

  const newButton = (
    <Button
      variant="primary"
      loading={create.isPending}
      disabled={customers.length === 0}
      onClick={() => {
        void handleNew();
      }}
    >
      New {SINGULAR.toLowerCase()}
    </Button>
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={PLURAL}
        subtitle="Quote your customers, then convert the ones they accept to invoices."
        actions={newButton}
      />

      {create.error !== null && (
        <ErrorBanner error={create.error} onRetry={() => void handleNew()} />
      )}

      {reference.error != null && (
        <ErrorBanner error={reference.error} onRetry={reference.refetch} />
      )}

      <EstimatesSummaryCards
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
            placeholder="Number or customer"
            value={filters.q}
            onChange={(event) => {
              setFilters({ q: event.target.value });
            }}
          />
        </Field>

        <Field className="w-64 max-w-full">
          <FieldLabel>Customer</FieldLabel>
          <Select
            value={filters.customer === '' ? 'all' : filters.customer}
            options={[
              { value: 'all', label: 'Any customer' },
              ...customers.map((customer) => ({ value: customer.id, label: customer.displayName })),
            ]}
            onValueChange={(value) => {
              setFilters({ customer: value === 'all' ? '' : value });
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
        <EstimateList
          estimates={displayedEstimates}
          reference={reference.data}
          asOf={asOf}
          truncated={list.truncated}
          noCustomers={customers.length === 0}
          newAction={newButton}
          onClearFilters={activeFilterCount > 0 ? clearFilters : undefined}
        />
      )}
    </div>
  );
}

/**
 * One estimate, addressed by the URL. A draft renders the editor; an approved or converted
 * one renders the read-only detail — the status split made off the fetched estimate so a
 * cold URL lands on the right component.
 */
function EstimateRoute(): ReactElement {
  const navigate = useNavigate();
  const { estimateId } = useParams();
  const id = estimateId ?? null;

  const reference = useEstimateReferenceData();
  const opened = useEstimate(id);

  if (reference.error != null) {
    return <ErrorBanner error={reference.error} onRetry={reference.refetch} />;
  }
  if (reference.data === null) {
    return <p className="text-text-subtle">Loading customers and accounts…</p>;
  }
  if (opened.error != null) {
    return <ErrorBanner error={opened.error} onRetry={() => void opened.refetch()} />;
  }
  if (opened.data === undefined) {
    return <p className="text-text-subtle">Loading the {SINGULAR.toLowerCase()}…</p>;
  }

  if (opened.data.status === 'draft') {
    return (
      <EstimateEditor
        key={opened.data.id}
        estimate={opened.data}
        reference={reference.data}
        onApproved={(approved) => {
          // Approving allocated the number; the mutation invalidated the caches, so
          // navigating to the same URL re-renders it as the read-only detail, where Send is
          // the primary action.
          void navigate(documentRoute('estimate', approved.id));
        }}
        onDiscarded={() => void navigate('/estimates')}
      />
    );
  }

  return (
    <EstimateDetailView
      key={opened.data.id}
      estimate={opened.data}
      reference={reference.data}
      onConverted={(invoice) => void navigate(documentRoute('invoice', invoice.id))}
      onChanged={() => void opened.refetch()}
    />
  );
}
