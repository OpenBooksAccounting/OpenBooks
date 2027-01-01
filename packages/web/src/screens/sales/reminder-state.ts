import type { DunningPolicy, DunningStage } from '../dunning/queries';

/**
 * One reminder schedule per company. The server still stores policies but keeps at most one
 * active, so the one shown is the newest active, else the newest (the list is oldest first).
 */
export function scheduleOf(policies: readonly DunningPolicy[]): DunningPolicy | null {
  return policies.findLast((policy) => policy.isActive) ?? policies.at(-1) ?? null;
}

export interface ReminderDraft {
  readonly key: string;
  /** Text, so a half-typed number is not snapped back. */
  readonly days: string;
  /** What is stored now; a value below 1 saved earlier may be sent back as it is. */
  readonly savedDays: number | null;
  readonly subject: string;
  readonly body: string;
  /** Not shown, because nothing charges it; carried so that saving does not erase it. */
  readonly lateFeeMinor: string | null;
}

let nextKey = 0;

function draft(days: number, subject: string, body: string): ReminderDraft {
  nextKey += 1;
  return {
    key: `new-${String(nextKey)}`,
    days: String(days),
    savedDays: null,
    subject,
    body,
    lateFeeMinor: null,
  };
}

// The body is emailed exactly as written, so the defaults hold no placeholders and claim
// nothing about the invoice beyond its being late.
const GENTLE =
  'Hello,\n\nThis is a friendly reminder that an invoice from us is past its due date. ' +
  'If you have already paid it, thank you, and please disregard this message.\n\nThank you.';
const FIRMER =
  'Hello,\n\nAn invoice from us is still unpaid. Please arrange payment, or reply to this ' +
  'email if something is holding it up.\n\nThank you.';
const FINAL =
  'Hello,\n\nWe have not yet received payment for an overdue invoice. Please pay it as soon ' +
  'as you can, or reply to this email so we can sort it out.\n\nThank you.';

export function defaultReminders(): ReminderDraft[] {
  return [
    draft(7, 'A reminder about your invoice', GENTLE),
    draft(21, 'Your invoice is three weeks overdue', FIRMER),
    draft(45, 'Final reminder about your invoice', FINAL),
  ];
}

export function nextReminder(existing: readonly ReminderDraft[]): ReminderDraft {
  const days = existing.map((row) => Number(row.days)).filter(Number.isFinite);
  const after = days.length === 0 ? 7 : Math.max(...days, 0) + 14;
  return draft(after, 'Your invoice is still unpaid', FIRMER);
}

export function remindersFrom(stages: readonly DunningStage[]): ReminderDraft[] {
  return [...stages]
    .sort((a, b) => a.offsetDays - b.offsetDays)
    .map((stage) => ({
      key: `saved-${String(stage.stageNumber)}`,
      days: String(stage.offsetDays),
      savedDays: stage.offsetDays,
      subject: stage.subject,
      body: stage.body,
      lateFeeMinor: stage.lateFeeMinor ?? null,
    }));
}

const MAX_DAYS = 3650;

/** Errors keyed `<row key>.<field>`, matching where each is shown. */
export function reminderErrors(rows: readonly ReminderDraft[]): Readonly<Record<string, string>> {
  const errors: Record<string, string> = {};
  const seen = new Set<number>();
  for (const row of rows) {
    const text = row.days.trim();
    const days = Number(text);
    const whole = /^-?\d+$/.test(text) && Math.abs(days) <= MAX_DAYS;
    if (!whole || (days < 1 && days !== row.savedDays)) {
      errors[`${row.key}.offsetDays`] = `Enter a whole number from 1 to ${String(MAX_DAYS)}.`;
    } else if (seen.has(days)) {
      errors[`${row.key}.offsetDays`] = 'Another reminder already goes out on that day.';
    }
    seen.add(days);
    if (row.subject.trim() === '') errors[`${row.key}.subject`] = 'Enter a subject.';
    if (row.body.trim() === '') errors[`${row.key}.body`] = 'Enter a message.';
  }
  return errors;
}

/** Rows in the order they are sent: by day, which is also what numbers the stages. */
export function byDay(rows: readonly ReminderDraft[]): ReminderDraft[] {
  return [...rows].sort((a, b) => Number(a.days) - Number(b.days));
}

export function toStages(sorted: readonly ReminderDraft[]): DunningStage[] {
  return sorted.map((row, index) => ({
    stageNumber: index + 1,
    offsetDays: Number(row.days),
    subject: row.subject.trim(),
    body: row.body,
    lateFeeMinor: row.lateFeeMinor,
  }));
}

function joined(parts: readonly string[]): string {
  const last = parts.at(-1) ?? '';
  return parts.length < 2 ? last : `${parts.slice(0, -1).join(', ')} and ${last}`;
}

const daysWord = (count: number): string => (count === 1 ? 'day' : 'days');

/** The strip's second sentence. */
export function describeSchedule(stages: readonly DunningStage[]): string {
  const offsets = stages.map((stage) => stage.offsetDays).sort((a, b) => a - b);
  const after = offsets.filter((days) => days > 0);
  if (after.length === offsets.length) {
    return `Late invoices get an email ${joined(after.map(String))} ${daysWord(after.at(-1) ?? 0)} after the due date.`;
  }

  // A schedule saved earlier can also write before or on the due date.
  const before = offsets.filter((days) => days < 0).map((days) => -days);
  const parts: string[] = [];
  if (before.length > 0) {
    const sorted = [...before].sort((a, b) => b - a);
    parts.push(`${joined(sorted.map(String))} ${daysWord(sorted.at(-1) ?? 0)} before the due date`);
  }
  if (offsets.includes(0)) parts.push('on the due date');
  if (after.length > 0) {
    parts.push(`${joined(after.map(String))} ${daysWord(after.at(-1) ?? 0)} after it`);
  }
  return `Invoices get an email ${joined(parts)}.`;
}
