import type { ReactElement } from 'react';
import { useState } from 'react';

import {
  Button,
  ConfirmDialog,
  Dialog,
  DialogClose,
  DialogContent,
  ErrorBanner,
  ResponsiveTable,
  useToast,
} from '../../components';
import { formatDate } from '../../lib/dates';
import { formatMoney } from '../../money/format';
import type { Account, JournalDraftLine, JournalDraftSummary } from './queries';
import { useApproveProposal, useIntentKey, useProposalDetail, useRejectProposal } from './queries';

/**
 * Reviewing one proposal — the screen `agents.review` exists for (D-60).
 *
 * ## Approve and Reject both confirm (DS-F3, DS-A3)
 *
 * Approve posts to the ledger permanently, so it asks first, naming the total and the date.
 * Reject is a secondary button, not a red one beside the primary; the danger styling lives
 * only in its confirm. `rejectProposal`'s own description: "the same operation a person
 * discarding their own unfinished draft performs" (D-16) — nothing about a rejected
 * proposal is recorded anywhere, so the confirm says so.
 */
export interface ReviewProposalDialogProps {
  readonly proposal: JournalDraftSummary | null;
  readonly accountsById: ReadonlyMap<string, Account>;
  readonly onOpenChange: (open: boolean) => void;
}

export function ReviewProposalDialog({
  proposal,
  accountsById,
  onOpenChange,
}: ReviewProposalDialogProps): ReactElement {
  return (
    <Dialog open={proposal !== null} onOpenChange={onOpenChange}>
      {proposal !== null && (
        <ReviewProposalContent
          key={proposal.id}
          proposal={proposal}
          accountsById={accountsById}
          onDone={() => {
            onOpenChange(false);
          }}
        />
      )}
    </Dialog>
  );
}

function accountLabel(
  accountId: string | null,
  accountsById: ReadonlyMap<string, Account>,
): string {
  if (accountId === null) return '—';
  const account = accountsById.get(accountId);
  return account === undefined ? 'Unknown account' : `${account.code} · ${account.name}`;
}

function ReviewProposalContent({
  proposal,
  accountsById,
  onDone,
}: {
  readonly proposal: JournalDraftSummary;
  readonly accountsById: ReadonlyMap<string, Account>;
  readonly onDone: () => void;
}): ReactElement {
  const detail = useProposalDetail(proposal.id);
  const approve = useApproveProposal();
  const reject = useRejectProposal();
  const intentKey = useIntentKey();

  const toast = useToast();
  const [confirming, setConfirming] = useState<'approve' | 'reject' | null>(null);

  const total =
    detail.draft?.lines
      .filter((line) => line.side === 'debit')
      .reduce((sum, line) => sum + BigInt(line.amount), 0n) ?? 0n;
  const dated = proposal.entryDate === null ? '' : ` dated ${formatDate(proposal.entryDate)}`;

  return (
    <DialogContent
      title="Review proposal"
      description={proposal.memo ?? 'No memo.'}
      footer={
        <>
          <DialogClose asChild>
            <Button>Close</Button>
          </DialogClose>
          <Button
            disabled={detail.draft === null}
            onClick={() => {
              setConfirming('reject');
            }}
          >
            Reject
          </Button>
          <Button
            variant="primary"
            disabled={detail.draft === null}
            onClick={() => {
              setConfirming('approve');
            }}
          >
            Approve and post
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {detail.error != null && <ErrorBanner error={detail.error} />}

        {detail.isPending && <p className="text-text-subtle">Loading lines…</p>}

        {detail.draft !== null && (
          <ResponsiveTable>
            <table className="w-full border-collapse text-sm">
              <caption className="sr-only">Proposed lines</caption>
              <thead>
                <tr className="text-left text-xs text-text-subtle">
                  <th scope="col" className="p-1 font-medium">
                    Account
                  </th>
                  <th scope="col" className="p-1 text-right font-medium">
                    Debit
                  </th>
                  <th scope="col" className="p-1 text-right font-medium">
                    Credit
                  </th>
                  <th scope="col" className="p-1 font-medium">
                    Memo
                  </th>
                </tr>
              </thead>
              <tbody>
                {detail.draft.lines.map((line) => (
                  <LineRow key={line.lineId} line={line} accountsById={accountsById} />
                ))}
              </tbody>
            </table>
          </ResponsiveTable>
        )}
      </div>

      <ConfirmDialog
        open={confirming === 'approve'}
        onOpenChange={(open) => {
          if (!open) setConfirming(null);
        }}
        title="Approve and post"
        confirmLabel="Approve and post"
        consequence={`Post this entry for ${formatMoney(String(total))}${dated}? It goes into your books and can only be undone with a reversing entry.`}
        onConfirm={async () => {
          await approve.mutateAsync({
            draftId: proposal.id,
            idempotencyKey: intentKey(`approve:${proposal.id}`),
          });
          toast.success('Proposal approved and posted');
          onDone();
        }}
      />
      <ConfirmDialog
        open={confirming === 'reject'}
        onOpenChange={(open) => {
          if (!open) setConfirming(null);
        }}
        title="Reject proposal"
        tone="danger"
        confirmLabel="Reject"
        consequence="Reject this proposal? It is discarded and nothing is posted."
        onConfirm={async () => {
          await reject.mutateAsync({
            draftId: proposal.id,
            idempotencyKey: intentKey(`reject:${proposal.id}`),
          });
          toast.success('Proposal rejected');
          onDone();
        }}
      />
    </DialogContent>
  );
}

function LineRow({
  line,
  accountsById,
}: {
  readonly line: JournalDraftLine;
  readonly accountsById: ReadonlyMap<string, Account>;
}): ReactElement {
  return (
    <tr className="border-t border-border">
      <td className="p-1 text-text">{accountLabel(line.accountId, accountsById)}</td>
      <td className="p-1 text-right font-mono tabular-nums text-text">
        {line.side === 'debit' ? formatMoney(line.amount) : ''}
      </td>
      <td className="p-1 text-right font-mono tabular-nums text-text">
        {line.side === 'credit' ? formatMoney(line.amount) : ''}
      </td>
      <td className="p-1 text-text-muted">{line.memo ?? '—'}</td>
    </tr>
  );
}
