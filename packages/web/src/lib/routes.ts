/**
 * Where each document kind lives, in one place so a deep link from a report, a toast, or a
 * contact page cannot spell a path the route tables don't know. Mirrors the nested
 * `<Routes>` in `screens/sales.tsx`, `purchases.tsx`, `estimates.tsx`,
 * `purchase-orders.tsx` and `journals.tsx`.
 *
 * An expense is a bill (D-M2) and opens in the bill view. A payment has no detail route of
 * its own yet; it resolves to the money-in list.
 */
export type DocumentKind =
  | 'invoice'
  | 'credit_note'
  | 'estimate'
  | 'bill'
  | 'vendor_credit'
  | 'purchase_order'
  | 'expense'
  | 'journal'
  | 'payment';

export function documentRoute(kind: DocumentKind, id: string): string {
  switch (kind) {
    case 'invoice':
      return `/sales/invoices/${id}`;
    case 'credit_note':
      return `/sales/credit-notes/${id}`;
    case 'estimate':
      return `/estimates/${id}`;
    case 'bill':
    case 'expense':
      return `/purchases/bills/${id}`;
    case 'vendor_credit':
      return `/purchases/vendor-credits/${id}`;
    case 'purchase_order':
      return `/purchase-orders/${id}`;
    case 'journal':
      return `/journals/${id}`;
    case 'payment':
      return `/sales?tab=payments&payment=${id}`;
  }
}
