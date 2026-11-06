import type { ReactElement, ReactNode } from 'react';

import { DocumentHeader as DocumentHeaderFrame, Pill, formatMoney } from '../../components';
import { daysBetween, formatDate } from '../../lib/dates';
import { dueDateOf } from './queries';
import { isOverdue, listStatusOf, statusPresentation } from './invoice-list';
import type { SalesDocument, SalesDocumentKind } from './queries';
import { vocabularyFor } from './vocabulary';

/**
 * The invoice / credit-note header shared by the read-only detail and the editor (DS-P3):
 * "Invoice 7 · Customer", ONE status pill, an issued/due line, the balance block, and the
 * actions the caller chose for this state (DS-A2). The frame — layout, the compact bottom
 * action bar — is `components/DocumentHeader`; this file only decides the words.
 *
 * `document` is nullable for the same reason as before: a fresh draft has no number yet and
 * `statusPresentation` needs a real document, so a null one falls back to a plain "Draft".
 */
export interface SalesDocumentHeaderProps {
  readonly kind: SalesDocumentKind;
  readonly document: SalesDocument | null;
  readonly customerName: string | null;
  readonly asOf: string;
  readonly actions: ReactNode;
  readonly onNavigateList: () => void;
}

/** `7` reads as "#7"; an org-chosen format such as `INV-0007` already says what it is. */
export function numberLabel(documentNumber: string): string {
  return /^\d+$/.test(documentNumber) ? `#${documentNumber}` : documentNumber;
}

export function SalesDocumentHeader({
  kind,
  document,
  customerName,
  asOf,
  actions,
  onNavigateList,
}: SalesDocumentHeaderProps): ReactElement {
  const vocabulary = vocabularyFor(kind);
  const base =
    document?.documentNumber != null
      ? `${vocabulary.singular} ${numberLabel(document.documentNumber)}`
      : `New ${vocabulary.singular.toLowerCase()}`;
  const title = customerName === null ? base : `${base} · ${customerName}`;

  const presentation = document ? statusPresentation(document, asOf) : null;
  const overdue = document !== null && isOverdue(document, asOf);
  const dueDate = document === null ? null : dueDateOf(document);
  // "Overdue 32 days" says how bad it is in the pill itself, so colour is never the only
  // signal (DS-C4, DS-D3).
  const pillLabel =
    presentation === null
      ? 'Draft'
      : overdue && dueDate !== null
        ? `Overdue ${pluralDays(daysBetween(dueDate, asOf))}`
        : presentation.label;

  const metaParts: string[] = [];
  if (document !== null) {
    metaParts.push(`Issued ${formatDate(document.issueDate)}`);
    if (dueDate !== null) metaParts.push(`Due ${formatDate(dueDate)}`);
    if (document.reference !== null && document.reference !== '') {
      metaParts.push(`Reference ${document.reference}`);
    }
  }

  const status = document === null ? null : listStatusOf(document, asOf);
  const balance =
    document === null || status === 'void'
      ? undefined
      : document.status === 'draft'
        ? { label: 'Total', amount: formatMoney(document.totals.gross) }
        : {
            label: kind === 'invoice' ? 'Balance due' : vocabulary.outstandingLabel,
            amount: formatMoney(document.settlement.outstanding),
            detail: `${formatMoney(document.totals.gross)} total · ${formatMoney(document.settlement.allocated)} ${kind === 'invoice' ? 'paid' : 'applied'}`,
          };

  return (
    <DocumentHeaderFrame
      breadcrumb={
        <nav aria-label="Breadcrumb">
          <ol className="flex flex-wrap items-center gap-1.5">
            <li>
              <button type="button" onClick={onNavigateList} className="hover:underline">
                Sales
              </button>
            </li>
            <li aria-hidden>›</li>
            <li>
              <button type="button" onClick={onNavigateList} className="hover:underline">
                {vocabulary.plural}
              </button>
            </li>
            <li aria-hidden>›</li>
            <li aria-current="page" className="text-text">
              {base}
            </li>
          </ol>
        </nav>
      }
      title={title}
      status={<Pill tone={presentation?.tone ?? 'muted'}>{pillLabel}</Pill>}
      {...(metaParts.length > 0 ? { meta: metaParts.join(' · ') } : {})}
      {...(balance === undefined ? {} : { balance })}
      actions={actions}
    />
  );
}

function pluralDays(days: number): string {
  return `${String(days)} ${days === 1 ? 'day' : 'days'}`;
}
