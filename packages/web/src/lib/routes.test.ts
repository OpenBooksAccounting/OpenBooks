import { describe, expect, it } from 'vitest';

import { documentRoute } from './routes';
import type { DocumentKind } from './routes';

describe('documentRoute', () => {
  const cases: ReadonlyArray<readonly [DocumentKind, string]> = [
    ['invoice', '/sales/invoices/abc'],
    ['credit_note', '/sales/credit-notes/abc'],
    ['estimate', '/estimates/abc'],
    ['bill', '/purchases/bills/abc'],
    ['vendor_credit', '/purchases/vendor-credits/abc'],
    ['purchase_order', '/purchase-orders/abc'],
    ['expense', '/purchases/bills/abc'],
    ['journal', '/journals/abc'],
    ['payment', '/sales?tab=payments&payment=abc'],
  ];
  it.each(cases)('%s', (kind, path) => {
    expect(documentRoute(kind, 'abc')).toBe(path);
  });
});
