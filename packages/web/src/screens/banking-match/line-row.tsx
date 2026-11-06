import type { ReactElement } from 'react';

import { Button, Pill, formatMoney } from '../../components';
import { cx } from '../../lib/cx';
import { formatDate } from '../../lib/dates';
import { useIsCompact } from '../../lib/use-viewport';
import type { BankMatchProposal, BankStatementLine } from './queries';
import { ReasonChips, proposalTarget, proposalVerb } from './reasons';

/**
 * One uncleared statement line, with its ranked proposals (OB-086).
 *
 * The row shows the bank's own facts — the date it posted, the narrative verbatim, the payee
 * where the format separated it, and the signed amount — and beneath them the candidates the
 * server ranked, best first. Each candidate carries its own Accept, so choosing a lower-ranked
 * one is a click and needs no dialog; the top one is also what Enter accepts when the row is
 * focused.
 *
 * ## The sign is the bank's, shown as the bank meant it
 *
 * `amount` is signed - positive into the account, negative out of it - because E4 is an
 * equation over amounts and a term whose sign must be looked up is where a sign error goes.
 * The sign stays in the number (a leading minus) rather than becoming a "debit/credit" label
 * the bank never used, and the figure is neutral text, not red/green by sign (DS-C3): money
 * leaving a current account is not an error.
 *
 * ## Dense on purpose (W-12)
 *
 * Date, description and amount share one line; each proposal is one line (what it does, its
 * reason chips, its button); the secondary actions sit in one row. A person clearing a few
 * hundred lines sees several on a screen instead of one and a half. On compact the buttons
 * grow to the 44px touch target (DS-K) rather than the row growing around them.
 */

function signedAmount(signedMinor: string): string {
  return formatMoney(signedMinor);
}

export interface LineRowProps {
  readonly line: BankStatementLine;
  readonly proposals: readonly BankMatchProposal[] | undefined;
  readonly proposalsLoading: boolean;
  readonly focused: boolean;
  /** The intent (proposal id, 'correct' or 'split') whose clear is in flight, if any. */
  readonly pendingIntent: string | null;
  /** Set for a moment after a clear lands: what was done, shown instead of the controls so the
   *  row leaves with a hand-off rather than vanishing. */
  readonly handoff: string | null;
  readonly accountName: (accountId: string) => string;
  readonly rowRef?: (node: HTMLLIElement | null) => void;
  readonly onFocus: () => void;
  readonly onAccept: (proposal: BankMatchProposal) => void;
  readonly onCorrect: () => void;
  readonly onSplit: () => void;
  readonly onSkip: () => void;
}

export function LineRow({
  line,
  proposals,
  proposalsLoading,
  focused,
  pendingIntent,
  handoff,
  accountName,
  rowRef,
  onFocus,
  onAccept,
  onCorrect,
  onSplit,
  onSkip,
}: LineRowProps): ReactElement {
  const compact = useIsCompact();
  const pending = pendingIntent !== null;
  const touch = compact ? 'min-h-11' : '';
  const hasProposals = proposals !== undefined && proposals.length > 0;
  const loadingProposals = proposalsLoading && proposals === undefined;

  return (
    <li
      ref={rowRef}
      // A group rather than a listbox option: the row owns several controls (a Match per
      // proposal, Categorize, Skip), and the roving focus is the screen's, tracked in state and
      // reflected here - not the browser's tab order, which would make Enter ambiguous.
      role="group"
      aria-label={`Statement line ${formatDate(line.postedDate)}, ${line.description}`}
      aria-current={focused ? 'true' : undefined}
      onMouseDown={onFocus}
      className={cx(
        'flex flex-col gap-1.5 rounded-lg border p-2 transition-opacity duration-500',
        focused ? 'border-accent bg-surface-hover' : 'border-border bg-surface',
        handoff !== null && 'opacity-60',
      )}
    >
      <div className="flex items-baseline justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <span className="shrink-0 text-sm text-text-muted">{formatDate(line.postedDate)}</span>
          <span className="truncate text-base text-text">{line.description}</span>
          {line.counterparty !== null && (
            <span className="truncate text-sm text-text-muted">{line.counterparty}</span>
          )}
        </div>
        <span className="shrink-0 font-mono text-base tabular-nums text-text">
          {signedAmount(line.amount)}
        </span>
      </div>

      {handoff !== null ? (
        // Not a live region: the toast announces the same words, and two announcements of
        // one event is noise.
        <p className="text-sm font-medium text-success-text">{`✓ ${handoff}`}</p>
      ) : (
        <>
          {loadingProposals ? (
            <p className="text-sm text-text-muted">Looking for matches…</p>
          ) : hasProposals ? (
            <ul className="flex flex-col gap-1">
              {proposals.map((proposal, index) => (
                <li
                  key={proposal.id}
                  className={cx(
                    'flex items-center justify-between gap-3 rounded-md px-2 py-1',
                    index === 0 && 'bg-surface-sunken',
                  )}
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-sm text-text">
                      <span className="text-text-muted">{proposalVerb(proposal.kind)}</span>{' '}
                      {proposalTarget(proposal, accountName)}
                    </span>
                    {index === 0 && proposals.length > 1 && <Pill tone="accent">Recommended</Pill>}
                    <ReasonChips reasons={proposal.reasons} />
                  </div>
                  <Button
                    size="sm"
                    variant={index === 0 ? 'primary' : 'secondary'}
                    className={touch}
                    disabled={pending && pendingIntent !== proposal.id}
                    loading={pendingIntent === proposal.id}
                    onClick={() => {
                      onAccept(proposal);
                    }}
                    aria-label={`Match: ${proposalVerb(proposal.kind)} ${proposalTarget(proposal, accountName)}`}
                  >
                    Match
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-text-muted">
              No suggested match. Categorize it or skip for now.
            </p>
          )}

          <div className="flex flex-wrap justify-end gap-2">
            <Button
              size="sm"
              variant={hasProposals || loadingProposals ? 'secondary' : 'primary'}
              className={touch}
              disabled={pending}
              onClick={onCorrect}
            >
              Categorize…
            </Button>
            <Button
              size="sm"
              variant="secondary"
              className={touch}
              disabled={pending}
              onClick={onSplit}
            >
              Split…
            </Button>
            <Button size="sm" variant="ghost" className={touch} disabled={pending} onClick={onSkip}>
              Skip for now
            </Button>
          </div>
        </>
      )}
    </li>
  );
}
