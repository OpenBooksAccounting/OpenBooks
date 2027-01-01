/**
 * The set of report tabs the Reports screen offers, as a leaf type.
 *
 * Extracted from `reports.tsx` (OB-220) so `reports/export-control.tsx` can name a
 * `ReportView` without importing the screen it is rendered inside — the screen
 * imports the control, so the control importing the screen back is the circular edge
 * `.dependency-cruiser.cjs`'s `no-circular` rejects. A bare union has no runtime and
 * no other dependency, so both the screen and the control depend on it downward.
 */
export type ReportView =
  | 'trial-balance'
  | 'profit-and-loss'
  | 'balance-sheet'
  | 'general-ledger'
  | 'cash-flow'
  | 'cash-flow-projection'
  | 'budget-vs-actual'
  | 'aging'
  | 'audit';

/** The report the screen opens on: the one people most often want, for the current month. */
export const DEFAULT_VIEW: ReportView = 'profit-and-loss';

export const REPORT_VIEWS: readonly { readonly id: ReportView; readonly label: string }[] = [
  { id: 'profit-and-loss', label: 'Profit and loss' },
  { id: 'balance-sheet', label: 'Balance sheet' },
  { id: 'cash-flow', label: 'Cash flow' },
  { id: 'trial-balance', label: 'Trial balance' },
  { id: 'general-ledger', label: 'General ledger' },
  { id: 'cash-flow-projection', label: 'Cash-flow projection' },
  { id: 'aging', label: 'Aging' },
  { id: 'budget-vs-actual', label: 'Budget vs actual' },
  { id: 'audit', label: 'Audit' },
];

export function isReportView(value: string): value is ReportView {
  return REPORT_VIEWS.some((view) => view.id === value);
}
