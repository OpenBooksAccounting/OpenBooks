import type { ReactElement } from 'react';
import { useRef, useState } from 'react';

import { newIdempotencyKey, presentApiError } from '../../api';
import {
  Button,
  Dialog,
  DialogContent,
  Field,
  FieldLabel,
  TextInput,
  formatMoney,
  useToast,
} from '../../components';
import { todayLocal } from '../../lib/dates';
import { useCreateCustomerStatement } from '../customer-statements/queries';
import type { CustomerStatement } from '../customer-statements/queries';
import { STATEMENT_LINK_CLASSES } from './statement-status';

export interface StatementTarget {
  readonly contactId: string;
  readonly name: string;
  readonly email: string | null;
  /** What the statement will total to: owed less credit. */
  readonly balance: string;
}

export interface StatementPanelProps {
  readonly customers: readonly StatementTarget[];
  readonly onClose: () => void;
  readonly onDone: () => void;
}

type Mode = 'email' | 'download';

type Result =
  | { readonly ok: true; readonly statement: CustomerStatement }
  | { readonly ok: false; readonly reason: string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const IN_FLIGHT = 3;

function statements(count: number): string {
  return `${String(count)} ${count === 1 ? 'statement' : 'statements'}`;
}

/**
 * One statement per customer, from one screen. Pressing "Email" here is the confirmation a
 * send needs: the recipients and their addresses are all in view, so no second dialog asks.
 */
export function StatementPanel({ customers, onClose, onDone }: StatementPanelProps): ReactElement {
  const [targets] = useState(customers);
  const toast = useToast();
  const create = useCreateCustomerStatement();
  const [asOf, setAsOf] = useState(() => todayLocal());
  const [emails, setEmails] = useState<ReadonlyMap<string, string>>(
    () => new Map(targets.map((target) => [target.contactId, target.email ?? ''])),
  );
  const [results, setResults] = useState<ReadonlyMap<string, Result>>(new Map());
  const [mode, setMode] = useState<Mode | null>(null);
  const [progress, setProgress] = useState<{ done: number; of: number } | null>(null);
  const [invalid, setInvalid] = useState<ReadonlySet<string>>(new Set());
  const [dateMissing, setDateMissing] = useState(false);
  const keys = useRef(new Map<string, string>());

  const sending = progress !== null;
  const remaining = targets.filter((target) => results.get(target.contactId)?.ok !== true);
  const failed = remaining.filter((target) => results.has(target.contactId));
  const finished = remaining.length === 0;
  const emailOf = (target: StatementTarget): string => (emails.get(target.contactId) ?? '').trim();
  const withEmail = remaining.filter((target) => emailOf(target) !== '').length;
  const missing = remaining.length - withEmail;

  async function run(next: Mode): Promise<void> {
    const wrong = new Set(
      next === 'email'
        ? remaining
            .filter((target) => emailOf(target) !== '' && !EMAIL.test(emailOf(target)))
            .map((target) => target.contactId)
        : [],
    );
    setInvalid(wrong);
    setDateMissing(asOf === '');
    if (wrong.size > 0 || asOf === '') return;

    setMode(next);
    setProgress({ done: 0, of: remaining.length });
    const outcome = new Map(results);
    const queue = [...remaining];

    async function send(target: StatementTarget): Promise<void> {
      const email = next === 'email' ? emailOf(target) : '';
      const intent = `${target.contactId}:${asOf}:${email}`;
      const idempotencyKey = keys.current.get(intent) ?? newIdempotencyKey();
      keys.current.set(intent, idempotencyKey);
      try {
        const statement = await create.mutateAsync({
          contactId: target.contactId,
          asOf,
          ...(email === '' ? {} : { delivery: { recipientEmail: email } }),
          idempotencyKey,
        });
        if (statement.status === 'failed') {
          // The server answered and recorded the failure, so the same key would only replay it.
          keys.current.delete(intent);
          outcome.set(target.contactId, { ok: false, reason: 'The email could not be sent.' });
        } else {
          outcome.set(target.contactId, { ok: true, statement });
        }
      } catch (error) {
        outcome.set(target.contactId, { ok: false, reason: presentApiError(error).message });
      }
      setProgress((current) => (current === null ? null : { ...current, done: current.done + 1 }));
    }

    await Promise.all(
      Array.from({ length: Math.min(IN_FLIGHT, queue.length) }, async () => {
        for (let target = queue.shift(); target !== undefined; target = queue.shift()) {
          await send(target);
        }
      }),
    );
    setResults(outcome);
    setProgress(null);

    const made = [...outcome.values()].flatMap((result) => (result.ok ? [result.statement] : []));
    if (made.length < targets.length) return;
    const emailed = made.filter((statement) => statement.status === 'sent').length;
    const downloads = made.length - emailed;
    toast.success(
      emailed === 0
        ? `${statements(downloads)} downloaded`
        : `${statements(emailed)} emailed${downloads === 0 ? '' : `, ${String(downloads)} to download`}`,
    );
    onDone();
    if (downloads === 0) onClose();
  }

  function close(): void {
    if (!sending) onClose();
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        title="Send statements"
        placement="side"
        footer={
          <div className="flex w-full flex-col gap-3">
            {sending && (
              <p className="text-sm text-text-muted" role="status">
                Sending {Math.min(progress.done + 1, progress.of)} of {progress.of}…
              </p>
            )}
            {!sending && failed.length > 0 && (
              <p className="text-sm text-danger-text" role="alert">
                {failed.length} of {statements(targets.length)} could not be made.
              </p>
            )}
            {!sending && !finished && missing > 0 && withEmail > 0 && (
              <p className="text-sm text-text-muted">
                {missing} {missing === 1 ? 'customer' : 'customers'} without an email will be
                downloaded for you to send another way.
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              {finished ? (
                <Button variant="primary" onClick={onClose}>
                  Done
                </Button>
              ) : failed.length > 0 ? (
                <>
                  {mode === 'email' && (
                    <Button disabled={sending} onClick={() => void run('download')}>
                      Download only
                    </Button>
                  )}
                  <Button
                    variant="primary"
                    loading={sending}
                    onClick={() => void run(mode ?? 'email')}
                  >
                    Try again
                  </Button>
                </>
              ) : (
                <>
                  <Button disabled={sending} onClick={() => void run('download')}>
                    Download only
                  </Button>
                  <Button
                    variant="primary"
                    loading={sending}
                    disabled={withEmail === 0}
                    onClick={() => void run('email')}
                  >
                    Email {statements(withEmail === 0 ? remaining.length : withEmail)}
                  </Button>
                </>
              )}
            </div>
          </div>
        }
      >
        <div className="flex flex-col gap-4">
          {!finished && (
            <>
              <p className="text-base text-text-muted">
                Each customer gets a PDF of what they owe, with a link to view it online.
              </p>
              <Field required error={dateMissing ? 'Enter a date.' : undefined}>
                <FieldLabel>As of</FieldLabel>
                <TextInput
                  type="date"
                  value={asOf}
                  // Statements already made are at this date; the rest must match them.
                  disabled={sending || remaining.length < targets.length}
                  onChange={(event) => {
                    setAsOf(event.target.value);
                  }}
                />
              </Field>
            </>
          )}
          {targets.map((target) => {
            const result = results.get(target.contactId);
            return (
              <section
                key={target.contactId}
                aria-label={target.name}
                className="flex flex-col gap-2 rounded-lg border border-border p-3"
              >
                <p className="flex items-baseline justify-between gap-3 font-semibold text-text">
                  <span className="min-w-0 break-words">{target.name}</span>
                  <span className="font-mono tabular-nums">{formatMoney(target.balance)}</span>
                </p>
                {result?.ok === true ? (
                  result.statement.status === 'sent' ? (
                    <p className="text-sm break-words text-text-muted">
                      Emailed to {result.statement.recipientEmail}
                    </p>
                  ) : (
                    <a
                      href={result.statement.downloadUrl}
                      target="_blank"
                      rel="noreferrer"
                      className={STATEMENT_LINK_CLASSES}
                    >
                      Download PDF
                    </a>
                  )
                ) : (
                  <>
                    {result !== undefined && (
                      <p className="text-sm text-danger-text">{result.reason}</p>
                    )}
                    <Field
                      error={
                        invalid.has(target.contactId) ? 'Enter a valid email address.' : undefined
                      }
                    >
                      <FieldLabel>Email to</FieldLabel>
                      <TextInput
                        type="email"
                        value={emails.get(target.contactId) ?? ''}
                        placeholder="No email on file"
                        disabled={sending}
                        onChange={(event) => {
                          const value = event.target.value;
                          setEmails((current) => new Map(current).set(target.contactId, value));
                        }}
                      />
                    </Field>
                  </>
                )}
              </section>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}
