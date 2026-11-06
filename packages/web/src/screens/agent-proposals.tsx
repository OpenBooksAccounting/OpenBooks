import type { ReactElement } from 'react';
import { useMemo, useState } from 'react';

import { Button, ErrorBanner, PageHeader } from '../components';
import { ProposalList } from './agent-proposals/list';
import { useAccounts, useProposalList } from './agent-proposals/queries';
import type { JournalDraftSummary } from './agent-proposals/queries';
import { ReviewProposalDialog } from './agent-proposals/review-dialog';

/**
 * The agent review queue (OB-105; OB-060, OB-103 — ROADMAP D-19, D-60).
 *
 * What finally activates `agents.review`, seeded and latent since M1: an agent's write
 * never posts directly (D-43 generalized to every agent write), it lands here as a
 * `journal_drafts` row a human turns into a posting or discards, and this is the one
 * place that happens. See `agent-proposals/queries.ts` for how a proposal and an ordinary
 * journal draft are, underneath, the same row.
 */
export function AgentProposalsScreen(): ReactElement {
  const [reviewing, setReviewing] = useState<JournalDraftSummary | null>(null);

  const accounts = useAccounts();
  const list = useProposalList();

  const proposals = useMemo(
    () => list.data?.pages.flatMap((page) => page.items) ?? [],
    [list.data],
  );

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Agent proposals"
        subtitle="Proposals are changes an AI agent suggests. Nothing posts until you approve it."
      />

      {accounts.error != null && <ErrorBanner error={accounts.error} />}
      {list.error != null && (
        <ErrorBanner
          error={list.error}
          onRetry={() => {
            void list.refetch();
          }}
        />
      )}

      <ProposalList
        proposals={proposals}
        loading={list.isPending}
        onReview={(proposal) => {
          setReviewing(proposal);
        }}
      />

      {list.hasNextPage && (
        <div>
          <Button
            loading={list.isFetchingNextPage}
            onClick={() => {
              void list.fetchNextPage();
            }}
          >
            Load more
          </Button>
        </div>
      )}

      <ReviewProposalDialog
        proposal={reviewing}
        accountsById={accounts.accountsById}
        onOpenChange={(open) => {
          if (!open) setReviewing(null);
        }}
      />
    </div>
  );
}
