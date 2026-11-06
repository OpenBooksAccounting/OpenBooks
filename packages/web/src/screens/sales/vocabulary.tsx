import type { ReactElement } from 'react';

import { cx } from '../../lib/cx';
import type { DocumentStatus, SalesDocumentKind, TaxMode } from './queries';

/**
 * What the two document series are called, and what their five computed states mean
 * (ROADMAP D-34, D-38, D-39).
 *
 * The words are here rather than inline because a credit note is a document and not a
 * negative invoice: it has its own number, its own list and its own journal, and a screen
 * that called it "invoice (negative)" anywhere would be describing the thing D-39
 * rejected. `settlement.outstanding` is the case where one arithmetic genuinely has two
 * readings — "still owed" on an invoice, "still available to apply" on a credit note —
 * and naming both is the whole reason this table exists.
 */
export interface KindVocabulary {
  readonly singular: string;
  readonly plural: string;
  /** What `settlement.outstanding` means on this document. */
  readonly outstandingLabel: string;
  readonly numberLabel: string;
  readonly referenceHint: string;
  readonly emptyList: string;
}

const VOCABULARY: Readonly<Record<SalesDocumentKind, KindVocabulary>> = {
  invoice: {
    singular: 'Invoice',
    plural: 'Invoices',
    outstandingLabel: 'Balance due',
    numberLabel: 'Invoice number',
    referenceHint: 'Customer’s PO or claim number.',
    emptyList: 'Create your first invoice to bill a customer.',
  },
  credit_note: {
    singular: 'Credit note',
    plural: 'Credit notes',
    outstandingLabel: 'Credit available',
    numberLabel: 'Credit note number',
    referenceHint: 'Customer’s claim or return number.',
    emptyList: 'A credit note reduces what a customer owes. Apply it to an invoice once approved.',
  },
};

export function vocabularyFor(kind: SalesDocumentKind): KindVocabulary {
  return VOCABULARY[kind];
}

/**
 * What each computed status means, in the words the lifecycle is explained in.
 *
 * All five are derived from two columns and a sum (D-38) — `journal_id IS NULL` is a
 * draft, `void_journal_id IS NOT NULL` is void, and the rest is what has been applied
 * against the total. Nothing in this screen writes one, and the API publishes no field
 * that could.
 */
export const STATUS_LABELS: Readonly<Record<DocumentStatus, string>> = {
  draft: 'Draft',
  approved: 'Unpaid',
  part_paid: 'Partly paid',
  paid: 'Paid',
  void: 'Void',
};

const STATUS_CLASSES: Readonly<Record<DocumentStatus, string>> = {
  draft: 'border-border bg-surface-sunken text-text-muted',
  approved: 'border-accent-soft bg-accent-soft text-text',
  part_paid: 'border-warning-border bg-warning-soft text-warning-text',
  paid: 'border-success-border bg-success-soft text-success-text',
  void: 'border-danger-border bg-danger-soft text-danger-text',
};

export function StatusBadge({ status }: { readonly status: DocumentStatus }): ReactElement {
  return (
    <span
      className={cx(
        'inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium',
        STATUS_CLASSES[status],
      )}
    >
      {STATUS_LABELS[status]}
    </span>
  );
}

/**
 * The one sentence that says what can still be done, given where the document is.
 *
 * Approve is the irreversible step (D-38) and everything a user needs to know about this
 * screen follows from that: before it, edit and discard freely; after it, the ledger has
 * been told and the corrections are a credit note or a void. Saying so on the document —
 * rather than only in a disabled button's tooltip — is this screen's job, because the
 * server enforces it as a refusal and a refusal read after the fact is a worse teacher.
 */
export function lifecycleSummary(
  status: DocumentStatus,
  kind: SalesDocumentKind,
  outstandingLabel: string,
): string {
  switch (status) {
    case 'draft':
      return 'Draft. Nothing is posted or numbered until you approve it.';
    case 'approved':
      return kind === 'invoice'
        ? 'Posted. It can’t be edited. Fix it with a credit note, or void it.'
        : 'Posted. The credit is available to apply to an invoice.';
    case 'part_paid':
      return `Partly paid. ${outstandingLabel} is what is left.`;
    case 'paid':
      return kind === 'invoice' ? 'Paid in full.' : 'Fully applied. No credit is left.';
    case 'void':
      return 'Void. It stays in your records and its number isn’t reused.';
  }
}

/**
 * What `taxMode` means, said in full wherever it can be changed.
 *
 * The flag decides what `unitAmount` *is* (D-35), so switching it does not convert the
 * prices already entered — it reprices the document by reading the same numbers the other
 * way. That is surprising enough to state at the control rather than to leave the user to
 * discover in the totals.
 */
export const TAX_MODE_LABELS: Readonly<Record<TaxMode, string>> = {
  exclusive: 'Prices exclude tax',
  inclusive: 'Prices include tax',
};

export const TAX_MODE_EXPLANATIONS: Readonly<Record<TaxMode, string>> = {
  exclusive: 'Tax is added on top of each price.',
  inclusive: 'Each price already includes its tax.',
};
