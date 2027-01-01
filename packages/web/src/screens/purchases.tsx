import type { ReactElement } from 'react';
import { Navigate, Route, Routes, useNavigate, useParams, useSearchParams } from 'react-router-dom';

import { useCan } from '../auth/use-can';
import { ErrorBanner } from '../components';
import { documentRoute } from '../lib/routes';
import { BillCaptureTab } from './bill-captures';
import { billAsDocument, vendorCreditAsDocument, vocabularyFor } from './purchases/ap-document';
import type { ApDocument, DocumentKind } from './purchases/ap-document';
import { BillsTab } from './purchases/bills-tab';
import { DocumentEditor } from './purchases/document-editor';
import { billsTabPath } from './purchases/page-header';
import { PaymentsTab } from './purchases/payments-tab';
import {
  useBill,
  useBills,
  useEmployees,
  useReferenceData,
  useVendorCredit,
} from './purchases/queries';
import { VendorCreditsTab } from './purchases/vendor-credits-tab';

/**
 * Everything about bills, on one page (OB-069, D-UX-16).
 *
 * `/purchases` is the lists, one tab each for bills, captured bills, vendor credits and
 * payments, named by `?tab=`. `/purchases/bills/:id` (and `…/new`, and the vendor-credit
 * mirror) is one document. A document is a route and not a piece of state so that a bill is a
 * link someone can send and a page the Back button returns from; its *kind* is the path, so a
 * vendor credit opened cold from its URL knows it is a credit.
 */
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
  const [params] = useSearchParams();
  const can = useCan();

  const tab = params.get('tab');
  if (tab === 'capture') return <BillCaptureTab />;
  if (tab === 'credits') return <VendorCreditsTab />;
  if (tab === 'payments') return <PaymentsTab />;
  if (can('bills.read')) return <BillsTab />;
  // The menu entry leads here for anyone who can see any of it, and someone who only handles
  // payments or credits should land on those rather than on a refusal.
  return can('vendor_credits.read') ? <VendorCreditsTab /> : <PaymentsTab />;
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
    void navigate(billsTabPath(kind === 'bill' ? 'bills' : 'credits'));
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
        // The recovery the duplicate refusal offers (D-36): it names the colliding bill, and
        // this opens the list searched for it.
        void navigate(
          `/purchases?${new URLSearchParams({ vendor: contactId, q: vendorReference }).toString()}`,
        );
      }}
    />
  );
}
