import { useQueryClient } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { useRef, useState } from 'react';

import { newIdempotencyKey, presentApiError } from '../../api';
import { Button, Dialog, DialogContent, useToast } from '../../components';
import { sendInvoice } from './delivery-client';
import { numberLabel } from './document-header';
import { invalidateInvoicesPage } from './invalidate';

export interface RemindTarget {
  readonly invoiceId: string;
  readonly documentNumber: string | null;
  readonly customerName: string;
  /** Null when there is no address on file, so nothing can be sent. */
  readonly customerEmail: string | null;
}

export interface RemindDialogProps {
  readonly invoices: readonly RemindTarget[];
  readonly onClose: () => void;
  readonly onSent: () => void;
}

/** Each send renders a PDF on the server, so a long selection goes a few at a time. */
const IN_FLIGHT = 3;

interface Failure {
  readonly target: RemindTarget;
  readonly reason: string;
}

interface Progress {
  readonly done: number;
  readonly total: number;
}

function labelOf(target: RemindTarget): string {
  const number = target.documentNumber === null ? 'Invoice' : numberLabel(target.documentNumber);
  return `${number} · ${target.customerName}`;
}

function reminders(count: number): string {
  return count === 1 ? 'reminder' : 'reminders';
}

/**
 * Asks before emailing customers, then sends each overdue invoice again through the same
 * endpoint the invoice's own "Send reminder" uses.
 *
 * Mounted only while open, which is what scopes the idempotency keys to one opening.
 */
export function RemindDialog({ invoices, onClose, onSent }: RemindDialogProps): ReactElement {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [progress, setProgress] = useState<Progress | null>(null);
  const [failures, setFailures] = useState<readonly Failure[]>([]);
  /**
   * One key per invoice, so asking again after a lost response cannot email a customer
   * twice. It is dropped once the server answers `failed`: that answer is definitive, and
   * the same key would only replay it instead of sending.
   */
  const keys = useRef(new Map<string, string>());
  const sentCount = useRef(0);

  const emailable = invoices.filter((invoice) => invoice.customerEmail !== null);
  const skipped = invoices.filter((invoice) => invoice.customerEmail === null);
  const customers = [
    ...new Map(emailable.map((i) => [`${i.customerName}\n${i.customerEmail ?? ''}`, i])).values(),
  ];
  const sending = progress !== null;
  const pending = failures.length > 0 ? failures.map((failure) => failure.target) : emailable;

  async function sendOne(target: RemindTarget): Promise<Failure | null> {
    const key = keys.current.get(target.invoiceId) ?? newIdempotencyKey();
    keys.current.set(target.invoiceId, key);
    try {
      const delivery = await sendInvoice(target.invoiceId, {}, key);
      if (delivery.status === 'failed') {
        keys.current.delete(target.invoiceId);
        return { target, reason: 'the email could not be delivered' };
      }
      sentCount.current += 1;
      return null;
    } catch (error) {
      return { target, reason: presentApiError(error).message };
    }
  }

  async function send(): Promise<void> {
    const queue = [...pending];
    const total = queue.length;
    const failed: Failure[] = [];
    let done = 0;
    setProgress({ done, total });
    setFailures([]);

    await Promise.all(
      Array.from({ length: Math.min(IN_FLIGHT, total) }, async () => {
        for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
          const failure = await sendOne(next);
          if (failure !== null) failed.push(failure);
          done += 1;
          setProgress({ done, total });
        }
      }),
    );

    void invalidateInvoicesPage(queryClient);
    setProgress(null);
    if (failed.length > 0) {
      setFailures(failed);
      return;
    }
    toast.success(`${String(sentCount.current)} ${reminders(sentCount.current)} sent`);
    onSent();
    onClose();
  }

  function close(): void {
    // Some may have gone before others failed. Telling the list so clears its selection;
    // kept, the next "Remind" would email those customers a second time.
    if (sentCount.current > 0) onSent();
    onClose();
  }

  const title =
    emailable.length === 1 ? 'Send a reminder?' : `Send ${String(emailable.length)} reminders?`;
  const who =
    customers.length === 1
      ? (customers[0]?.customerName ?? '')
      : `${String(customers.length)} customers`;

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        // Closing mid-send would hide which customers were emailed and which were not.
        if (!next && !sending) close();
      }}
    >
      <DialogContent
        title={emailable.length === 0 ? 'No reminders can be sent' : title}
        {...(emailable.length === 0
          ? {}
          : {
              description: `${who} will be emailed. Each overdue invoice is emailed with a link and a PDF.`,
            })}
        footer={
          <>
            <Button disabled={sending} onClick={close}>
              {failures.length > 0 ? 'Close' : 'Cancel'}
            </Button>
            {emailable.length > 0 && (
              <Button
                variant="primary"
                loading={sending}
                onClick={() => {
                  void send();
                }}
              >
                {failures.length > 0 ? 'Try again' : `Send ${reminders(emailable.length)}`}
              </Button>
            )}
          </>
        }
      >
        <div className="flex flex-col gap-3">
          {progress !== null && (
            <p role="status" className="text-base text-text">
              Sending {Math.min(progress.done + 1, progress.total)} of {progress.total}…
            </p>
          )}
          {failures.length > 0 && (
            <div role="alert" className="flex flex-col gap-1 text-sm text-danger-text">
              <p className="font-medium">
                {failures.length} {reminders(failures.length)} not sent
              </p>
              <ul className="flex flex-col gap-1">
                {failures.map(({ target, reason }) => (
                  <li key={target.invoiceId}>
                    {labelOf(target)}: {reason}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {skipped.length > 0 && (
            <ul className="flex flex-col gap-1 text-sm text-text-muted">
              {skipped.map((target) => (
                <li key={target.invoiceId}>
                  {labelOf(target)}: can’t be emailed: no address on file
                </li>
              ))}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
