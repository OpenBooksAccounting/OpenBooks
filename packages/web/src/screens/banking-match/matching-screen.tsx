import type { KeyboardEvent, ReactElement, ReactNode } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useInRouterContext } from 'react-router-dom';

import { newIdempotencyKey, presentApiError } from '../../api';
import {
  Button,
  Combobox,
  Dialog,
  DialogContent,
  EmptyState,
  ErrorBanner,
  Field,
  FieldLabel,
  formatMoney,
  useToast,
} from '../../components';
import { cx } from '../../lib/cx';
import { formatDate } from '../../lib/dates';
import { useIsCompact } from '../../lib/use-viewport';
import { ACCOUNT_PARAM, useSelectedBankAccount } from '../banking/bank-account-selection';
import { SectionHeader } from '../banking/section-header';
import { CorrectDialog } from './correct-dialog';
import { LineRow } from './line-row';
import { MultiEntryDialog } from './multi-entry-dialog';
import { NewTransactionDialog } from './new-transaction-dialog';
import {
  postEntryToAccount,
  proposalToClearRequest,
  useAccountOptions,
  useClearLine,
  useLineProposals,
  useStatementLines,
  useUndoClearing,
} from './queries';
import type { BankMatchProposal, BankStatementLine, ClearRequest } from './queries';
import { proposalDone } from './reasons';
import { MatchRefusal, refusalGuidance } from './refusal';
import { UndoDialog } from './undo-dialog';

/**
 * The matching screen (OB-086; ROADMAP M4, E3, E10, D-43, D-48).
 *
 * A business works down the selected bank account's uncleared statement lines (the account is
 * the banking section's shared selection, B-5). Each line shows the bank's own facts and the
 * ranked proposals the server returned, best first, each with the reasons behind it. For each
 * line the user can **match** the top proposal (or a chosen one), **categorize** it to an
 * account nothing proposed, **split** it (settle several documents, split across accounts, or
 * add an early-pay discount - OB-140, `multi-entry-dialog.tsx`), **skip** it for now, or -
 * once cleared - **undo**.
 *
 * ## Matching proposes; a human posts (E3)
 *
 * Nothing here writes to the ledger on its own. A proposal is computed, not stored (D-43),
 * and carries `rank` — the ordering — with deliberately no confidence score (D-48), because
 * a score is the field an auto-accept threshold is eventually built on. So the screen never
 * renders a percentage or a bar; it renders the order and the reasons, and every clear is a
 * keystroke a person made.
 *
 * ## Keyboard-driven, or worse than a spreadsheet
 *
 * The list holds the focus. Up/Down (or k/j) move between lines, Enter matches the focused
 * line's top proposal, `c` opens the categorize picker, `d` skips. The focused line is kept in
 * view. This is the point of the ticket: a person clearing a few hundred lines does it from
 * the keyboard or not at all.
 *
 * ## One batch per visible page (E10)
 *
 * Proposals are fetched for the lines the screen is *showing*, in a single request over
 * their `lineIds` — never one request per line. The window below (`PAGE`) bounds that batch
 * regardless of statement size, which is what keeps a 5,000-line statement from misbehaving.
 */

const PAGE = 25;

/** How long a matched row stays on screen, saying what was done, before it leaves. */
const HANDOFF_MS = 900;

interface ActionError {
  readonly lineId: string;
  readonly error: unknown;
}

interface Departing {
  readonly line: BankStatementLine;
  readonly label: string;
  readonly index: number;
}

/**
 * Skipped lines (B-4). They used to live in component state only, so a reload silently
 * brought every one back with no hint that it would. They are now remembered per bank account
 * in this browser's `localStorage` (a UI preference, not ledger data - nothing server-side
 * knows a line was skipped), and the screen says so. Storage can be absent or blocked
 * (private mode), so every access is guarded and the skip then lasts for the visit.
 */
const SKIP_KEY = (bankAccountId: string): string =>
  `openbooks.banking.match.skipped.${bankAccountId}`;
const SKIP_CAP = 1000;
const HINT_KEY = 'openbooks.banking.match.hintDismissed';

function readSkipped(bankAccountId: string): ReadonlySet<string> {
  try {
    const raw = window.localStorage.getItem(SKIP_KEY(bankAccountId));
    const parsed: unknown = raw === null ? [] : JSON.parse(raw);
    return new Set(
      Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [],
    );
  } catch {
    return new Set();
  }
}

function writeSkipped(bankAccountId: string, ids: ReadonlySet<string>): void {
  try {
    const kept = [...ids].slice(-SKIP_CAP);
    if (kept.length === 0) window.localStorage.removeItem(SKIP_KEY(bankAccountId));
    else window.localStorage.setItem(SKIP_KEY(bankAccountId), JSON.stringify(kept));
  } catch {
    // Blocked storage: the skip just is not remembered past this visit.
  }
}

function hintDismissed(): boolean {
  try {
    return window.localStorage.getItem(HINT_KEY) === '1';
  } catch {
    return false;
  }
}

function dismissHint(): void {
  try {
    window.localStorage.setItem(HINT_KEY, '1');
  } catch {
    // Not remembered; the hint returns next visit, which is harmless.
  }
}

const LINK_CLASSES =
  'inline-flex h-9 items-center rounded-md border px-3 text-base font-medium min-h-11 md:min-h-9';

/** A link inside the banking section; a plain anchor when the screen is rendered on its own. */
function SectionLink({
  to,
  primary,
  children,
}: {
  readonly to: string;
  readonly primary?: boolean;
  readonly children: ReactNode;
}): ReactElement {
  const inRouter = useInRouterContext();
  const classes = cx(
    LINK_CLASSES,
    primary === true
      ? 'border-transparent bg-accent text-accent-on hover:bg-accent-hover'
      : 'border-control bg-surface text-text hover:bg-surface-hover',
  );
  return inRouter ? (
    <Link to={to} className={classes}>
      {children}
    </Link>
  ) : (
    <a href={to} className={classes}>
      {children}
    </a>
  );
}

function sectionPath(tab: string, bankAccountId: string): string {
  return `/banking/${tab}?${new URLSearchParams({ [ACCOUNT_PARAM]: bankAccountId }).toString()}`;
}

export function MatchingScreen(): ReactElement {
  const { accounts, selectedId, setSelectedId, isLoading } = useSelectedBankAccount();
  const [view, setView] = useState<'to-match' | 'matched'>('to-match');
  const [newTransactionOpen, setNewTransactionOpen] = useState(false);
  const compact = useIsCompact();

  const accountOptions = useMemo(
    () =>
      accounts.map((account) => ({
        value: account.id,
        label: account.name,
        // Omitted rather than `undefined`: `exactOptionalPropertyTypes` makes an absent
        // optional prop and an explicitly-undefined one different types.
        ...(account.institutionName === null ? {} : { detail: account.institutionName }),
      })),
    [accounts],
  );

  return (
    <div className="flex flex-col gap-4">
      <SectionHeader
        title="Match transactions"
        description="Match each bank line to something in your books."
        actions={
          // A line the bank shows before its file arrives - a same-day deposit, a fee - can
          // be entered by hand here; it joins "To match" and dedupes against a later import.
          <Button
            disabled={selectedId === null}
            className={compact ? 'min-h-11' : ''}
            onClick={() => setNewTransactionOpen(true)}
          >
            New transaction
          </Button>
        }
      />

      <Field className="max-w-form">
        <FieldLabel>Bank account</FieldLabel>
        <Combobox
          value={selectedId}
          onValueChange={setSelectedId}
          options={accountOptions}
          placeholder="Choose a bank account…"
          emptyMessage="No bank accounts. Add one before matching."
        />
      </Field>

      {selectedId === null ? (
        isLoading ? (
          <p className="text-text-muted">Loading bank accounts…</p>
        ) : accounts.length === 0 ? (
          <EmptyState
            title="Add a bank account first"
            body="Matching works on a bank account's statement lines."
            action={
              <SectionLink to="/banking/accounts" primary>
                Add a bank account
              </SectionLink>
            }
          />
        ) : (
          <p className="text-text-muted">Choose a bank account to start matching its statement.</p>
        )
      ) : (
        <>
          <div className="flex gap-2" role="tablist" aria-label="Which lines to show">
            <ViewTab active={view === 'to-match'} onClick={() => setView('to-match')}>
              To match
            </ViewTab>
            <ViewTab active={view === 'matched'} onClick={() => setView('matched')}>
              Matched
            </ViewTab>
          </div>

          {view === 'to-match' ? (
            <ToMatchView key={`to-match-${selectedId}`} bankAccountId={selectedId} />
          ) : (
            <MatchedView
              key={`matched-${selectedId}`}
              bankAccountId={selectedId}
              onShowToMatch={() => setView('to-match')}
            />
          )}

          <NewTransactionDialog
            bankAccountId={selectedId}
            open={newTransactionOpen}
            onOpenChange={setNewTransactionOpen}
          />
        </>
      )}
    </div>
  );
}

function ViewTab({
  active,
  onClick,
  children,
}: {
  readonly active: boolean;
  readonly onClick: () => void;
  readonly children: string;
}): ReactElement {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cx(
        'min-h-11 rounded-md border px-3 py-1 text-sm md:min-h-9',
        active
          ? 'border-accent bg-accent-soft text-text'
          : 'border-control bg-surface text-text-muted hover:bg-surface-hover',
      )}
    >
      {children}
    </button>
  );
}

function KeyboardHint(): ReactElement | null {
  const [dismissed, setDismissed] = useState(hintDismissed);
  if (dismissed) return null;
  return (
    <span className="flex items-center gap-2 text-sm text-text-muted">
      <span>↑↓ move · Enter match top · c categorize · d skip</span>
      <Button
        size="sm"
        variant="ghost"
        aria-label="Dismiss keyboard hint"
        onClick={() => {
          dismissHint();
          setDismissed(true);
        }}
      >
        Got it
      </Button>
    </span>
  );
}

function ToMatchView({ bankAccountId }: { readonly bankAccountId: string }): ReactElement {
  const accounts = useAccountOptions();
  const accountName = useMemo(() => {
    const byId = new Map(accounts.map((account) => [account.id, account.name] as const));
    return (accountId: string): string => byId.get(accountId) ?? 'account';
  }, [accounts]);

  const toast = useToast();
  const compact = useIsCompact();
  const linesQuery = useStatementLines(bankAccountId, false);
  const clear = useClearLine();
  const undo = useUndoClearing();

  const [skipped, setSkipped] = useState<ReadonlySet<string>>(() => readSkipped(bankAccountId));
  const [departing, setDeparting] = useState<ReadonlyMap<string, Departing>>(() => new Map());
  const [windowStart, setWindowStart] = useState(0);
  const [focusedIndex, setFocusedIndex] = useState(0);
  const [correctFor, setCorrectFor] = useState<BankStatementLine | null>(null);
  const [correctError, setCorrectError] = useState<unknown>(null);
  const [splitFor, setSplitFor] = useState<BankStatementLine | null>(null);
  const [splitError, setSplitError] = useState<unknown>(null);
  const [actionError, setActionError] = useState<ActionError | null>(null);

  const allLines = useMemo(
    () => linesQuery.data?.pages.flatMap((page) => page.items) ?? [],
    [linesQuery.data],
  );
  const hiddenCount = useMemo(
    () => allLines.filter((line) => skipped.has(line.id)).length,
    [allLines, skipped],
  );
  // A matched line has left the server's list by the time its clear resolves (the mutation
  // waits for the refetch), so a line that is leaving is spliced back at its old position for
  // the length of the hand-off.
  const lines = useMemo(() => {
    const base = allLines.filter((line) => !skipped.has(line.id));
    const present = new Set(base.map((line) => line.id));
    const shown = [...base];
    [...departing.values()]
      .filter((entry) => !present.has(entry.line.id))
      .sort((a, b) => a.index - b.index)
      .forEach((entry) => shown.splice(Math.min(entry.index, shown.length), 0, entry.line));
    return shown;
  }, [allLines, skipped, departing]);
  const visible = useMemo(() => lines.slice(windowStart, windowStart + PAGE), [lines, windowStart]);

  // A new array each render, but the query key hashes structurally, so identical ids are one
  // cache entry and no refetch loop - the batch fires once per distinct window (E10).
  const visibleIds = useMemo(() => visible.map((line) => line.id), [visible]);
  const proposalsQuery = useLineProposals(visibleIds);
  const proposalsByLine = proposalsQuery.data;

  const clampedFocus = visible.length === 0 ? 0 : Math.min(focusedIndex, visible.length - 1);

  const listRef = useRef<HTMLUListElement>(null);
  const rowRefs = useRef(new Map<string, HTMLLIElement>());
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());

  useEffect(() => {
    const pending = timers.current;
    return () => {
      pending.forEach(clearTimeout);
    };
  }, []);

  // Keep the focused row in view without stealing focus from the list - the roving focus is
  // in state, so the browser's scroll anchoring never sees it move.
  useEffect(() => {
    const focusedLine = visible[clampedFocus];
    if (focusedLine === undefined) return;
    rowRefs.current.get(focusedLine.id)?.scrollIntoView({ block: 'nearest' });
  }, [clampedFocus, visible]);

  const skip = useCallback(
    (lineId: string): void => {
      setSkipped((prev) => {
        const next = new Set(prev);
        next.add(lineId);
        writeSkipped(bankAccountId, next);
        return next;
      });
    },
    [bankAccountId],
  );

  const bringBackSkipped = useCallback((): void => {
    writeSkipped(bankAccountId, new Set());
    setSkipped(new Set());
  }, [bankAccountId]);

  // A line's clear is in flight from the keypress until the request settles. The ref is the
  // guard (it updates synchronously, so two presses inside one render both see it); the state
  // only mirrors it for rendering. The value is the intent (a proposal id, or 'correct'/'split')
  // so the pressed button can show its spinner while its siblings merely disable.
  const inFlight = useRef(new Map<string, string>());
  // One idempotency key per (line, intent) while it is pending, so a retry of the same intent
  // carries the key the server may already have seen instead of minting a second posting.
  const intentKeys = useRef(new Map<string, string>());
  const [pendingIntents, setPendingIntents] = useState<ReadonlyMap<string, string>>(
    () => new Map(),
  );

  const runClear = useCallback(
    async (
      lineId: string,
      intent: string,
      body: ClearRequest,
      handlers: { readonly onSuccess?: () => void; readonly onError: (error: unknown) => void },
    ): Promise<void> => {
      if (inFlight.current.has(lineId)) return;
      inFlight.current.set(lineId, intent);
      setPendingIntents(new Map(inFlight.current));
      const keyId = `${lineId}:${intent}`;
      const idempotencyKey = intentKeys.current.get(keyId) ?? newIdempotencyKey();
      intentKeys.current.set(keyId, idempotencyKey);
      try {
        await clear.mutateAsync({ lineId, body, idempotencyKey });
        handlers.onSuccess?.();
      } catch (error) {
        handlers.onError(error);
      } finally {
        inFlight.current.delete(lineId);
        intentKeys.current.delete(keyId);
        setPendingIntents(new Map(inFlight.current));
      }
    },
    [clear],
  );

  // Undo from the toast reverses on the line's own posted date - the same default the Undo
  // dialog offers. If that date's period has since closed the server refuses, and the toast
  // says so and points at the Matched tab, where the date can be chosen.
  const undoFromToast = useCallback(
    async (line: BankStatementLine): Promise<void> => {
      try {
        await undo.mutateAsync({
          lineId: line.id,
          date: line.postedDate,
          memo: null,
          idempotencyKey: newIdempotencyKey(),
        });
        toast.success('Match undone');
      } catch (error) {
        toast.error(
          `${refusalGuidance(error) ?? presentApiError(error).message} You can also undo it from the Matched tab.`,
        );
      }
    },
    [undo, toast],
  );

  const handOff = useCallback(
    (line: BankStatementLine, label: string): void => {
      const index = Math.max(
        0,
        lines.findIndex((candidate) => candidate.id === line.id),
      );
      setDeparting((prev) => new Map(prev).set(line.id, { line, label, index }));
      const timer = setTimeout(() => {
        timers.current.delete(timer);
        setDeparting((prev) => {
          const next = new Map(prev);
          next.delete(line.id);
          return next;
        });
      }, HANDOFF_MS);
      timers.current.add(timer);
      toast.success(label, {
        undo: {
          run: () => undoFromToast(line),
        },
      });
    },
    [lines, toast, undoFromToast],
  );

  const accept = useCallback(
    (line: BankStatementLine, proposal: BankMatchProposal): void => {
      if (inFlight.current.has(line.id) || departing.has(line.id)) return;
      setActionError(null);
      void runClear(line.id, proposal.id, proposalToClearRequest(proposal), {
        onSuccess: () => handOff(line, proposalDone(proposal, accountName)),
        onError: (error) => setActionError({ lineId: line.id, error }),
      });
    },
    [runClear, handOff, accountName, departing],
  );

  const submitCorrection = useCallback(
    (accountId: string): void => {
      if (correctFor === null) return;
      const line = correctFor;
      if (inFlight.current.has(line.id)) return;
      setCorrectError(null);
      void runClear(line.id, 'correct', postEntryToAccount(accountId), {
        onSuccess: () => {
          setCorrectFor(null);
          handOff(line, `Categorized as ${accountName(accountId)}`);
        },
        onError: (error) => setCorrectError(error),
      });
    },
    [runClear, handOff, accountName, correctFor],
  );

  const submitSplit = useCallback(
    (body: ClearRequest): void => {
      if (splitFor === null) return;
      const line = splitFor;
      if (inFlight.current.has(line.id)) return;
      setSplitError(null);
      void runClear(line.id, 'split', body, {
        onSuccess: () => {
          setSplitFor(null);
          const count = body.entries.length;
          handOff(line, count === 1 ? 'Line matched' : `Line split into ${String(count)} entries`);
        },
        onError: (error) => setSplitError(error),
      });
    },
    [runClear, handOff, splitFor],
  );

  const onKeyDown = useCallback(
    (event: KeyboardEvent<HTMLUListElement>): void => {
      if (visible.length === 0) return;
      const line = visible[clampedFocus];

      switch (event.key) {
        case 'ArrowDown':
        case 'j':
          event.preventDefault();
          setFocusedIndex(Math.min(clampedFocus + 1, visible.length - 1));
          return;
        case 'ArrowUp':
        case 'k':
          event.preventDefault();
          setFocusedIndex(Math.max(clampedFocus - 1, 0));
          return;
        case 'Enter': {
          if (line === undefined) return;
          // A held Enter or a double press must not reach a second clear (OB-260).
          if (inFlight.current.has(line.id) || departing.has(line.id)) {
            event.preventDefault();
            return;
          }
          const top = proposalsByLine?.get(line.id)?.[0];
          if (top === undefined) return;
          event.preventDefault();
          accept(line, top);
          return;
        }
        case 'c':
        case 'C':
          if (line === undefined || inFlight.current.has(line.id) || departing.has(line.id)) return;
          event.preventDefault();
          setCorrectError(null);
          setCorrectFor(line);
          return;
        case 'd':
        case 'D':
          if (line === undefined || inFlight.current.has(line.id) || departing.has(line.id)) return;
          event.preventDefault();
          skip(line.id);
          return;
        default:
          return;
      }
    },
    [visible, clampedFocus, proposalsByLine, accept, skip, departing],
  );

  if (linesQuery.isError) {
    return (
      <ErrorBanner
        error={linesQuery.error}
        onRetry={() => {
          void linesQuery.refetch();
        }}
      />
    );
  }

  if (linesQuery.isPending) {
    return <p className="text-text-muted">Loading statement lines…</p>;
  }

  if (lines.length === 0) {
    return hiddenCount > 0 ? (
      <EmptyState
        title="Nothing left to match"
        body={`${String(hiddenCount)} skipped ${hiddenCount === 1 ? 'line is' : 'lines are'} hidden. Skipped lines stay hidden on this device until you bring them back.`}
        action={
          <Button variant="primary" onClick={bringBackSkipped}>
            Bring back skipped lines
          </Button>
        }
      />
    ) : (
      <EmptyState
        title="All caught up"
        body="Every line on this account is matched. Reconcile it against your bank statement next."
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <SectionLink to={sectionPath('reconcile', bankAccountId)} primary>
              Go to Reconcile
            </SectionLink>
            <SectionLink to={sectionPath('import', bankAccountId)}>
              Import another statement
            </SectionLink>
          </div>
        }
      />
    );
  }

  const windowEnd = Math.min(windowStart + PAGE, lines.length);
  const touch = compact ? 'min-h-11' : '';

  return (
    <div className="flex flex-col gap-3">
      <div
        className={cx(
          'flex flex-wrap items-center justify-between gap-x-3 gap-y-1',
          'text-sm text-text-muted',
        )}
      >
        <span>
          Lines {windowStart + 1}–{windowEnd} of {lines.length} loaded
        </span>
        <KeyboardHint />
      </div>

      {hiddenCount > 0 && (
        <p className="flex flex-wrap items-center gap-2 text-sm text-text-muted">
          <span>
            {hiddenCount} skipped {hiddenCount === 1 ? 'line is' : 'lines are'} hidden. Skipped
            lines stay hidden on this device until you bring them back.
          </span>
          <Button size="sm" variant="ghost" className={touch} onClick={bringBackSkipped}>
            Bring back
          </Button>
        </p>
      )}

      {actionError !== null && <MatchRefusal error={actionError.error} />}

      <ul
        ref={listRef}
        tabIndex={0}
        aria-label="Uncleared statement lines"
        onKeyDown={onKeyDown}
        className="flex flex-col gap-2 rounded-md outline-none"
      >
        {visible.map((line, index) => (
          <LineRow
            key={line.id}
            line={line}
            proposals={proposalsByLine?.get(line.id)}
            proposalsLoading={proposalsQuery.isPending}
            focused={index === clampedFocus}
            pendingIntent={pendingIntents.get(line.id) ?? null}
            handoff={departing.get(line.id)?.label ?? null}
            accountName={accountName}
            rowRef={(node) => {
              if (node === null) rowRefs.current.delete(line.id);
              else rowRefs.current.set(line.id, node);
            }}
            onFocus={() => setFocusedIndex(index)}
            onAccept={(proposal) => accept(line, proposal)}
            onCorrect={() => {
              setCorrectError(null);
              setCorrectFor(line);
            }}
            onSplit={() => {
              setSplitError(null);
              setSplitFor(line);
            }}
            onSkip={() => skip(line.id)}
          />
        ))}
      </ul>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="secondary"
          className={touch}
          disabled={windowStart === 0}
          onClick={() => {
            setWindowStart(Math.max(0, windowStart - PAGE));
            setFocusedIndex(0);
          }}
        >
          Previous
        </Button>
        <Button
          size="sm"
          variant="secondary"
          className={touch}
          disabled={windowEnd >= lines.length}
          onClick={() => {
            setWindowStart(windowStart + PAGE);
            setFocusedIndex(0);
          }}
        >
          Next
        </Button>
        {linesQuery.hasNextPage && (
          <Button
            size="sm"
            variant="ghost"
            className={touch}
            loading={linesQuery.isFetchingNextPage}
            onClick={() => {
              void linesQuery.fetchNextPage();
            }}
          >
            Load more lines
          </Button>
        )}
      </div>

      <Dialog
        open={correctFor !== null}
        onOpenChange={(next) => {
          if (!next) setCorrectFor(null);
        }}
      >
        {correctFor !== null && (
          <DialogContent
            title="Categorize this line"
            description="Choose the account this transaction belongs to."
          >
            <CorrectDialog
              line={correctFor}
              accounts={accounts}
              pending={pendingIntents.has(correctFor.id)}
              error={correctError}
              onSubmit={submitCorrection}
              onClose={() => setCorrectFor(null)}
            />
          </DialogContent>
        )}
      </Dialog>

      <Dialog
        open={splitFor !== null}
        onOpenChange={(next) => {
          if (!next) setSplitFor(null);
        }}
      >
        {splitFor !== null && (
          <DialogContent
            title="Split this line"
            description="Settle several documents, split across accounts, or add an early-pay discount. The entries must add up to the line."
          >
            <MultiEntryDialog
              line={splitFor}
              accounts={accounts}
              pending={pendingIntents.has(splitFor.id)}
              error={splitError}
              onSubmit={submitSplit}
              onClose={() => setSplitFor(null)}
            />
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}

function MatchedView({
  bankAccountId,
  onShowToMatch,
}: {
  readonly bankAccountId: string;
  readonly onShowToMatch: () => void;
}): ReactElement {
  const linesQuery = useStatementLines(bankAccountId, true);
  const undo = useUndoClearing();
  const toast = useToast();
  const compact = useIsCompact();

  const [undoFor, setUndoFor] = useState<BankStatementLine | null>(null);
  const [undoError, setUndoError] = useState<unknown>(null);

  const lines = useMemo(
    () => linesQuery.data?.pages.flatMap((page) => page.items) ?? [],
    [linesQuery.data],
  );

  const submitUndo = useCallback(
    (date: string, memo: string | null): void => {
      if (undoFor === null) return;
      const line = undoFor;
      setUndoError(null);
      undo.mutate(
        { lineId: line.id, date, memo, idempotencyKey: newIdempotencyKey() },
        {
          onSuccess: () => {
            setUndoFor(null);
            toast.success(`Undone. ${line.description} is back under To match.`);
          },
          onError: (error) => setUndoError(error),
        },
      );
    },
    [undo, undoFor, toast],
  );

  if (linesQuery.isError) {
    return (
      <ErrorBanner
        error={linesQuery.error}
        onRetry={() => {
          void linesQuery.refetch();
        }}
      />
    );
  }

  if (linesQuery.isPending) {
    return <p className="text-text-muted">Loading matched lines…</p>;
  }

  if (lines.length === 0) {
    return (
      <EmptyState
        title="Nothing matched yet"
        body="Lines you match show up here, where you can undo them."
        action={<Button onClick={onShowToMatch}>Go to To match</Button>}
      />
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col gap-2" aria-label="Cleared statement lines">
        {lines.map((line) => (
          <li
            key={line.id}
            className="flex items-center justify-between gap-3 rounded-lg border border-border bg-surface p-2"
          >
            <div className="flex min-w-0 flex-col">
              <span className="truncate text-base text-text">
                <span className="text-sm text-text-muted">{formatDate(line.postedDate)}</span>{' '}
                {line.description}
              </span>
              {line.clearing !== null && (
                <span className="text-sm text-text-muted">
                  {clearingSummary(line.clearing.entries)}
                </span>
              )}
            </div>
            <div className="flex items-center gap-3">
              <span className="font-mono text-base tabular-nums text-text">
                {formatMoney(line.amount)}
              </span>
              <Button
                size="sm"
                variant="secondary"
                className={compact ? 'min-h-11' : ''}
                onClick={() => {
                  setUndoError(null);
                  setUndoFor(line);
                }}
                aria-label={`Undo clearing of ${formatDate(line.postedDate)} ${line.description}`}
              >
                Undo
              </Button>
            </div>
          </li>
        ))}
      </ul>

      {/* Without this the matched list stopped at page one: a line past it could never be
          reviewed or unmatched (OB-260, audit B-2). */}
      {linesQuery.hasNextPage && (
        <div>
          <Button
            size="sm"
            variant="ghost"
            className={compact ? 'min-h-11' : ''}
            loading={linesQuery.isFetchingNextPage}
            onClick={() => {
              void linesQuery.fetchNextPage();
            }}
          >
            Load more lines
          </Button>
        </div>
      )}

      <Dialog
        open={undoFor !== null}
        onOpenChange={(next) => {
          if (!next) setUndoFor(null);
        }}
      >
        {undoFor !== null && (
          <DialogContent
            title="Undo this clearing"
            description="Its journal is reversed, not deleted."
          >
            <UndoDialog
              line={undoFor}
              pending={undo.isPending}
              error={undoError}
              onSubmit={submitUndo}
              onClose={() => setUndoFor(null)}
            />
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}

const CLEARING_METHOD_LABEL: Readonly<Record<string, string>> = {
  post_entry: 'Categorized',
  link_entry: 'Linked to an existing entry',
  allocate_document: 'Settled a document',
  discount: 'Early-pay discount',
};

/**
 * A clearing is now one or more entries (D-80); this row summarises rather than
 * enumerating them. A single entry keeps its old one-word summary; more than one just says
 * how many, which is enough for the matched list - the entries themselves were built, and
 * can be reviewed, in `MultiEntryDialog` (OB-140) before the clear was accepted, not after it
 * on this read-only row.
 */
function clearingSummary(entries: readonly { readonly entryType: string }[]): string {
  const [only] = entries;
  if (entries.length === 1 && only !== undefined) {
    return CLEARING_METHOD_LABEL[only.entryType] ?? 'Cleared';
  }
  return `Cleared — ${String(entries.length)} entries`;
}
