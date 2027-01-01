import type { QueryClient } from '@tanstack/react-query';

/**
 * Everything the Bills page shows is the same few facts from different sides: paying a bill
 * changes the list, the cards, the bill, the queue, the payments and the vendor's credits at
 * once (D-34 keeps none of them anywhere but a fresh read). So any write refreshes all of
 * them, by prefix, rather than each screen guessing which of the others it touched.
 *
 * Reference data (`['purchases', 'vendors' | 'accounts' | 'tax-rates']`) is left alone.
 */
const SCOPES: readonly (readonly string[])[] = [
  ['purchases', 'bills'],
  ['purchases', 'bills-summary'],
  ['purchases', 'bill'],
  ['purchases', 'register'],
  ['purchases', 'vendor-credits'],
  ['purchases', 'vendor-credit'],
  ['pay-bills', 'pending-payments'],
  ['pay-bills', 'vendor-payments'],
  ['pay-bills', 'vendor-credits'],
  ['money-in', 'payments'],
  ['expenses'],
];

export async function invalidateBillsPage(queryClient: QueryClient): Promise<void> {
  await Promise.all(SCOPES.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}
