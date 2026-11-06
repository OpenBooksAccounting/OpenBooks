import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

import { api, idempotencyHeader, presentApiError, unwrap } from '../../api';
import { permissionSet, useIdentity } from '../../auth/identity';
import {
  ActionMenu,
  Button,
  Dialog,
  DialogContent,
  DocumentHeader,
  ErrorBanner,
  Field,
  FieldLabel,
  Pill,
  ResponsiveTable,
  TextInput,
  formatMoney,
  useToast,
} from '../../components';
import { formatDate, formatTimestamp, todayLocal } from '../../lib/dates';
import { documentRoute } from '../../lib/routes';
import { totalsOf } from './balance';
import { idempotencyKeyFor, releaseIdempotencyKey } from './idempotency-keys';
import { journalEntryKeys } from './queries';
import type { PostedJournal, ReferenceData } from './queries';

/**
 * A posted entry: what the ledger stored, and the one thing that may still be done
 * about it.
 *
 * ## There is no edit affordance, and there could not be
 *
 * Journals are append-only at the database level. The application connects as
 * `openbooks_app`, which holds no `UPDATE` and no `DELETE` on `journals` or
 * `journal_lines` — that is acceptance A6, enforced by a grant that was never issued
 * rather than by care in this file. A pencil icon here would be a promise the schema
 * refuses to keep, and the user would find that out after retyping the entry.
 *
 * So the correction is a reversal (D-02, D-16): a *new* journal with every side
 * inverted and `reversesJournalId` set, after which both entries exist. That is why the
 * control below says Reverse and not Delete, and why it asks for a date — a reversal
 * has its own, and it must itself fall in an open period.
 *
 * ## The Reverse control is gated on `journals.reverse`, advisory only (D-25)
 *
 * A caller without the permission never sees the button — `posting.service.ts` requires
 * it regardless, so hiding it here is purely so a click does not always end in a
 * refusal. This component is mounted from both the journal-entry screen (OB-051) and the
 * journals list's detail route (OB-236), so the gate lives here once rather than being
 * duplicated at each call site.
 */
export interface PostedEntryProps {
  readonly journal: PostedJournal;
  readonly reference: ReferenceData;
  /** A reversal is itself a posted journal, so reversing simply replaces what is shown. */
  readonly onReversed: (reversal: PostedJournal) => void;
  /** Where Back goes, and what it is called — the caller knows where the user came from (B-12). */
  readonly backLabel: string;
  readonly onBack: () => void;
}

const REVERSE_JOURNAL = 'reverseJournal';

function AccountCell({
  reference,
  accountId,
}: {
  readonly reference: ReferenceData;
  readonly accountId: string;
}): ReactElement {
  const account = reference.accountsById.get(accountId);
  return (
    <span className="flex flex-col">
      <span className="text-text">{account?.name ?? 'Unknown account'}</span>
      {account !== undefined && <span className="text-sm text-text-muted">{account.code}</span>}
    </span>
  );
}

/**
 * What the entry's reversal status means, with a link to the other half of the pair
 * (B-12: the chain used to be a dead end). Three states, and they are exclusive — the
 * double-reversal guard means an entry cannot both reverse another and have been
 * reversed. "Reversed" is the one that changes what the user may do: a superseded entry
 * cannot be reversed again, so the control is withheld. The status pill lives in the
 * header (DS-P3), so this carries the explanation only.
 */
function StatusNote({ journal }: { readonly journal: PostedJournal }): ReactElement {
  if (journal.reversedByJournalId) {
    return (
      <p className="max-w-prose text-base text-text-muted">
        A later entry has reversed this one, and it can’t be reversed again. Both stay in the books.{' '}
        <Link
          className="text-accent-text hover:underline"
          to={documentRoute('journal', journal.reversedByJournalId)}
        >
          View reversal
        </Link>
      </p>
    );
  }
  if (journal.reversesJournalId) {
    return (
      <p className="max-w-prose text-base text-text-muted">
        This entry reverses an earlier one. Both stay in the books.{' '}
        <Link
          className="text-accent-text hover:underline"
          to={documentRoute('journal', journal.reversesJournalId)}
        >
          View original
        </Link>
      </p>
    );
  }
  return (
    <p className="max-w-prose text-base text-text-muted">
      Posted entries can’t be edited or deleted. To correct one, reverse it.
    </p>
  );
}

function StatusPill({ journal }: { readonly journal: PostedJournal }): ReactElement {
  if (journal.reversedByJournalId) return <Pill tone="negative">Reversed</Pill>;
  if (journal.reversesJournalId) return <Pill tone="accent">Reversal</Pill>;
  return <Pill tone="positive">Posted</Pill>;
}

export function PostedEntry({
  journal,
  reference,
  onReversed,
  backLabel,
  onBack,
}: PostedEntryProps): ReactElement {
  const queryClient = useQueryClient();
  const toast = useToast();
  const identity = useIdentity();
  const canReverse = permissionSet(identity.data ?? null).has('journals.reverse');

  const [confirmingReversal, setConfirmingReversal] = useState(false);
  const [reversalDate, setReversalDate] = useState(() => todayLocal());
  const [reversalMemo, setReversalMemo] = useState('');
  const [failure, setFailure] = useState<unknown>(null);

  const totals = useMemo(() => totalsOf(journal.lines), [journal.lines]);

  const presented = failure === null ? null : presentApiError(failure);
  const fieldErrors = presented?.fieldErrors ?? {};

  const reverse = useMutation({
    mutationFn: async (variables: {
      readonly idempotencyKey: string;
      readonly date: string;
      readonly memo: string;
    }) =>
      unwrap(
        await api.POST('/v1/journals/{journalId}/reverse', {
          body: {
            date: variables.date,
            ...(variables.memo.trim() === '' ? {} : { memo: variables.memo.trim() }),
          },
          params: {
            path: { journalId: journal.journalId },
            header: idempotencyHeader(variables.idempotencyKey),
          },
        }),
      ),
  });

  async function handleReverse(): Promise<void> {
    setFailure(null);
    try {
      const reversal = await reverse.mutateAsync({
        // One key per journal, for the reason the Post button has one per draft: a
        // reversal is a posting, and a second click that minted a second key would
        // reverse the entry twice.
        idempotencyKey: idempotencyKeyFor(REVERSE_JOURNAL, journal.journalId),
        date: reversalDate,
        memo: reversalMemo,
      });
      releaseIdempotencyKey(REVERSE_JOURNAL, journal.journalId);
      void queryClient.invalidateQueries({ queryKey: journalEntryKeys.drafts });
      setConfirmingReversal(false);
      setReversalMemo('');
      toast.success('Entry reversed');
      onReversed(reversal);
    } catch (error) {
      setFailure(error);
    }
  }

  return (
    <section className="flex flex-col gap-4" aria-label="Posted journal entry">
      <DocumentHeader
        breadcrumb={
          <button type="button" className="text-sm hover:underline" onClick={onBack}>
            ← {backLabel}
          </button>
        }
        title={journal.memo ?? `Journal entry on ${formatDate(journal.date)}`}
        status={<StatusPill journal={journal} />}
        meta={`Dated ${formatDate(journal.date)} · Posted ${formatTimestamp(journal.postedAt)}`}
        balance={{ label: 'Total', amount: formatMoney(String(totals.debits)) }}
        actions={
          canReverse && journal.reversedByJournalId === null ? (
            // Withheld once the entry has been reversed: the server's double-reversal guard
            // would refuse a second reversal, so the affordance would only ever fail (D-02).
            <ActionMenu
              items={[
                {
                  label: 'Reverse entry…',
                  tone: 'danger',
                  onSelect: () => setConfirmingReversal(true),
                },
              ]}
            />
          ) : undefined
        }
      />

      <StatusNote journal={journal} />

      {/*
        Only when the dialog is closed. A reversal can only fail from inside that
        dialog, and the dialog renders over this section — so a banner here during a
        failed reversal is drawn underneath the overlay, where the user cannot read
        it. OB-055 hit exactly that: a 500 presented as a dialog that stayed open with
        the fields intact and no visible reason. The banner moves inside
        `DialogContent` below; this one is left for a failure that arrives with no
        dialog open, which is the reversal-succeeded-then-refetch-failed case.
      */}
      {presented !== null && !confirmingReversal && <ErrorBanner error={failure} />}

      <ResponsiveTable>
        <table className="w-full border-collapse text-base">
          <caption className="sr-only">Posted journal lines</caption>
          <thead>
            <tr className="text-left text-xs text-text-subtle">
              <th scope="col" className="border-b border-border p-2 font-medium">
                Account
              </th>
              <th scope="col" className="border-b border-border p-2 font-medium">
                Contact
              </th>
              <th scope="col" className="border-b border-border p-2 font-medium">
                Description
              </th>
              <th scope="col" className="border-b border-border p-2 font-medium">
                Tags
              </th>
              <th scope="col" className="border-b border-border p-2 text-right font-medium">
                Debit
              </th>
              <th scope="col" className="border-b border-border p-2 text-right font-medium">
                Credit
              </th>
            </tr>
          </thead>
          <tbody>
            {journal.lines.map((line) => (
              <tr key={line.lineId} className="align-top">
                <td className="border-b border-border p-2">
                  <AccountCell reference={reference} accountId={line.accountId} />
                </td>
                <td className="border-b border-border p-2 text-text-muted">
                  {line.contactId === null
                    ? '—'
                    : (reference.contactsById.get(line.contactId)?.displayName ?? '—')}
                </td>
                <td className="border-b border-border p-2 text-text-muted">{line.memo ?? '—'}</td>
                <td className="border-b border-border p-2 text-text-muted">
                  {line.dimensionValueIds.length === 0
                    ? '—'
                    : line.dimensionValueIds
                        .map((id) => reference.valuesById.get(id)?.name ?? 'Unknown')
                        .join(', ')}
                </td>
                <td className="border-b border-border p-2 text-right font-mono tabular-nums">
                  {line.side === 'debit' ? formatMoney(line.amount) : ''}
                </td>
                <td className="border-b border-border p-2 text-right font-mono tabular-nums">
                  {line.side === 'credit' ? formatMoney(line.amount) : ''}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="text-sm">
              <th scope="row" colSpan={4} className="p-2 text-right font-medium text-text-subtle">
                Totals
              </th>
              <td className="p-2 text-right font-mono tabular-nums text-text">
                {formatMoney(String(totals.debits))}
              </td>
              <td className="p-2 text-right font-mono tabular-nums text-text">
                {formatMoney(String(totals.credits))}
              </td>
            </tr>
          </tfoot>
        </table>
      </ResponsiveTable>

      <Dialog open={confirmingReversal} onOpenChange={setConfirmingReversal}>
        <DialogContent
          title="Reverse this entry"
          description={`Posts a new entry for ${formatMoney(String(totals.debits))} with every line flipped. The original stays.`}
          footer={
            <>
              <Button disabled={reverse.isPending} onClick={() => setConfirmingReversal(false)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                loading={reverse.isPending}
                onClick={() => {
                  void handleReverse();
                }}
              >
                Post reversal
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-4">
            {presented !== null && <ErrorBanner error={failure} />}
            <Field required error={fieldErrors['date']}>
              <FieldLabel>Reversal date</FieldLabel>
              <TextInput
                type="date"
                value={reversalDate}
                onChange={(event) => setReversalDate(event.target.value)}
              />
            </Field>
            <Field error={fieldErrors['memo']}>
              <FieldLabel>Description</FieldLabel>
              <TextInput
                value={reversalMemo}
                placeholder="Why this entry is being reversed"
                onChange={(event) => setReversalMemo(event.target.value)}
              />
            </Field>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
