import type { QueryClient } from '@tanstack/react-query';

/**
 * The Invoices and Customers pages show the same facts from different sides: a receipt
 * changes the list, the cards, the payments, the customer and their credit at once, and D-34
 * keeps none of them anywhere but a fresh read. So any write refreshes all of them by prefix,
 * the way `purchases/invalidate.ts` does for bills.
 *
 * Reference data (`['sales', 'contacts' | 'accounts' | 'tax-rates']`) is left alone.
 */
const LIST_SCOPES: readonly (readonly string[])[] = [
  ['sales', 'register'],
  ['sales', 'list'],
  ['sales', 'invoices-summary'],
  ['sales', 'open-invoices'],
  ['sales', 'customer-payments'],
  ['customers'],
];

const OPEN_DOCUMENT_SCOPES: readonly (readonly string[])[] = [
  ['sales', 'document'],
  ['money-in', 'payments'],
  ['money-in', 'aging'],
  ['money-in', 'open-documents'],
];

async function invalidate(
  queryClient: QueryClient,
  scopes: readonly (readonly string[])[],
): Promise<void> {
  await Promise.all(scopes.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}

export async function invalidateInvoicesPage(queryClient: QueryClient): Promise<void> {
  await invalidate(queryClient, [...LIST_SCOPES, ...OPEN_DOCUMENT_SCOPES]);
}

/** For the document editor, which holds the answer already and must not reload under a typist. */
export async function invalidateInvoiceLists(queryClient: QueryClient): Promise<void> {
  await invalidate(queryClient, LIST_SCOPES);
}
