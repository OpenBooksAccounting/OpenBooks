import { describe, expect, it } from 'vitest';

import {
  daysBetween,
  formatDate,
  formatDateRange,
  formatDayShort,
  formatMonth,
  formatTimestamp,
  todayLocal,
} from './dates';

describe('formatDate', () => {
  it('formats a calendar date without a timezone shift', () => {
    expect(formatDate('2026-10-05')).toBe('Oct 5, 2026');
    expect(formatDate('2026-01-01')).toBe('Jan 1, 2026');
    expect(formatDate('2026-12-31')).toBe('Dec 31, 2026');
  });

  it('falls back for null, undefined, malformed and impossible dates', () => {
    expect(formatDate(null)).toBe('—');
    expect(formatDate(undefined, 'None')).toBe('None');
    expect(formatDate('10/05/2026')).toBe('—');
    expect(formatDate('2026-02-30')).toBe('—');
  });
});

describe('formatDateRange', () => {
  it('keeps the year once within a year', () => {
    expect(formatDateRange('2026-10-01', '2026-10-31')).toBe('Oct 1 – Oct 31, 2026');
  });
  it('spells both years across a year boundary', () => {
    expect(formatDateRange('2026-12-01', '2027-01-31')).toBe('Dec 1, 2026 – Jan 31, 2027');
  });
  it('collapses a single-day range', () => {
    expect(formatDateRange('2026-10-05', '2026-10-05')).toBe('Oct 5, 2026');
  });
});

describe('formatTimestamp', () => {
  it('renders an instant in local time', () => {
    const local = new Date(2026, 9, 5, 15, 42);
    expect(formatTimestamp(local.toISOString())).toBe('Oct 5, 2026, 3:42 PM');
  });
  it('degrades on garbage', () => {
    expect(formatTimestamp('nope')).toBe('—');
  });
});

describe('todayLocal', () => {
  it('uses local year/month/day, not UTC', () => {
    // Late evening local time: in zones behind UTC the UTC date is already tomorrow.
    expect(todayLocal(new Date(2026, 9, 5, 23, 59))).toBe('2026-10-05');
    expect(todayLocal(new Date(2026, 0, 2, 0, 0))).toBe('2026-01-02');
  });
});

describe('daysBetween', () => {
  it('counts calendar days', () => {
    expect(daysBetween('2026-10-01', '2026-10-31')).toBe(30);
    expect(daysBetween('2026-10-31', '2026-10-01')).toBe(-30);
    expect(daysBetween('2026-10-05', '2026-10-05')).toBe(0);
  });
  it('is not thrown by a DST transition', () => {
    // US spring-forward (Mar 8 2026) and fall-back (Nov 1 2026) days are 23/25 hours long.
    expect(daysBetween('2026-03-07', '2026-03-09')).toBe(2);
    expect(daysBetween('2026-10-31', '2026-11-02')).toBe(2);
  });
  it('spans leap days', () => {
    expect(daysBetween('2028-02-28', '2028-03-01')).toBe(2);
  });
});

describe('chart labels', () => {
  it('names a month and a day without a zone shifting either', () => {
    expect(formatMonth('2026-10-01')).toBe('October');
    expect(formatMonth('2026-10-01', 'short')).toBe('Oct');
    expect(formatDayShort('2026-12-31')).toBe('Dec 31');
    expect(formatMonth('not a date')).toBe('—');
  });
});
