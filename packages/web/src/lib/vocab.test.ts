import { describe, expect, it } from 'vitest';

import { DOCUMENT_STATUS, documentListStatus, enumLabel, roleLabel, withArticle } from './vocab';

const TODAY = '2026-10-15';

describe('documentListStatus', () => {
  it('maps terminal and draft states directly', () => {
    expect(
      documentListStatus({ status: 'draft', outstanding: '100', dueDate: '2020-01-01' }, TODAY),
    ).toBe('draft');
    expect(documentListStatus({ status: 'void', outstanding: '0', dueDate: null }, TODAY)).toBe(
      'void',
    );
    expect(
      documentListStatus({ status: 'paid', outstanding: '0', dueDate: '2020-01-01' }, TODAY),
    ).toBe('paid');
  });
  it('approved is unpaid until past due', () => {
    expect(
      documentListStatus({ status: 'approved', outstanding: '5000', dueDate: '2026-10-15' }, TODAY),
    ).toBe('unpaid');
    expect(
      documentListStatus({ status: 'approved', outstanding: '5000', dueDate: null }, TODAY),
    ).toBe('unpaid');
    expect(
      documentListStatus({ status: 'approved', outstanding: '5000', dueDate: '2026-10-14' }, TODAY),
    ).toBe('overdue');
  });
  it('part_paid is partly paid until past due, then overdue', () => {
    expect(
      documentListStatus(
        { status: 'part_paid', outstanding: '2500', dueDate: '2026-11-01' },
        TODAY,
      ),
    ).toBe('partly_paid');
    expect(
      documentListStatus(
        { status: 'part_paid', outstanding: '2500', dueDate: '2026-09-01' },
        TODAY,
      ),
    ).toBe('overdue');
  });
  it('nothing outstanding is paid, never overdue', () => {
    expect(
      documentListStatus({ status: 'approved', outstanding: '0', dueDate: '2020-01-01' }, TODAY),
    ).toBe('paid');
  });
  it('has a label and tone for every status', () => {
    expect(DOCUMENT_STATUS.partly_paid.label).toBe('Partly paid');
    expect(DOCUMENT_STATUS.overdue.tone).toBe('negative');
    expect(Object.keys(DOCUMENT_STATUS)).toHaveLength(6);
  });
});

describe('withArticle', () => {
  it('chooses a/an', () => {
    expect(withArticle('invoice')).toBe('an invoice');
    expect(withArticle('estimate')).toBe('an estimate');
    expect(withArticle('bill')).toBe('a bill');
    expect(withArticle('purchase order')).toBe('a purchase order');
  });
});

describe('enumLabel / roleLabel', () => {
  it('falls back to Unknown', () => {
    expect(enumLabel({ a: 'Alpha' }, 'a')).toBe('Alpha');
    expect(enumLabel({ a: 'Alpha' }, 'zzz')).toBe('Unknown');
  });
  it('names the seeded roles', () => {
    expect(roleLabel('owner')).toBe('Owner');
    expect(roleLabel('ap_only')).toBe('AP only');
    expect(roleLabel('read_only')).toBe('Read-only / Accountant');
    expect(roleLabel('bogus')).toBe('Unknown');
  });
});
