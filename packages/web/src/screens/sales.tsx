import type { ReactElement } from 'react';
import { useMemo, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';

import {
  Button,
  EmptyState,
  ErrorBanner,
  Field,
  FieldLabel,
  FilterPanel,
  PageHeader,
  Select,
  TextInput,
} from '../components';
import type { SelectOption } from '../components';
import { cx } from '../lib/cx';
import { todayLocal } from '../lib/dates';
import { documentRoute } from '../lib/routes';
import { useUrlFilters } from '../lib/use-url-filters';
import { withArticle } from '../lib/vocab';
import { DocumentEditor } from './sales/document-editor';
import { DocumentList } from './sales/document-list';
import { DocumentView } from './sales/document-view';
import { compareInvoicesForList, matchesCardFilter } from './sales/invoice-list';
import type { InvoiceCardFilter } from './sales/invoice-list';
import { NewDocumentDialog } from './sales/new-document-dialog';
import {
  useDocument,
  useDocumentList,
  useInvoicesSummary,
  useSalesReferenceData,
} from './sales/queries';
import type { DocumentStatus, SalesDocumentKind, SalesDocumentSummary } from './sales/queries';
import { InvoicesSummaryCards } from './sales/summary-cards';
import { vocabularyFor } from './sales/vocabulary';

/**
 * Sales — invoices and credit notes (OB-068; ROADMAP D-13, D-34, D-35, D-36, D-38, D-39).
 *
 * ## What this screen is for
 *
 * Six of the server's rules are invisible in a plain CRUD form, and a user meets each of
 * them as a refusal unless the screen says so first. Making them legible is the job; none
 * of them is re-enforced here, because a second copy of a rule that lives in
 * `packages/server/src/modules/invoices/` is a copy that drifts.
 *
 * - **Approve is the irreversible step (D-38)**, and it is `POST …/approve` rather than a
 *   patch of `status`. Status is *derived* from the journals and the allocations on every
 *   read, so there is no field to write and the API publishes none. Before approval a
 *   document is editable and discardable; after it, the ledger has been told.
 * - **Status and outstanding are computed, not stored (D-34).** Every figure on this
 *   screen comes off a response. Nothing recomputes outstanding from `allocations`, which
 *   would be a second definition of it — the divergence spec §11 makes an invariant about.
 * - **Tax is per line with a mode on the document (D-35).** `taxMode` decides what
 *   `unitAmount` *means*, so changing it reprices the document rather than converting it,
 *   and the editor confirms that rather than moving the totals silently. The saved figures
 *   are the server's; the live estimate while typing calls the same shared `computeDocument`
 *   rather than a second rounding rule, so it cannot disagree at the cent.
 * - **A credit note is a document, not a negative invoice (D-39).** Its own tab, its own
 *   gapless series, its own journal — and it reduces an invoice by being *allocated*
 *   against it, through the same rows a payment uses.
 * - **Nothing is deleted (D-16).** A draft is discarded because it never reached the
 *   ledger; an approved document is voided, and the document, its number and its journal
 *   all stay visible.
 * - **Every write carries an `Idempotency-Key`**, minted once per user intent. Approve's
 *   is held against the document id so that repeated clicks are one approval; the rest are
 *   minted per submission, for the reasons in `sales/intent-keys.ts`.
 *
 * ## The list and a document are two routes now, not one piece of state
 *
 * `/sales` is the list; `/sales/invoices/:id` (and the credit-note mirror) is one open
 * document — the same move the purchases screen made (mirror of 46432a6). Routing them
 * rather than holding a `view` in state is what makes an invoice a link someone can send, a
 * page the browser's Back button returns from, and a URL that survives a refresh, and it is
 * what lets the document's breadcrumb be real. The document's *kind* is the path, so an
 * approved credit note opened cold from its URL knows it is a credit without the list
 * having chosen a tab.
 *
 * Which component an open document gets is still decided by its computed status and by
 * nothing else. A draft gets the editor; anything else gets the read-only view, because
 * after approval an edit is refused with `document_approved` and a form that only ever
 * fails is worse than no form at all.
 */
const TABS: readonly SalesDocumentKind[] = ['invoice', 'credit_note'];

/** The list status filter. Labels are the shared vocabulary (DS-X5); the values are the wire
 * statuses, so "Unpaid" filters `approved` — which also holds the overdue ones. */
const STATUS_FILTER_OPTIONS: readonly SelectOption[] = [
  { value: 'all', label: 'Any status' },
  { value: 'draft', label: 'Draft' },
  { value: 'approved', label: 'Unpaid' },
  { value: 'part_paid', label: 'Partly paid' },
  { value: 'paid', label: 'Paid' },
  { value: 'void', label: 'Void' },
];

const DOCUMENT_STATUSES: readonly DocumentStatus[] = [
  'draft',
  'approved',
  'part_paid',
  'paid',
  'void',
];

function asStatus(value: string): DocumentStatus | null {
  return DOCUMENT_STATUSES.find((status) => status === value) ?? null;
}

function asKind(value: string): SalesDocumentKind {
  return value === 'credit_note' ? 'credit_note' : 'invoice';
}

function asCardFilter(value: string): InvoiceCardFilter | null {
  return value === 'unpaid' || value === 'overdue' || value === 'paid' ? value : null;
}

/** List state lives in the URL (S-21), so Back from an open invoice returns to the same
 * tab, search and filters instead of resetting them. Module-level so the object is stable
 * for `useUrlFilters`. */
const FILTER_DEFAULTS = { kind: 'invoice', customer: 'all', status: 'all', q: '', card: '' };

/** The intent an approval carries to the read-only view it lands on: an invoice's
 * approval opens the Send dialog straight away. Carried as navigation state so a refresh of
 * the resulting URL is a plain view, not a re-send prompt. */
interface DocumentNavState {
  readonly send?: boolean;
}

export function SalesScreen(): ReactElement {
  return (
    <Routes>
      <Route index element={<SalesList />} />
      <Route path="invoices/:documentId" element={<DocumentRoute kind="invoice" />} />
      <Route path="credit-notes/:documentId" element={<DocumentRoute kind="credit_note" />} />
      {/* A stray sales path is the list, not a 404 — there is nothing else here to be. */}
      <Route path="*" element={<Navigate to="/sales" replace />} />
    </Routes>
  );
}

function SalesList(): ReactElement {
  const navigate = useNavigate();
  const [filters, setFilters] = useUrlFilters(FILTER_DEFAULTS);
  const [creating, setCreating] = useState(false);

  const kind = asKind(filters.kind);
  /** Invoice tab only: which summary card is tapped. Client-side, because neither "unpaid"
   * nor "overdue" is a filter `/v1/invoices` offers, so it narrows the page already loaded. */
  const cardFilter = kind === 'invoice' ? asCardFilter(filters.card) : null;
  const search = filters.q;
  const contactId = filters.customer === 'all' ? null : filters.customer;
  const status = asStatus(filters.status);

  const reference = useSalesReferenceData();
  const summary = useInvoicesSummary();
  /** Today, for the overdue pills and the summary cards to draw the line on the same day. */
  const asOf = summary.data?.asOf ?? todayLocal();

  const list = useDocumentList(kind, {
    ...(contactId === null ? {} : { contactId }),
    ...(status === null ? {} : { status }),
  });

  const words = vocabularyFor(kind);
  const customers = reference.data?.contacts.filter((contact) => contact.isCustomer) ?? [];

  /**
   * What the list actually shows. `cardFilter` narrows to the subset the tapped summary card
   * counts (`matchesCardFilter`); `search` is a case-insensitive substring over the document
   * number or the customer's name, on both tabs; and the invoice order is owed-first, then by
   * due date (`compareInvoicesForList`). Credit notes keep the server's own order.
   */
  const displayedDocuments = useMemo<readonly SalesDocumentSummary[]>(() => {
    const term = search.trim().toLowerCase();
    const filtered = list.items.filter((item) => {
      if (cardFilter !== null && !matchesCardFilter(item, cardFilter, asOf)) return false;
      if (term === '') return true;
      const customerName = reference.data?.contactsById.get(item.contactId)?.displayName ?? '';
      return (
        (item.documentNumber ?? '').toLowerCase().includes(term) ||
        customerName.toLowerCase().includes(term)
      );
    });
    return kind === 'invoice' ? [...filtered].sort(compareInvoicesForList) : filtered;
  }, [kind, list.items, cardFilter, search, asOf, reference.data]);

  /** How many filters are narrowing the list — the count on the compact "Filters" button.
   * The card filter shows on its highlighted card instead. */
  const activeFilterCount =
    (contactId !== null ? 1 : 0) + (status !== null ? 1 : 0) + (search.trim() !== '' ? 1 : 0);
  const anyNarrowing = activeFilterCount > 0 || cardFilter !== null;

  function clearFilters(): void {
    setFilters({ customer: 'all', status: 'all', q: '', card: '' });
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Invoices"
        subtitle="Invoices and credit notes you send to customers."
        actions={
          <Button
            variant="primary"
            onClick={() => {
              setCreating(true);
            }}
          >
            {`New ${words.singular.toLowerCase()}`}
          </Button>
        }
      />

      {/* Two series, never one list with a sign column: an invoice and a credit note are
          different documents with different numbers (D-36, D-39). */}
      <div
        role="tablist"
        aria-label="Sales documents"
        className="flex gap-6 border-b border-border"
      >
        {TABS.map((tab) => (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={tab === kind}
            onClick={() => {
              setFilters({ kind: tab, card: '' });
            }}
            className={cx(
              '-mb-px border-b-2 px-1 pb-2 text-base font-medium transition-colors',
              tab === kind
                ? 'border-text text-text'
                : 'border-transparent text-text-muted hover:text-text',
            )}
          >
            {vocabularyFor(tab).plural}
          </button>
        ))}
      </div>

      {reference.error != null && (
        <ErrorBanner error={reference.error} onRetry={reference.refetch} />
      )}

      {reference.data === null ? (
        <p className="text-text-muted">Loading customers, accounts and tax rates…</p>
      ) : customers.length === 0 ? (
        <EmptyState
          title="No customers yet"
          body={`${withArticle(words.singular.toLowerCase())} is addressed to a customer. Add your first customer, then come back.`}
          action={
            <Button
              variant="primary"
              onClick={() => {
                void navigate('/customers');
              }}
            >
              New customer
            </Button>
          }
        />
      ) : (
        <>
          {kind === 'invoice' && (
            <InvoicesSummaryCards
              summary={summary}
              activeFilter={cardFilter}
              onSelectFilter={(filter) => {
                setFilters({ card: cardFilter === filter ? '' : filter });
              }}
            />
          )}

          <FilterPanel activeCount={activeFilterCount}>
            <Field className="w-full md:w-80">
              <FieldLabel>Search</FieldLabel>
              <div className="relative">
                <SearchIcon />
                <TextInput
                  className="pl-9"
                  placeholder={`${words.numberLabel} or customer`}
                  value={search}
                  onChange={(event) => {
                    setFilters({ q: event.target.value });
                  }}
                />
              </div>
            </Field>

            <Field className="w-full md:w-64">
              <FieldLabel>Customer</FieldLabel>
              <Select
                value={filters.customer}
                options={[
                  { value: 'all', label: 'Any customer' },
                  ...customers.map((customer) => ({
                    value: customer.id,
                    label: customer.displayName,
                  })),
                ]}
                onValueChange={(value) => {
                  setFilters({ customer: value });
                }}
              />
            </Field>

            <Field className="w-full md:w-48">
              <FieldLabel>Status</FieldLabel>
              <Select
                value={filters.status}
                options={STATUS_FILTER_OPTIONS}
                onValueChange={(value) => {
                  setFilters({ status: value });
                }}
              />
            </Field>
          </FilterPanel>

          {list.error != null ? (
            <ErrorBanner error={list.error} onRetry={list.refetch} />
          ) : list.isPending ? (
            <p className="text-text-muted">Loading {words.plural.toLowerCase()}…</p>
          ) : (
            <DocumentList
              documents={displayedDocuments}
              kind={kind}
              reference={reference.data}
              asOf={asOf}
              truncated={list.truncated}
              {...(kind === 'invoice' && !anyNarrowing
                ? {
                    emptyAction: (
                      <Button
                        variant="primary"
                        onClick={() => {
                          setCreating(true);
                        }}
                      >
                        New invoice
                      </Button>
                    ),
                  }
                : {})}
              {...(anyNarrowing ? { filtered: { onClear: clearFilters } } : {})}
            />
          )}
        </>
      )}

      {reference.data !== null && (
        <NewDocumentDialog
          kind={kind}
          open={creating}
          onOpenChange={setCreating}
          reference={reference.data}
          onCreated={(created) => {
            void navigate(documentRoute(kind, created.id));
          }}
        />
      )}
    </div>
  );
}

/**
 * One document, addressed by the URL. The `kind` is the route's (an invoice path renders an
 * invoice), and the id is `:documentId`. A draft renders the editor; anything else renders
 * the read-only view — the same status split the list used to make in local state, now made
 * off the fetched document so a cold URL lands on the right component.
 */
function DocumentRoute({ kind }: { readonly kind: SalesDocumentKind }): ReactElement {
  const navigate = useNavigate();
  const location = useLocation();
  const { documentId } = useParams();
  const id = documentId ?? null;

  const reference = useSalesReferenceData();
  const opened = useDocument(kind, id);
  const words = vocabularyFor(kind);

  function toList(): void {
    void navigate('/sales');
  }

  if (reference.error != null) {
    return <ErrorBanner error={reference.error} onRetry={reference.refetch} />;
  }
  if (reference.data === null) {
    return <p className="text-text-muted">Loading customers, accounts and tax rates…</p>;
  }
  if (opened.error != null) {
    return <ErrorBanner error={opened.error} onRetry={opened.refetch} />;
  }
  if (opened.document === null) {
    return <p className="text-text-muted">Loading the {words.singular.toLowerCase()}…</p>;
  }

  if (opened.document.status === 'draft') {
    return (
      <DocumentEditor
        /** Keyed by the document, so opening another one remounts the editor rather than
         * merging one document's rows into another's. */
        key={opened.document.id}
        document={opened.document}
        kind={kind}
        reference={reference.data}
        onBack={toList}
        onApproved={(approved, opts) => {
          // Approving posted the journal; the cache is already the approved document (the
          // editor set it), so navigating to the same URL re-renders it as the read-only
          // view. The `send` intent rides along so an approved invoice opens the Send
          // dialog on arrival.
          void navigate(documentRoute(kind, approved.id), {
            state: { send: opts?.openSend === true } satisfies DocumentNavState,
          });
        }}
        onDiscarded={toList}
      />
    );
  }

  const navState = (location.state ?? null) as DocumentNavState | null;
  return (
    <DocumentView
      key={opened.document.id}
      document={opened.document}
      kind={kind}
      reference={reference.data}
      onBack={toList}
      initialSend={navState?.send === true}
      onChanged={opened.refetch}
    />
  );
}

/** The magnifier inside the search field — `currentColor`, so it inherits the token below. */
function SearchIcon(): ReactElement {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      aria-hidden
      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted"
    >
      <circle cx="9" cy="9" r="6" />
      <path d="m14 14 3.5 3.5" />
    </svg>
  );
}
