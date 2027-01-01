import type { ReactElement } from 'react';
import {
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom';

import { useCan } from '../auth/use-can';
import { ErrorBanner } from '../components';
import { documentRoute } from '../lib/routes';
import { CreditNotesTab } from './sales/credit-notes-tab';
import { DocumentEditor } from './sales/document-editor';
import { DocumentView } from './sales/document-view';
import { InvoicesTab } from './sales/invoices-tab';
import { invoicesTabPath } from './sales/page-header';
import { PaymentsTab } from './sales/payments-tab';
import { useDocument, useSalesReferenceData } from './sales/queries';
import type { SalesDocumentKind } from './sales/queries';
import { RecurringTab } from './sales/recurring-tab';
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
 * ## The lists and a document are different routes
 *
 * `/sales` is the lists, one tab each for invoices, recurring schedules, credit notes and
 * payments, named by `?tab=` (the mirror of `purchases.tsx`). `/sales/invoices/:id` (and the
 * credit-note mirror) is one open document. A document is a route rather than a piece of
 * state so that an invoice is a link someone can send, a page the Back button returns from,
 * and a URL that survives a refresh. The document's *kind* is the path, so a credit note
 * opened cold from its URL knows it is a credit.
 *
 * Which component an open document gets is still decided by its computed status and by
 * nothing else. A draft gets the editor; anything else gets the read-only view, because
 * after approval an edit is refused with `document_approved` and a form that only ever
 * fails is worse than no form at all.
 */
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

/** What the summary cards called their filters before the list moved to the register. */
const LEGACY_CARD_STATE: Readonly<Record<string, string>> = {
  unpaid: 'open',
  overdue: 'overdue',
  paid: 'paid',
};

/** Links and bookmarks made before the tabs, rewritten to today's names. `null` if none. */
function fromLegacyParams(params: URLSearchParams): string | null {
  const kind = params.get('kind');
  const card = params.get('card');
  if (kind === null && card === null) return null;

  const next = new URLSearchParams(params);
  next.delete('kind');
  next.delete('card');
  if (kind === 'credit_note') next.set('tab', 'credits');
  const state = card === null ? undefined : LEGACY_CARD_STATE[card];
  if (state !== undefined) next.set('state', state);
  return next.toString();
}

function SalesList(): ReactElement {
  const [params] = useSearchParams();
  const can = useCan();

  const rewritten = fromLegacyParams(params);
  if (rewritten !== null) {
    return <Navigate to={{ pathname: '/sales', search: rewritten }} replace />;
  }

  const tab = params.get('tab');
  if (tab === 'recurring') return <RecurringTab />;
  if (tab === 'credits') return <CreditNotesTab />;
  if (tab === 'payments') return <PaymentsTab />;
  if (can('invoices.read')) return <InvoicesTab />;
  // The menu entry leads here for anyone who can see any of it, and someone who only handles
  // credits or payments should land on those rather than on a refusal.
  return can('credit_notes.read') ? <CreditNotesTab /> : <PaymentsTab />;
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
    void navigate(invoicesTabPath(kind === 'invoice' ? 'invoices' : 'credits'));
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
