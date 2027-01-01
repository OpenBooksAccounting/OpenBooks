/**
 * The one place a calendar date becomes text (DS-D1).
 *
 * ## Why parts, never `new Date('YYYY-MM-DD')`
 *
 * A bare ISO date is parsed as UTC midnight, so in any zone west of Greenwich
 * `new Date('2026-10-05').toLocaleDateString()` renders October 4th. The wire's
 * `CalendarDate` has no zone at all — it names a day, not an instant — so every function
 * here reads year/month/day by hand and does its arithmetic in UTC, where a day is always
 * 24 hours and a DST transition cannot add or drop one.
 */

/** `'YYYY-MM-DD'`, the wire form of a date with no time or zone. */
export type CalendarDate = string;

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

interface Parts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

const CALENDAR_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function parse(iso: CalendarDate): Parts | null {
  const match = CALENDAR_DATE.exec(iso);
  if (match === null) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  // Round-trip through UTC so 2026-02-30 is rejected rather than rolled into March.
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

function monthName(month: number): string {
  return MONTHS[month - 1] ?? '';
}

const LONG_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

/** `'October'`, or `'Oct'` for a chart axis. For naming a month where the year is clear. */
export function formatMonth(iso: CalendarDate, style: 'long' | 'short' = 'long'): string {
  const p = parse(iso);
  if (p === null) return '—';
  return style === 'short' ? monthName(p.month) : (LONG_MONTHS[p.month - 1] ?? '—');
}

/** `'Oct 5'`, for an axis whose range already states the year. */
export function formatDayShort(iso: CalendarDate): string {
  const p = parse(iso);
  return p === null ? '—' : `${monthName(p.month)} ${p.day}`;
}

/** `'Oct 5, 2026'`. Null, undefined, or an unparseable value yields `fallback` (default `'—'`). */
export function formatDate(iso: CalendarDate | null | undefined, fallback = '—'): string {
  if (iso === null || iso === undefined) return fallback;
  const p = parse(iso);
  if (p === null) return fallback;
  return `${monthName(p.month)} ${p.day}, ${p.year}`;
}

/**
 * `'Oct 1 – Oct 31, 2026'` within a year, `'Dec 1, 2026 – Jan 31, 2027'` across years. The
 * month is repeated rather than collapsed ("Oct 1 – 31") because the collapsed form reads
 * as a day-count in a table cell next to other ranges.
 */
export function formatDateRange(from: CalendarDate, to: CalendarDate): string {
  const a = parse(from);
  const b = parse(to);
  if (a === null || b === null) return `${formatDate(from)} – ${formatDate(to)}`;
  if (a.year === b.year && a.month === b.month && a.day === b.day) return formatDate(from);
  if (a.year === b.year) {
    return `${monthName(a.month)} ${a.day} – ${monthName(b.month)} ${b.day}, ${b.year}`;
  }
  return `${formatDate(from)} – ${formatDate(to)}`;
}

/** An ISO instant in the viewer's local zone: `'Oct 5, 2026, 3:42 PM'`. */
export function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return (
    new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    })
      .format(date)
      // Newer ICU puts U+202F before AM/PM; a plain space keeps copy-paste and tests stable.
      .replace(/[\u202F\u00A0]/g, ' ')
  );
}

/** Today as the viewer's local calendar date. `toISOString().slice(0, 10)` is UTC and is wrong every evening in the Americas. */
export function todayLocal(now: Date = new Date()): CalendarDate {
  const y = String(now.getFullYear()).padStart(4, '0');
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Whole calendar days from `from` to `to` (negative when `to` is earlier). Unparseable input yields `NaN`. */
export function daysBetween(from: CalendarDate, to: CalendarDate): number {
  const a = parse(from);
  const b = parse(to);
  if (a === null || b === null) return Number.NaN;
  return Math.round(
    (Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day)) / 86_400_000,
  );
}
