import type { ReactElement, ReactNode } from 'react';

import {
  EmptyState,
  Pill,
  ROW_LINK_ROW_CLASSES,
  ResponsiveTable,
  RowLink,
  formatMoney,
} from '../../components';
import { cx } from '../../lib/cx';
import { daysBetween, formatDate } from '../../lib/dates';
import { documentRoute } from '../../lib/routes';
import { useIsCompact } from '../../lib/use-viewport';
import { isOverdue, statusPresentation } from './invoice-list';
import { dueDateOf } from './queries';
import type { SalesDocumentKind, SalesDocumentSummary, SalesReferenceData } from './queries';
import { vocabularyFor } from './vocabulary';

/**
 * A page of invoices or credit notes (OB-069 UI redesign, the AR mirror of
 * `purchases/document-list.tsx`; OB-271).
 *
 * ## `status` and `outstanding` are read, never derived
 *
 * Both are on every summary and neither is a column: the status comes from the journals
 * and the allocations, and what is outstanding is the total minus the allocations applied
 * — computed by the server on read (D-34, D-38). A list that summed allocations itself
 * would be a second definition of outstanding, which is the divergence spec §11's
 * subledger-agreement invariant exists to catch. The one thing derived here is the
 * **overdue** presentation — a date comparison against `asOf`, not a money figure — which
 * `statusPresentation` and `isOverdue` draw the same way the summary's `totalOverdue` does.
 *
 * ## The number column is empty for drafts, and that is the design
 *
 * A draft holds no number, because one reserved by a draft that was then discarded would
 * leave a gap — and a gap in a document series is indistinguishable from a deleted
 * document (D-36). So the column says "Draft" rather than showing a provisional number
 * that might never be issued.
 *
 * ## Whole-row navigation (DS-P2)
 *
 * The number is a real link whose overlay covers the row (`RowLink`), so a click anywhere
 * opens the document and the keyboard has exactly one tab stop per row.
 *
 * Below `md` this renders as a stack of cards instead of the table (D-123's compact tier).
 */
export interface DocumentListProps {
  readonly documents: readonly SalesDocumentSummary[];
  readonly kind: SalesDocumentKind;
  readonly reference: SalesReferenceData;
  /** The date the overdue pill is measured against — today, echoed from the summary. */
  readonly asOf: string;
  readonly truncated: boolean;
  /** The empty state's call to action ("New invoice"); absent for a credit note. */
  readonly emptyAction?: ReactNode;
  /** Set only while a filter is narrowing the list, so the empty state offers to clear it. */
  readonly filtered?: { readonly onClear: () => void } | undefined;
}

/** Why a document looks the way it does, in words a screen reader gets too (DS-C4). */
function overdueText(document: SalesDocumentSummary, asOf: string): string | null {
  if (!isOverdue(document, asOf)) return null;
  const due = dueDateOf(document);
  if (due === null) return null;
  const days = daysBetween(due, asOf);
  return `Overdue ${String(days)} ${days === 1 ? 'day' : 'days'}`;
}

/** A voided document owes nothing; a draft has settled nothing and is in no ledger, so
 * both show a dash rather than a zero that would read as "fully paid". */
function balanceText(document: SalesDocumentSummary): string {
  return document.status === 'draft' || document.status === 'void'
    ? '—'
    : formatMoney(document.settlement.outstanding);
}

export function DocumentList({
  documents,
  kind,
  reference,
  asOf,
  truncated,
  emptyAction,
  filtered,
}: DocumentListProps): ReactElement {
  const words = vocabularyFor(kind);
  const isCompact = useIsCompact();

  if (documents.length === 0) {
    return (
      <EmptyState
        title={`No ${words.plural.toLowerCase()} yet`}
        body={words.emptyList}
        {...(emptyAction === undefined ? {} : { action: emptyAction })}
        {...(filtered === undefined ? {} : { filtered })}
      />
    );
  }

  function customerName(document: SalesDocumentSummary): string {
    return reference.contactsById.get(document.contactId)?.displayName ?? 'Unknown contact';
  }

  return (
    <div className="flex flex-col gap-2">
      {isCompact ? (
        <ul className="flex flex-col gap-3" aria-label={words.plural}>
          {documents.map((document) => (
            <DocumentCard
              key={document.id}
              kind={kind}
              document={document}
              customerName={customerName(document)}
              asOf={asOf}
            />
          ))}
        </ul>
      ) : (
        <ResponsiveTable>
          <table className="w-full border-collapse text-base">
            <caption className="sr-only">{words.plural}</caption>
            <thead>
              <tr className="text-left text-sm text-text-muted">
                <th scope="col" className="p-2 font-medium">
                  {words.numberLabel}
                </th>
                <th scope="col" className="p-2 font-medium">
                  Customer
                </th>
                {kind === 'invoice' && (
                  <th scope="col" className="p-2 font-medium">
                    Due
                  </th>
                )}
                <th scope="col" className="p-2 font-medium">
                  Status
                </th>
                <th scope="col" className="p-2 text-right font-medium">
                  Total
                </th>
                <th scope="col" className="p-2 text-right font-medium">
                  {words.outstandingLabel}
                </th>
              </tr>
            </thead>
            <tbody>
              {documents.map((document) => {
                const status = statusPresentation(document, asOf);
                const lateness = overdueText(document, asOf);
                const name = customerName(document);
                return (
                  <tr
                    key={document.id}
                    className={cx(ROW_LINK_ROW_CLASSES, 'border-t border-border')}
                  >
                    <td className="p-2 tabular-nums">
                      <RowLink
                        to={documentRoute(kind, document.id)}
                        {...(document.documentNumber === null
                          ? { 'aria-label': `Draft ${words.singular.toLowerCase()} for ${name}` }
                          : {})}
                      >
                        {document.documentNumber ?? 'Draft'}
                      </RowLink>
                    </td>
                    <td className="p-2 text-text">{name}</td>
                    {kind === 'invoice' && (
                      <td className="p-2 text-text-muted">
                        <span className="tabular-nums">{formatDate(dueDateOf(document))}</span>
                        {lateness !== null && (
                          <span className="block text-sm text-danger-text">{lateness}</span>
                        )}
                      </td>
                    )}
                    <td className="p-2">
                      <Pill tone={status.tone}>{status.label}</Pill>
                    </td>
                    <td className="p-2 text-right font-mono tabular-nums text-text">
                      {formatMoney(document.totals.gross)}
                    </td>
                    <td className="p-2 text-right font-mono tabular-nums text-text">
                      {balanceText(document)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </ResponsiveTable>
      )}

      {truncated && (
        <p className="text-sm text-text-muted">
          Showing the first page. Filter by customer or status to find the rest.
        </p>
      )}
    </div>
  );
}

/**
 * One invoice or credit note as a card, for the compact tier.
 *
 * The customer's name is the row link, so a tap anywhere on the card opens the document.
 * Both labels switch on whether anything is still owed: while a balance remains the left
 * block shows the due date and the right block what is left to collect; once nothing is owed
 * the left block shows when it was issued and the right block the document's total.
 */
function DocumentCard({
  kind,
  document,
  customerName,
  asOf,
}: {
  readonly kind: SalesDocumentKind;
  readonly document: SalesDocumentSummary;
  readonly customerName: string;
  readonly asOf: string;
}): ReactElement {
  const words = vocabularyFor(kind);
  const status = statusPresentation(document, asOf);
  const lateness = overdueText(document, asOf);
  const closed = document.status === 'void' || document.status === 'draft';
  const settled = document.settlement.outstanding === '0';
  const owing = !settled && !closed;
  const subline = document.documentNumber === null ? 'Draft' : document.documentNumber;

  return (
    <li
      className={cx(
        ROW_LINK_ROW_CLASSES,
        'flex flex-col gap-3 rounded-lg border border-border bg-surface p-4',
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-lg font-semibold">
            <RowLink
              to={documentRoute(kind, document.id)}
              aria-label={`${words.singular} ${subline} for ${customerName}`}
            >
              {customerName}
            </RowLink>
          </p>
          <p className="truncate text-sm tabular-nums text-text-muted">{subline}</p>
        </div>
        <div className="flex flex-shrink-0 flex-wrap items-center justify-end gap-1">
          <Pill tone={status.tone}>{status.label}</Pill>
        </div>
      </div>

      <div className="flex items-end justify-between gap-3 border-t border-border pt-3">
        <div>
          <p className="text-sm font-medium text-text-muted">{owing ? 'Due date' : 'Issued'}</p>
          <p className="mt-0.5 text-sm tabular-nums text-text">
            {owing ? formatDate(dueDateOf(document)) : formatDate(document.issueDate)}
          </p>
          {owing && lateness !== null && <p className="text-sm text-danger-text">{lateness}</p>}
        </div>
        <div className="text-right">
          <p className="text-sm font-medium text-text-muted">
            {owing ? words.outstandingLabel : 'Total amount'}
          </p>
          <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-text">
            {document.status === 'void'
              ? '—'
              : formatMoney(owing ? document.settlement.outstanding : document.totals.gross)}
          </p>
        </div>
      </div>
    </li>
  );
}
