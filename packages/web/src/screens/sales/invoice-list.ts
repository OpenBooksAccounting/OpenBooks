import type { PillTone } from '../../components';
import { DOCUMENT_STATUS, documentListStatus } from '../../lib/vocab';
import type { DocumentListStatus } from '../../lib/vocab';
import { dueDateOf } from './queries';
import type { DocumentStatus, SalesDocument, SalesDocumentSummary } from './queries';

/**
 * How one invoice or credit note presents itself: the AR mirror of
 * `purchases/ap-document.ts`'s `statusPresentation`. The list itself is the server's
 * (`/v1/invoice-register`), which derives the same states in SQL.
 *
 * ## Overdue is a derived display state, not a stored one
 *
 * It is `dueDate < asOf` on two calendar-date strings, the same comparison a `<` on ISO
 * `YYYY-MM-DD` text answers correctly without parsing either side. That is different in
 * kind from `status` and the totals on every `SalesDocumentSummary`, which arrive computed
 * (D-34, D-38) and are never to be re-derived here — a date comparison is not a money
 * computation and does not risk disagreeing with the server the way a second
 * implementation of settlement would.
 */

/**
 * The status/overdue helpers read only `status`, `settlement` and the due date, which the
 * list summary and the full document both carry — so the detail header and the list draw
 * their pills from one definition rather than two. `dueDateOf` already accepts either.
 */
type StatusItem = SalesDocument | SalesDocumentSummary;

/**
 * Whether an invoice or credit note is overdue: something is still owed, it has a due
 * date, and that date is behind `asOf`. Used both by `statusPresentation` and by the list
 * to color the due-date and still-owed cells red — one definition of "overdue" rather
 * than two that could drift apart.
 */
export function isOverdue(item: StatusItem, asOf: string): boolean {
  // A void or draft document owes nothing, whatever its summary balance says, so it is
  // never "overdue": one definition, shared with the pill (`documentListStatus`).
  return listStatusOf(item, asOf) === 'overdue';
}

/**
 * The one status an invoice or credit note shows, on the list and in the detail header
 * (DS-X5): the shared AR/AP vocabulary in `lib/vocab`, so "Unpaid" cannot be "Approved" on
 * one screen and "Settled" on another. Overdue is derived from the due date and `asOf`, and
 * a part-paid document past its due date is still labelled by the date.
 */
export function listStatusOf(item: StatusItem, asOf: string): DocumentListStatus {
  return documentListStatus(
    { status: item.status, outstanding: item.settlement.outstanding, dueDate: dueDateOf(item) },
    asOf,
  );
}

// A credit is not "unpaid": it is available until invoices have used it up.
export const CREDIT_STATUS: Readonly<Record<DocumentStatus, { label: string; tone: PillTone }>> = {
  draft: DOCUMENT_STATUS.draft,
  approved: { label: 'Open', tone: 'accent' },
  part_paid: { label: 'Partly applied', tone: 'accent' },
  paid: { label: 'Applied', tone: 'positive' },
  void: DOCUMENT_STATUS.void,
};

export function statusPresentation(
  item: StatusItem,
  asOf: string,
): { readonly label: string; readonly tone: PillTone } {
  return 'dueDate' in item ? DOCUMENT_STATUS[listStatusOf(item, asOf)] : CREDIT_STATUS[item.status];
}
