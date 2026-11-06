import type { PillTone } from '../components/pill';

import type { CalendarDate } from './dates';

/**
 * Shared words for AR and AP documents (DS-X5, DS-X6, DS-D5).
 *
 * Before this the AR list said "Unpaid" where the AP list said "Approved" for the same
 * state (W-13). One table means a status cannot be named two ways.
 */
export type DocumentListStatus = 'draft' | 'unpaid' | 'partly_paid' | 'paid' | 'overdue' | 'void';

export const DOCUMENT_STATUS: Readonly<
  Record<DocumentListStatus, { readonly label: string; readonly tone: PillTone }>
> = {
  draft: { label: 'Draft', tone: 'muted' },
  unpaid: { label: 'Unpaid', tone: 'accent' },
  partly_paid: { label: 'Partly paid', tone: 'accent' },
  paid: { label: 'Paid', tone: 'positive' },
  overdue: { label: 'Overdue', tone: 'negative' },
  void: { label: 'Void', tone: 'muted' },
};

/**
 * Derives the list status from the wire. `status` is the server's computed lifecycle
 * (`draft | approved | part_paid | paid | void`, D-38); "overdue" is not a wire state because
 * it depends on today, so it is derived here from `dueDate` and `outstanding` (a cents-only
 * string, D-13 — compared as text, never parsed to a float).
 */
export function documentListStatus(
  doc: {
    readonly status: string;
    readonly outstanding: string | null;
    readonly dueDate: CalendarDate | null;
  },
  today: CalendarDate,
): DocumentListStatus {
  switch (doc.status) {
    case 'draft':
      return 'draft';
    case 'void':
      return 'void';
    case 'paid':
      return 'paid';
    case 'approved':
    case 'part_paid': {
      if (doc.outstanding === '0') return 'paid';
      // ISO dates compare correctly as strings.
      const overdue = doc.dueDate !== null && doc.dueDate < today;
      if (overdue) return 'overdue';
      return doc.status === 'part_paid' ? 'partly_paid' : 'unpaid';
    }
    default:
      return 'draft';
  }
}

/** `'an invoice'`, `'a bill'`. Vowel letter, not vowel sound — the nouns here (hour-style words excepted) don't need more. */
export function withArticle(noun: string): string {
  return /^[aeiou]/i.test(noun) ? `an ${noun}` : `a ${noun}`;
}

/**
 * Looks a wire enum up in its label map. An unmapped value renders `'Unknown'` rather than
 * the raw code, because a snake_case token in a pill reads as a bug (DS-D5). The web has no
 * logger, so the miss is silent; the exhaustive `Record` types at call sites are the guard.
 */
export function enumLabel(map: Readonly<Record<string, string>>, value: string): string {
  return map[value] ?? 'Unknown';
}

const ROLE_LABELS: Readonly<Record<string, string>> = {
  owner: 'Owner',
  bookkeeper: 'Bookkeeper',
  ap_only: 'AP only',
  ar_only: 'AR only',
  read_only: 'Read-only / Accountant',
  approver: 'Approver',
  accountant: 'Accountant',
};

/** Display name of a seeded role code (migration 0001); custom roles carry their own name, so an unknown code is `'Unknown'`. */
export function roleLabel(code: string): string {
  return enumLabel(ROLE_LABELS, code);
}
