import type { ReactElement } from 'react';
import { useMemo, useState } from 'react';
import { Navigate, Route, Routes, useNavigate, useParams } from 'react-router-dom';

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
import { cx } from '../lib/cx';
import { todayLocal } from '../lib/dates';
import { documentRoute } from '../lib/routes';
import { useUrlFilters } from '../lib/use-url-filters';
import {
  billAsDocument,
  billSummaryAsDocument,
  compareBillsForList,
  matchesCardFilter,
  STATUS_LABELS,
  vendorCreditAsDocument,
  vendorCreditSummaryAsDocument,
  vocabularyFor,
} from './purchases/ap-document';
import type {
  ApDocument,
  ApDocumentSummary,
  BillCardFilter,
  DocumentKind,
} from './purchases/ap-document';
import { DocumentEditor } from './purchases/document-editor';
import { DocumentList } from './purchases/document-list';
import {
  useBill,
  useBills,
  useBillsSummary,
  useEmployees,
  useReferenceData,
  useVendorCredit,
  useVendorCredits,
} from './purchases/queries';
import { BillsSummaryCards } from './purchases/summary-cards';
import type { DocumentStatus } from './purchases/queries';

/**
 * OB-069 — purchases: bills and vendor credits.
 *
 * Two documents on one screen because they are the two halves of one question ("what do we
 * owe this vendor, and what do they owe back"), and two tabs rather than one merged list
 * because they are separate series to the people who read them: each has its own gapless
 * per-org sequence (D-36), and a vendor credit is a document in its own right rather than
 * a negative bill (D-39).
 *
 * ## The list and a document are two routes now, not one piece of state
 *
 * `/purchases` is the list; `/purchases/bills/:id` (and `…/new`, and the vendor-credit
 * mirror) is one document. Routing them rather than holding a `view` in state is what makes
 * a bill a link someone can send, a page the browser's Back button returns from, and a URL
 * that survives a refresh — the deep-link the journal-entry screen's comment deferred. The
 * document's *kind* is the path, so an approved vendor credit opened cold from its URL knows
 * it is a credit without the list having chosen a tab.
 *
 * ## What this screen is careful about
 *
 * **Whose number is whose.** A bill carries two: ours, allocated at approval, and the
 * vendor's, typed in by hand. The list gives them separate, owner-named columns and the
 * editor's field is labelled `Vendor's invoice number` — because a user who types our
 * number into that box has recorded the wrong thing and nothing downstream will complain
 * (D-36).
 *
 * **Nothing here is computed that the server computes.** Status, what is outstanding, and
 * every tax figure arrive derived (D-34, D-35, D-38). This screen displays them.
 */
const STATUS_FILTER_OPTIONS: readonly SelectOption[] = [
  { value: 'all', label: 'Any status' },
  { value: 'draft', label: STATUS_LABELS.draft },
  { value: 'approved', label: STATUS_LABELS.approved },
  { value: 'part_paid', label: STATUS_LABELS.part_paid },
  { value: 'paid', label: STATUS_LABELS.paid },
  { value: 'void', label: STATUS_LABELS.void },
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

/** The list's filters live in the URL (DS-P2), so a filtered list can be linked and survives a
 * reload. `tab` is the document kind; `q` is the vendor's invoice number (bills only). */
const FILTER_DEFAULTS = { tab: 'bills', vendor: '', status: '', q: '' };

export function PurchasesScreen(): ReactElement {
  return (
    <Routes>
      <Route index element={<PurchasesList />} />
      <Route path="bills/new" element={<DocumentRoute kind="bill" />} />
      <Route path="bills/:documentId" element={<DocumentRoute kind="bill" />} />
      <Route path="vendor-credits/new" element={<DocumentRoute kind="vendor_credit" />} />
      <Route path="vendor-credits/:documentId" element={<DocumentRoute kind="vendor_credit" />} />
      {/* A stray purchases path is the list, not a 404 — there is nothing else here to be. */}
      <Route path="*" element={<Navigate to="/purchases" replace />} />
    </Routes>
  );
}

function PurchasesList(): ReactElement {
  const navigate = useNavigate();
  const [params, setParams] = useUrlFilters(FILTER_DEFAULTS);

  const kind: DocumentKind = params.tab === 'credits' ? 'vendor_credit' : 'bill';
  const filters = {
    contactId: params.vendor === '' ? null : params.vendor,
    status: asStatus(params.status),
    reference: kind === 'bill' ? params.q : '',
  };
  /** The summary card tapped, if any — a client-side narrowing on top of the server
   * filters (`matchesCardFilter`). Bills only; the vendor-credit tab shows no cards. */
  const [cardFilter, setCardFilter] = useState<BillCardFilter | null>(null);

  const reference = useReferenceData();
  const summary = useBillsSummary();
  /** Today, for the overdue pill — the summary's own as-at date, so the pill and the
   * "total overdue" card draw the line on the same day. */
  const asOf = summary.data?.asOf ?? todayLocal();

  // `reference` is a bills-only server filter; a credit tab ignores `q` so a stale search
  // does not silently narrow it.
  const bills = useBills(filters);
  const vendorCredits = useVendorCredits(filters.contactId, filters.status);
  const hasNonVendorRow = (kind === 'bill' ? bills.items : vendorCredits.items).some(
    (item) => reference.data !== null && !reference.data.vendorsById.has(item.contactId),
  );
  const employeesById = useEmployees(hasNonVendorRow);

  const list = kind === 'bill' ? bills : vendorCredits;
  const vocabulary = vocabularyFor(kind);

  const summaries = useMemo<readonly ApDocumentSummary[]>(
    () =>
      kind === 'bill'
        ? bills.items.map(billSummaryAsDocument)
        : vendorCredits.items.map(vendorCreditSummaryAsDocument),
    [kind, bills.items, vendorCredits.items],
  );

  /**
   * What the list actually shows: bills default to owed-first-then-due order
   * (`compareBillsForList`) and, when a summary card is active, narrow to the subset it
   * counts. Vendor credits keep the server's order and take no card filter.
   */
  const displayedSummaries = useMemo<readonly ApDocumentSummary[]>(() => {
    if (kind !== 'bill') return summaries;
    const filtered =
      cardFilter === null
        ? summaries
        : summaries.filter((item) => matchesCardFilter(item, cardFilter, asOf));
    return [...filtered].sort(compareBillsForList);
  }, [kind, summaries, cardFilter, asOf]);

  /** How many server filters are set — the badge on the compact "Filters" button, so a
   * collapsed panel still says whether the list is narrowed. The card filter is excluded:
   * its state shows on the highlighted card itself. */
  const activeFilterCount =
    (filters.contactId !== null ? 1 : 0) +
    (filters.status !== null ? 1 : 0) +
    (filters.reference.trim() !== '' ? 1 : 0);

  const filterControls = (
    <>
      {kind === 'bill' && (
        /**
         * The filter that exists on bills and on nothing else, presented as the primary
         * search. "Have we already entered this bill" is a question someone asks with the
         * vendor's number in their hand; nobody looks an invoice up by the customer's
         * purchase-order number (D-36). It stays the server-side `reference` filter — and so
         * the duplicate-recovery hook — rather than a broad text search the API does not offer.
         */
        <Field className="min-w-64 flex-1">
          <div className="relative">
            <SearchIcon />
            <TextInput
              className="pl-9"
              aria-label="Vendor’s invoice number"
              placeholder="Search by the vendor’s invoice number…"
              value={params.q}
              onChange={(event) => setParams({ q: event.target.value })}
            />
          </div>
        </Field>
      )}

      <Field className="w-64 max-w-full">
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
          onValueChange={(value) => setParams({ vendor: value === 'all' ? '' : value })}
        />
      </Field>

      <Field className="w-40 max-w-full">
        <FieldLabel>Status</FieldLabel>
        <Select
          value={params.status === '' ? 'all' : params.status}
          options={STATUS_FILTER_OPTIONS}
          onValueChange={(value) => setParams({ status: value === 'all' ? '' : value })}
        />
      </Field>
    </>
  );

  const narrowed = activeFilterCount > 0 || cardFilter !== null;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4">
        <PageHeader
          title={vocabulary.plural}
          subtitle={
            kind === 'bill'
              ? 'What you owe your vendors.'
              : 'Credits your vendors have issued to you.'
          }
          actions={
            <Button variant="primary" onClick={() => void navigate(documentRoute(kind, 'new'))}>
              New {vocabulary.singular}
            </Button>
          }
        />

        {/**
         * Underlined tabs, but plain buttons with `aria-pressed` rather than the ARIA
         * `tablist`/`tab` pattern: that pattern also owes a `tabpanel` and arrow-key roving
         * focus, and half of it is worse than none. This is the original `role="group"`
         * toggle restyled, so its accessible shape is unchanged.
         */}
        <div className="flex gap-6 border-b border-border" role="group" aria-label="Document type">
          {(['bill', 'vendor_credit'] as const).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={kind === option}
              onClick={() => {
                setParams({ tab: option === 'bill' ? 'bills' : 'credits' });
                setCardFilter(null);
              }}
              className={cx(
                '-mb-px border-b-2 px-1 pb-2 text-sm font-medium transition-colors',
                kind === option
                  ? 'border-text text-text'
                  : 'border-transparent text-text-muted hover:text-text',
              )}
            >
              {vocabularyFor(option).plural}
            </button>
          ))}
        </div>
      </div>

      {reference.error != null && (
        <ErrorBanner error={reference.error} onRetry={reference.refetch} />
      )}

      {reference.data === null ? (
        <p className="text-text-subtle">Loading vendors, accounts and tax rates…</p>
      ) : (
        <>
          {kind === 'bill' && (
            <BillsSummaryCards
              summary={summary}
              activeFilter={cardFilter}
              onSelectFilter={(filter) =>
                setCardFilter((current) => (current === filter ? null : filter))
              }
            />
          )}

          <FilterPanel activeCount={activeFilterCount}>{filterControls}</FilterPanel>

          {list.error != null ? (
            <ErrorBanner error={list.error} onRetry={list.refetch} />
          ) : list.isPending ? (
            <p className="text-text-subtle">Loading {vocabulary.plural.toLowerCase()}…</p>
          ) : (
            <DocumentList
              kind={kind}
              items={displayedSummaries}
              reference={reference.data}
              employeesById={employeesById}
              asOf={asOf}
              truncated={list.truncated}
              filtered={
                narrowed
                  ? {
                      onClear: () => {
                        // One patch (not `clear`): the tab stays, so clearing filters never
                        // flips bills to credits.
                        setParams({ vendor: '', status: '', q: '' });
                        setCardFilter(null);
                      },
                    }
                  : undefined
              }
            />
          )}
        </>
      )}
    </div>
  );
}

/**
 * One document, addressed by the URL. The `kind` is the route's (a bill path renders a bill
 * editor); the id is `:documentId`, or absent on the `…/new` path — a create.
 */
function DocumentRoute({ kind }: { readonly kind: DocumentKind }): ReactElement {
  const navigate = useNavigate();
  const { documentId } = useParams();
  const id = documentId ?? null;

  const reference = useReferenceData();
  const bill = useBill(kind === 'bill' ? id : null);
  const credit = useVendorCredit(kind === 'vendor_credit' ? id : null);
  // An expense opens here too (it is a bill to an employee), and its payee is not in the
  // vendor list, so name it from the employee lookup instead of "this vendor".
  const documentContactId = (kind === 'bill' ? bill.document : credit.document)?.contactId;
  const employeesById = useEmployees(
    documentContactId !== undefined &&
      reference.data !== null &&
      !reference.data.vendorsById.has(documentContactId),
  );

  /**
   * The bills a vendor credit could be applied to. Fetched for the credit's own vendor,
   * because a credit may only be applied to that vendor's bills, and unfiltered by status
   * because the dialog reads the server's `status` and `settlement` to decide which can
   * take one (D-34).
   */
  const vendorBills = useBills({
    contactId: credit.document?.contactId ?? null,
    status: null,
    reference: '',
  });

  const vocabulary = vocabularyFor(kind);
  const source = kind === 'bill' ? bill : credit;
  const openDocument: ApDocument | null =
    kind === 'bill'
      ? bill.document === null
        ? null
        : billAsDocument(bill.document)
      : credit.document === null
        ? null
        : vendorCreditAsDocument(credit.document);

  /** A stored document is editable only once it has arrived; a new one has nothing to wait for. */
  const documentReady = id === null || openDocument !== null;

  function toList(): void {
    void navigate(kind === 'bill' ? '/purchases' : '/purchases?tab=credits');
  }

  if (reference.data === null) {
    return (
      <>
        {reference.error != null && (
          <ErrorBanner error={reference.error} onRetry={reference.refetch} />
        )}
        {reference.error == null && (
          <p className="text-text-subtle">Loading vendors, accounts and tax rates…</p>
        )}
      </>
    );
  }

  if (source.error != null) {
    return <ErrorBanner error={source.error} onRetry={source.refetch} />;
  }

  if (!documentReady) {
    return <p className="text-text-subtle">Loading the {vocabulary.singular}…</p>;
  }

  return (
    <DocumentEditor
      /**
       * Keyed by the document so a different one remounts the editor rather than merging one
       * document's lines into another's. On create the key moves `new → :id` once, right after
       * the first save when nothing is unsaved, so the remount reloads the just-saved document
       * cleanly rather than losing edits.
       */
      key={`${kind}:${id ?? 'new'}`}
      kind={kind}
      document={openDocument}
      reference={reference.data}
      employeesById={employeesById}
      vendorBills={kind === 'vendor_credit' ? vendorBills.items : []}
      onCreated={(newId) => void navigate(documentRoute(kind, newId), { replace: true })}
      onDiscarded={toList}
      onBack={toList}
      onFindDuplicate={(contactId, vendorReference) => {
        // The recovery the duplicate refusal offers, and the reason `GET /v1/bills` takes a
        // `reference` filter at all (D-36): the refusal names the colliding bill, and this
        // opens the list filtered to it — a bill is always a bill, so the default tab is right.
        void navigate(
          `/purchases?${new URLSearchParams({ vendor: contactId, q: vendorReference }).toString()}`,
        );
      }}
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
      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-subtle"
    >
      <circle cx="9" cy="9" r="6" />
      <path d="m14 14 3.5 3.5" />
    </svg>
  );
}
