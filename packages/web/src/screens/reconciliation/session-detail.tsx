import type { ReactElement } from 'react';
import { useId, useState } from 'react';

import { useNavigate } from 'react-router-dom';

import {
  Button,
  ConfirmDialog,
  Dialog,
  DialogClose,
  DialogContent,
  ErrorBanner,
  Field,
  FieldLabel,
  Pill,
  TextInput,
  formatMoney,
  useToast,
} from '../../components';
import { cx } from '../../lib/cx';
import { formatDate, formatDateRange, formatTimestamp } from '../../lib/dates';
import { BalancesPanel } from './balances';
import type { ReconciliationSession, ReconciliationSessionEvent } from './queries';
import { useFinaliseSession, useIntentKey, useReopenSession, useSession } from './queries';
import { FinaliseRefusal, isBalanceMismatch } from './refusal';
import { ReconciliationReportView } from './report';
import { useMemberName } from './use-member-name';

/**
 * One reconciliation session (OB-087; ROADMAP E5, E6, E7, D-50, D-51).
 *
 * The panel does four things and defers the fifth. It shows the balances in the frame D-50
 * puts them in (`BalancesPanel`); it lets an open session be **finalised** — the assertion
 * E5 exists to make — and a finalised one be **reopened** with a reason (E6); it shows the
 * **event log** that is E6's record; and it links the **reconciliation report** that explains
 * the gap. What it does not do is *clear* lines into the session — that is the matching
 * screen (OB-086). This one opens, tracks, finalises, reopens and reports.
 *
 * ## Finalisation is the server's to assert, not this screen's to decide
 *
 * The Finalize button is enabled when the difference is zero, because a difference is what
 * E5 forbids and disabling the button there spares the user a call that would only be
 * refused. But the difference this screen holds was computed on read (D-46), and the figure
 * that decides is the one the server recomputes at the moment of the call — so the button
 * does not *gate* on its own copy and skip the call. It makes the call and, if the server
 * refuses with `reconciliation_session_balance_mismatch`, surfaces the mapped refusal. The
 * client is a convenience; the server is the authority.
 *
 * ## The lock is not the period's (E7)
 *
 * Nothing here shows or asks about a fiscal period. A reconciliation session and a
 * period close are independent locks (D-45), and coupling them on this screen — a period
 * field, a "closed" note — would put back the confusion E7 was drawn to prevent.
 */

type Tab = 'summary' | 'report';

export function SessionDetail({
  sessionId,
  isCreditNormal = false,
}: {
  readonly sessionId: string;
  /**
   * Whether the account this session reconciles is credit-normal - a credit card over a
   * liability (OB-227b). The balances arrive in the account's normal frame, so this decides
   * whether the panel reads a positive figure as a balance held or an amount owed.
   */
  readonly isCreditNormal?: boolean;
}): ReactElement {
  const session = useSession(sessionId);
  const [tab, setTab] = useState<Tab>('summary');

  if (session.isPending) {
    return <p className="text-text-muted">Loading the session…</p>;
  }

  if (session.isError) {
    return (
      <ErrorBanner
        error={session.error}
        onRetry={() => {
          void session.refetch();
        }}
      />
    );
  }

  const data = session.data;

  return (
    <div className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h3 className="text-lg font-semibold text-text">
            Reconciliation to {formatDate(data.endDate)}
          </h3>
          <p className="text-sm text-text-muted">
            Covering {formatDateRange(data.startDate, data.endDate)}
          </p>
        </div>
        <StateBadge session={data} />
      </div>

      <div role="group" aria-label="Session view" className="flex flex-wrap gap-1">
        <TabButton
          label="Balances"
          selected={tab === 'summary'}
          onSelect={() => setTab('summary')}
        />
        <TabButton label="Report" selected={tab === 'report'} onSelect={() => setTab('report')} />
      </div>

      {tab === 'summary' ? (
        <div className="flex flex-col gap-4">
          <BalancesPanel
            balances={data.balances}
            unclearedLineCount={data.unclearedLineCount}
            isCreditNormal={isCreditNormal}
          />
          {data.state === 'open' ? (
            <FinalizePanel session={data} />
          ) : (
            <ReopenPanel session={data} />
          )}
          <EventLog events={data.events} />
        </div>
      ) : (
        <ReconciliationReportView sessionId={sessionId} />
      )}
    </div>
  );
}

function StateBadge({ session }: { readonly session: ReconciliationSession }): ReactElement {
  const finalised = session.state === 'finalised';
  const balanced = session.balances.difference === '0' || session.balances.difference === '-0';
  return (
    <div className="flex flex-col items-end gap-1">
      <Pill tone={finalised ? 'positive' : 'muted'}>{finalised ? 'Finalized' : 'Open'}</Pill>
      {!finalised && (
        <span className={cx('text-sm', balanced ? 'text-success-text' : 'text-warning-text')}>
          {balanced ? 'Balances' : 'Not reconciled yet'}
        </span>
      )}
    </div>
  );
}

function TabButton({
  label,
  selected,
  onSelect,
}: {
  readonly label: string;
  readonly selected: boolean;
  readonly onSelect: () => void;
}): ReactElement {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={cx(
        'rounded-md border px-3 py-1 text-base transition-colors',
        selected
          ? 'border-border bg-surface-selected font-medium text-text'
          : 'border-transparent text-text-muted hover:bg-surface-hover hover:text-text',
      )}
    >
      {label}
    </button>
  );
}

/**
 * The finalize control. Enabled when the difference is zero; the call still goes to the
 * server, which recomputes the balances and is the one that refuses a mismatch (D-50).
 *
 * Finalizing freezes the session's lines until it is reopened, so it confirms first with that
 * consequence in the sentence (B-8, DS-F3).
 */
function FinalizePanel({ session }: { readonly session: ReconciliationSession }): ReactElement {
  const finalise = useFinaliseSession();
  const intentKey = useIntentKey();
  const toast = useToast();
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState(false);
  const [refusal, setRefusal] = useState<unknown>(null);
  const balanced = session.balances.difference === '0' || session.balances.difference === '-0';
  const remaining = session.unclearedLineCount;

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border p-4">
      <p className="text-base font-medium text-text">Finalize this reconciliation</p>
      <p className="max-w-prose text-sm text-text-muted">
        Confirms your books match the statement and locks the matched lines until you reopen it.
      </p>
      {refusal !== null && <FinaliseRefusal error={refusal} />}
      <div className="flex flex-col gap-1">
        <div>
          <Button
            variant="primary"
            disabled={!balanced}
            onClick={() => {
              setRefusal(null);
              setConfirming(true);
            }}
          >
            Finalize reconciliation
          </Button>
        </div>
        {!balanced && (
          <p className="text-sm text-text-muted">
            {remaining > 0
              ? `Match the remaining ${String(remaining)} ${remaining === 1 ? 'line' : 'lines'} first.`
              : 'The difference must reach zero first.'}{' '}
            <button
              type="button"
              className="text-accent-text hover:underline"
              onClick={() => {
                void navigate(`/banking/match?account=${session.bankAccountId}`);
              }}
            >
              Go to Match
            </button>
          </p>
        )}
      </div>

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Finalize reconciliation to ${formatDate(session.endDate)}?`}
        consequence={`Statement balance ${formatMoney(session.balances.statementClosingBalance)}, ${String(session.clearedLineCount)} cleared ${session.clearedLineCount === 1 ? 'line' : 'lines'}. This locks those lines until you reopen it.`}
        confirmLabel="Finalize"
        onConfirm={async () => {
          try {
            await finalise.mutateAsync({
              sessionId: session.id,
              idempotencyKey: intentKey(`finalise:${session.id}`),
            });
          } catch (error) {
            // The mismatch has its own reading and a next step; show it on the page.
            if (!isBalanceMismatch(error)) throw error;
            setRefusal(error);
            return;
          }
          toast.success(`Reconciled to ${formatDate(session.endDate)}`);
        }}
      />
    </div>
  );
}

/**
 * The reopen control (E6). Requires a `reason` - a required field, because who and when are
 * known without asking and why is not. It is `banking.reopen`-gated; a role without the
 * permission is refused with `permission_denied`, which `ErrorBanner` phrases as "not
 * available to you". The reason is typed inside the dialog, so a failure renders there too.
 */
function ReopenPanel({ session }: { readonly session: ReconciliationSession }): ReactElement {
  const reopen = useReopenSession();
  const intentKey = useIntentKey();
  const toast = useToast();
  const formId = useId();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [attempted, setAttempted] = useState(false);

  function close(next: boolean): void {
    setOpen(next);
    if (!next) {
      setReason('');
      setAttempted(false);
      reopen.reset();
    }
  }

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border p-4">
      <p className="text-base font-medium text-text">Reopen this reconciliation</p>
      <p className="max-w-prose text-sm text-text-muted">
        Unlocks its lines so matches can change. You will be asked for a reason.
      </p>
      <div>
        <Button
          onClick={() => {
            setOpen(true);
          }}
        >
          Reopen…
        </Button>
      </div>

      <Dialog open={open} onOpenChange={close}>
        <DialogContent
          title="Reopen this reconciliation?"
          description={`It was finalized to ${formatDate(session.endDate)}. Reopening unlocks its lines.`}
          error={reopen.isError ? reopen.error : undefined}
          footer={
            <>
              <DialogClose asChild>
                <Button disabled={reopen.isPending}>Cancel</Button>
              </DialogClose>
              <Button type="submit" form={formId} variant="primary" loading={reopen.isPending}>
                Reopen
              </Button>
            </>
          }
        >
          <form
            id={formId}
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              setAttempted(true);
              const trimmed = reason.trim();
              if (trimmed === '') return;
              reopen.mutate(
                {
                  sessionId: session.id,
                  reason: trimmed,
                  idempotencyKey: intentKey(`reopen:${session.id}:${trimmed}`),
                },
                {
                  onSuccess: () => {
                    toast.success(`Reopened the reconciliation to ${formatDate(session.endDate)}`);
                    close(false);
                  },
                },
              );
            }}
          >
            <Field
              required
              hint="Kept on the record for whoever reads the history later."
              error={attempted && reason.trim() === '' ? 'Enter a reason.' : undefined}
            >
              <FieldLabel>Reason</FieldLabel>
              <TextInput
                value={reason}
                autoComplete="off"
                onChange={(event) => {
                  setReason(event.target.value);
                }}
              />
            </Field>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

const EVENT_LABEL: Readonly<Record<ReconciliationSessionEvent['type'], string>> = {
  opened: 'Opened',
  finalised: 'Finalized',
  reopened: 'Reopened',
};

/**
 * The append-only record (E6): every open, finalize and reopen, with who and when, the
 * reason on a reopen, and the figure that was asserted on a finalize - captured at the
 * moment of the assertion so a session finalized, reopened, corrected and finalized again
 * shows what each assertion actually claimed.
 */
function EventLog({
  events,
}: {
  readonly events: readonly ReconciliationSessionEvent[];
}): ReactElement {
  const memberName = useMemberName();
  return (
    <section aria-label="History" className="flex flex-col gap-2">
      <h3 className="text-sm font-medium text-text-muted">History</h3>
      <ol className="flex flex-col gap-2">
        {events.map((event) => (
          <li
            key={event.id}
            className="flex flex-col gap-0.5 rounded-md border border-border bg-surface p-3"
          >
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-base font-medium text-text">{EVENT_LABEL[event.type]}</span>
              <time dateTime={event.occurredAt} className="text-sm tabular-nums text-text-muted">
                {formatTimestamp(event.occurredAt)}
              </time>
            </div>
            <span className="text-sm text-text-muted">by {memberName(event.actorUserId)}</span>
            {event.type === 'finalised' && event.statementClosingBalance !== null && (
              <span className="text-sm text-text-muted">
                Asserted{' '}
                <span className="font-mono tabular-nums">
                  {formatMoney(event.statementClosingBalance)}
                </span>
              </span>
            )}
            {event.reason !== null && (
              <span className="text-sm text-text-muted">Reason: {event.reason}</span>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
