import type { PillTone } from '../../components';
import { DOCUMENT_STATUS, documentListStatus } from '../../lib/vocab';
import type { DocumentListStatus } from '../../lib/vocab';
import { dueDateOf } from './queries';
import type { SalesDocument, SalesDocumentSummary } from './queries';

/**
 * The status/overdue helpers read only `status`, `settlement` and the due date, which the
 * list summary and the full document both carry — so the detail header and the list draw
 * their pills from one definition rather than two. `dueDateOf` already accepts either.
 */
type StatusItem = SalesDocument | SalesDocumentSummary;

/**
 * Presentation helpers for the invoices list — the AR mirror of
 * `purchases/ap-document.ts`'s `statusPresentation` / `matchesCardFilter` /
 * `compareBillsForList` (OB-069 UI redesign, invoices side).
 *
 * ## Overdue is a derived display state, not a stored one
 *
 * It is `dueDate < asOf` on two calendar-date strings, the same comparison a `<` on ISO
 * `YYYY-MM-DD` text answers correctly without parsing either side. That is different in
 * kind from `status` and the totals on every `SalesDocumentSummary`, which arrive computed
 * (D-34, D-38) and are never to be re-derived here — a date comparison is not a money
 * computation and does not risk disagreeing with the server the way a second
 * implementation of settlement would.
 *
 * ## Why the card filter and the sort are client-side
 *
 * `unpaid` spans two statuses (`approved`, `part_paid`) and `overdue` is a due-date
 * comparison against `asOf` — neither is a filter `/v1/invoices` offers — so both narrow
 * the page already loaded rather than refetching. `settlement.outstanding` and `status`
 * are still the server's; the helpers below only read them.
 */
export type InvoiceCardFilter = 'unpaid' | 'overdue' | 'paid';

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

export function statusPresentation(
  item: StatusItem,
  asOf: string,
): { label: string; tone: PillTone } {
  return DOCUMENT_STATUS[listStatusOf(item, asOf)];
}

/**
 * The subset of invoices each summary card stands for, so tapping the card narrows the
 * list to exactly what the card counts (OB-069 UI). `outstanding` and `status` are still
 * the server's; this only reads them.
 */
export function matchesCardFilter(
  item: StatusItem,
  filter: InvoiceCardFilter,
  asOf: string,
): boolean {
  switch (filter) {
    case 'unpaid':
      return item.settlement.outstanding !== '0';
    case 'overdue':
      return isOverdue(item, asOf);
    case 'paid':
      return item.status === 'paid';
  }
}

/**
 * The invoices list's default order: what is still owed first, then by due date so the
 * soonest (and the already-overdue) rise to the top. A settled document
 * (`outstanding === '0'`, covering paid and void) sorts after every owing one, whatever
 * its date. A document with no due date (every credit note, and an invoice not yet dated)
 * sorts last within its group. `outstanding` is the server's; this only reads it to order
 * the page, and reorders nothing on the server.
 */
export function compareInvoicesForList(a: SalesDocumentSummary, b: SalesDocumentSummary): number {
  const aSettled = a.settlement.outstanding === '0' ? 1 : 0;
  const bSettled = b.settlement.outstanding === '0' ? 1 : 0;
  if (aSettled !== bSettled) return aSettled - bSettled;

  const aDue = dueDateOf(a);
  const bDue = dueDateOf(b);
  if (aDue === bDue) return 0;
  if (aDue === null) return 1;
  if (bDue === null) return -1;
  return aDue < bDue ? -1 : 1;
}
