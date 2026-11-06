/**
 * How a bank account's transaction source reads in a table (DS-D5). One map for the Bank
 * accounts list and the Bank feeds screen, so the two cannot name the same feed differently.
 * `file` is an account with no live feed - statements are uploaded by hand.
 */
export const FEED_SOURCE_LABEL: Readonly<Record<string, string>> = {
  file: 'File upload',
  stripe_financial_connections: 'Stripe feed',
  fake: 'Test feed',
};
