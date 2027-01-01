/**
 * The component surface OB-047..052 build on. Deliberately short: it covers the primitives
 * the M2 screens were specified against and nothing beyond them (D-24 — "no speculative
 * component library"). A seventh component arrives with the screen that needs it.
 *
 * Initiative UX widened that on purpose (docs/design-system.md): the audit found every screen
 * rebuilding the same header, empty state, confirmation and feedback slightly differently, so
 * those patterns are now primitives a screen composes instead of restyling (DS-P, DS-F).
 */
export { Button } from './button';
export type { ButtonProps, ButtonSize, ButtonVariant } from './button';

export { ActionMenu } from './action-menu';
export type { ActionMenuItem, ActionMenuProps } from './action-menu';

export { BarList, ChartLegend, ColumnChart, LineChart } from './charts';
export type {
  BarListProps,
  BarListRow,
  ChartColor,
  ChartPoint,
  ChartSeries,
  ColumnChartProps,
  LineChartProps,
} from './charts';

export { Combobox } from './combobox';
export type { ComboboxCreateAction, ComboboxOption, ComboboxProps } from './combobox';

export { LineItemCombobox } from './line-item-combobox';
export type { LineItemComboboxProps } from './line-item-combobox';

export { ConfirmDialog } from './confirm-dialog';
export type { ConfirmDialogProps } from './confirm-dialog';

export { Dialog, DialogClose, DialogContent, DialogTrigger } from './dialog';
export type { DialogContentProps } from './dialog';

export { DocumentHeader } from './document-header';
export type { DocumentHeaderProps } from './document-header';

export { EmptyState } from './empty-state';
export type { EmptyStateProps } from './empty-state';

export { ErrorBanner } from './error-banner';
export type { ErrorBannerProps } from './error-banner';

export {
  CONTROL_CLASSES,
  Field,
  FieldError,
  FieldLabel,
  TextInput,
  useFieldControl,
} from './field';
export type { FieldControlProps, FieldProps, TextInputProps } from './field';

export { FilterPanel } from './filter-panel';
export type { FilterPanelProps } from './filter-panel';

export { MoneyInput } from './money-input';
export type { MoneyInputProps } from './money-input';

export { PageHeader } from './page-header';
export type { PageHeaderProps } from './page-header';

export { PAGE_SIZES, Pager } from './pager';
export type { PagerProps } from './pager';

export { Pill } from './pill';
export type { PillTone } from './pill';

export { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from './popover';
export type { PopoverContentProps } from './popover';

export { ResponsiveTable } from './responsive-table';
export type { ResponsiveTableProps } from './responsive-table';

export { ROW_LINK_ROW_CLASSES, RowLink } from './row-link';

export { Select } from './select';
export type { SelectOption, SelectProps } from './select';

export { SortHeader } from './sort-header';
export type { SortHeaderProps, SortOrder } from './sort-header';

export { Toaster, ToastProvider, useToast } from './toast';
export type { ToastApi, ToastOptions } from './toast';

/**
 * Read-only amounts go through the same conversion the input uses. Re-exported here so a
 * screen importing from `../components` has no reason to reach for arithmetic of its own
 * (D-13 — the module header in `src/money/format.ts` explains what that arithmetic costs).
 */
export {
  formatMinorUnits,
  formatMoney,
  formatMoneyCompact,
  toMinorUnits,
  tryToMinorUnits,
} from '../money/format';
