import type { ReactElement } from 'react';
import { useState } from 'react';

import { presentApiError } from '../../api';
import { useCan } from '../../auth/use-can';
import {
  Button,
  CONTROL_CLASSES,
  Dialog,
  DialogClose,
  DialogContent,
  ErrorBanner,
  Field,
  FieldLabel,
  TextInput,
  useFieldControl,
  useToast,
} from '../../components';
import { cx } from '../../lib/cx';
import {
  useCreateDunningPolicy,
  useDunningPolicies,
  useUpdateDunningPolicy,
} from '../dunning/queries';
import type { DunningPolicy } from '../dunning/queries';
import { useIntentKey } from '../money-in/queries';
import {
  byDay,
  defaultReminders,
  describeSchedule,
  nextReminder,
  reminderErrors,
  remindersFrom,
  scheduleOf,
  toStages,
} from './reminder-state';
import type { ReminderDraft } from './reminder-state';

/**
 * The one-line "Reminders are on…" strip on the Invoices tab and the side panel it opens.
 * `open`/`onOpenChange` are the tab's, because `/sales?reminders=open` opens the panel.
 */
export interface ReminderScheduleProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}

const STRIP_CLASSES =
  'flex min-h-14 flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-border bg-surface px-3 py-2';

export function ReminderSchedule({ open, onOpenChange }: ReminderScheduleProps): ReactElement {
  const can = useCan();
  const policies = useDunningPolicies();
  const maySave = can('invoices.send');

  const schedule = policies.data === undefined ? undefined : scheduleOf(policies.data.items);
  const on = schedule != null && schedule.isActive && schedule.stages.length > 0;

  return (
    <>
      {policies.isError && schedule === undefined ? (
        <div className={STRIP_CLASSES}>
          <p role="alert" className="flex-1 text-sm text-danger-text">
            Payment reminder settings couldn’t be loaded.
          </p>
          <Button size="sm" onClick={() => void policies.refetch()}>
            Try again
          </Button>
        </div>
      ) : schedule === undefined ? (
        // Holds the strip's height so the list below does not move when it arrives.
        <div className={STRIP_CLASSES} aria-hidden />
      ) : (
        <div className={STRIP_CLASSES}>
          <p className="min-w-0 flex-1 basis-64 text-base text-text-muted">
            <span className="font-medium text-text">
              {on ? 'Reminders are on.' : 'Reminders are off.'}
            </span>{' '}
            {on ? describeSchedule(schedule.stages) : 'Nobody is emailed when an invoice is late.'}
          </p>
          {maySave && (
            <Button
              className="min-h-[44px] md:min-h-0"
              onClick={() => {
                onOpenChange(true);
              }}
            >
              {on ? 'Change' : 'Set up'}
            </Button>
          )}
        </div>
      )}

      {open && maySave && (
        <Dialog open onOpenChange={onOpenChange}>
          {schedule === undefined ? (
            <DialogContent placement="side" title="Payment reminders">
              {policies.isError ? (
                <ErrorBanner error={policies.error} onRetry={() => void policies.refetch()} />
              ) : (
                <p className="text-text-subtle">Loading reminders…</p>
              )}
            </DialogContent>
          ) : (
            <ScheduleForm
              schedule={schedule}
              onSaved={() => {
                onOpenChange(false);
              }}
            />
          )}
        </Dialog>
      )}
    </>
  );
}

function ScheduleForm({
  schedule,
  onSaved,
}: {
  readonly schedule: DunningPolicy | null;
  readonly onSaved: () => void;
}): ReactElement {
  const toast = useToast();
  const create = useCreateDunningPolicy();
  const update = useUpdateDunningPolicy();
  const intentKey = useIntentKey();

  const [on, setOn] = useState(schedule === null ? true : schedule.isActive);
  const [rows, setRows] = useState<readonly ReminderDraft[]>(() =>
    schedule === null ? defaultReminders() : remindersFrom(schedule.stages),
  );
  const [tried, setTried] = useState(false);
  /** Row keys in the order last sent, to put the server's `stages.N.field` on its row. */
  const [sentKeys, setSentKeys] = useState<readonly string[]>([]);

  const pending = create.isPending || update.isPending;
  const failure: unknown = create.error ?? update.error;
  const serverErrors = presentApiError(failure).fieldErrors;
  const localErrors = reminderErrors(rows);

  const blocked =
    schedule === null && !on
      ? 'Tick “Email reminders automatically” to turn reminders on.'
      : on && rows.length === 0
        ? 'Add at least one reminder to turn reminders on.'
        : null;

  function errorFor(
    row: ReminderDraft,
    field: 'offsetDays' | 'subject' | 'body',
  ): string | undefined {
    const local = localErrors[`${row.key}.${field}`];
    // The day is judged as it is typed; an empty subject or message only once Save is tried.
    if (local !== undefined && (tried || field === 'offsetDays')) return local;
    const index = sentKeys.indexOf(row.key);
    return index < 0 ? undefined : serverErrors[`stages.${String(index)}.${field}`];
  }

  function change(key: string, patch: Partial<ReminderDraft>): void {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));
    setSentKeys([]);
  }

  function save(): void {
    setTried(true);
    if (blocked !== null || Object.keys(localErrors).length > 0) return;

    const sorted = byDay(rows);
    const stages = toStages(sorted);
    setSentKeys(sorted.map((row) => row.key));
    create.reset();
    update.reset();

    const done = {
      onSuccess: () => {
        toast.success(on ? 'Reminders saved' : 'Reminders turned off');
        onSaved();
      },
    };
    const idempotencyKey = intentKey(JSON.stringify([schedule?.id ?? null, on, stages]));

    if (schedule === null) {
      create.mutate({ idempotencyKey, name: 'Payment reminders', stages }, done);
    } else {
      update.mutate(
        {
          idempotencyKey,
          policyId: schedule.id,
          isActive: on,
          ...(stages.length === 0 ? {} : { stages }),
        },
        done,
      );
    }
  }

  return (
    <DialogContent
      placement="side"
      title="Payment reminders"
      error={failure}
      footer={
        <>
          {blocked !== null && <p className="mr-auto text-sm text-text-muted">{blocked}</p>}
          <DialogClose asChild>
            <Button disabled={pending}>Cancel</Button>
          </DialogClose>
          <Button variant="primary" loading={pending} disabled={blocked !== null} onClick={save}>
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <label className="flex min-h-[44px] items-center gap-2 text-base font-medium text-text md:min-h-7">
            <input
              type="checkbox"
              className="size-4"
              checked={on}
              disabled={pending}
              onChange={(event) => {
                setOn(event.target.checked);
              }}
            />
            Email reminders automatically
          </label>
          <p className="text-sm text-text-muted">
            Invoices already late get the latest reminder they have reached, the next time reminders
            go out.
          </p>
        </div>

        <p className="text-base text-text-muted">
          Each overdue invoice gets these emails in order, and stops as soon as it is paid.
        </p>

        <ol className="flex flex-col gap-3">
          {rows.map((row, index) => (
            <li
              key={row.key}
              aria-label={`Reminder ${String(index + 1)}`}
              className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-3"
            >
              <div className="flex items-start justify-between gap-3">
                <Field className="w-48" required error={errorFor(row, 'offsetDays')}>
                  <FieldLabel>Days after the due date</FieldLabel>
                  <TextInput
                    inputMode="numeric"
                    autoComplete="off"
                    value={row.days}
                    disabled={pending}
                    onChange={(event) => {
                      change(row.key, { days: event.target.value });
                    }}
                  />
                </Field>
                <Button
                  variant="ghost"
                  className="min-h-[44px] md:min-h-0"
                  aria-label={`Remove reminder ${String(index + 1)}`}
                  disabled={pending}
                  onClick={() => {
                    setRows((current) => current.filter((entry) => entry.key !== row.key));
                    setSentKeys([]);
                  }}
                >
                  Remove
                </Button>
              </div>
              <Field required error={errorFor(row, 'subject')}>
                <FieldLabel>Subject</FieldLabel>
                <TextInput
                  value={row.subject}
                  disabled={pending}
                  onChange={(event) => {
                    change(row.key, { subject: event.target.value });
                  }}
                />
              </Field>
              <Field required error={errorFor(row, 'body')}>
                <FieldLabel>Message</FieldLabel>
                <MessageInput
                  value={row.body}
                  disabled={pending}
                  onValueChange={(body) => {
                    change(row.key, { body });
                  }}
                />
              </Field>
            </li>
          ))}
        </ol>

        <div>
          <Button
            className="min-h-[44px] md:min-h-0"
            disabled={pending}
            onClick={() => {
              setRows((current) => [...current, nextReminder(current)]);
            }}
          >
            Add a reminder
          </Button>
        </div>
      </div>
    </DialogContent>
  );
}

/** `src/components` has no textarea, so this wires one to its `Field` the way they are wired. */
function MessageInput({
  value,
  disabled,
  onValueChange,
}: {
  readonly value: string;
  readonly disabled: boolean;
  readonly onValueChange: (value: string) => void;
}): ReactElement {
  const control = useFieldControl();
  return (
    <textarea
      {...control}
      rows={5}
      value={value}
      disabled={disabled}
      className={cx(CONTROL_CLASSES, 'h-auto py-1.5')}
      onChange={(event) => {
        onValueChange(event.target.value);
      }}
    />
  );
}
