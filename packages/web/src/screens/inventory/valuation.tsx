import type { ReactElement } from 'react';

import {
  Button,
  EmptyState,
  ErrorBanner,
  Pill,
  ROW_LINK_ROW_CLASSES,
  ResponsiveTable,
  RowLink,
  formatMoney,
} from '../../components';
import { cx } from '../../lib/cx';
import { formatDate } from '../../lib/dates';
import { TABLE_CLASSES, TD_CLASSES, TH_CLASSES } from '../settings/section';
import { useInventoryValuation } from './queries';
import type { InventoryValuation, InventoryValuationRow } from './queries';

/**
 * The stock list — every tracked item's current on-hand quantity and value (OB-224), and
 * the hub's route into an item's own movement ledger. `asOf` is always the server's default
 * of today: this is the operational view of "what do we have right now", not a historical
 * report, so unlike `reports/balance-sheet.tsx` this carries no date control of its own.
 *
 * Value and unit cost are read off the response, never recomputed here — the server owns
 * the costing method (D-13's discipline: money is a minor-unit string, arithmetic on it
 * belongs to whoever already validated it).
 */
export function InventoryStockList({
  onCreateItem,
}: {
  readonly onCreateItem: () => void;
}): ReactElement {
  const report = useInventoryValuation(null);

  if (report.isPending) {
    return (
      <p role="status" className="text-text-subtle">
        Loading stock…
      </p>
    );
  }

  if (report.isError) {
    return (
      <ErrorBanner
        error={report.error}
        onRetry={() => {
          void report.refetch();
        }}
      />
    );
  }

  return <InventoryStockTable report={report.data} onCreateItem={onCreateItem} />;
}

function InventoryStockTable({
  report,
  onCreateItem,
}: {
  readonly report: InventoryValuation;
  readonly onCreateItem: () => void;
}): ReactElement {
  if (report.rows.length === 0) {
    return (
      <EmptyState
        title="No tracked items yet"
        body="Create a tracked item to start counting stock."
        action={
          <Button variant="primary" onClick={onCreateItem}>
            New tracked item
          </Button>
        }
      />
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <h2 className="text-lg font-semibold text-text">Stock on hand</h2>
      <ResponsiveTable>
        <table className={TABLE_CLASSES}>
          <caption className="sr-only">{`Inventory stock as of ${formatDate(report.asOf)}`}</caption>
          <thead>
            <tr>
              <th scope="col" className={TH_CLASSES}>
                Item
              </th>
              <th scope="col" className={TH_CLASSES}>
                SKU
              </th>
              <th scope="col" className={cx(TH_CLASSES, 'text-right')}>
                On hand
              </th>
              <th scope="col" className={cx(TH_CLASSES, 'text-right')}>
                Unit cost
              </th>
              <th scope="col" className={cx(TH_CLASSES, 'text-right')}>
                Value
              </th>
              <th scope="col" className={TH_CLASSES}>
                <span className="sr-only">Reorder status</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {report.rows.map((row) => (
              <InventoryStockRow key={row.catalogItemId} row={row} />
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-border-strong">
              <th scope="row" colSpan={4} className={cx(TD_CLASSES, 'text-right font-semibold')}>
                Total value
              </th>
              <td className={cx(TD_CLASSES, 'text-right font-mono tabular-nums font-semibold')}>
                {formatMoney(report.totalValue)}
              </td>
              <td className={TD_CLASSES} />
            </tr>
          </tfoot>
        </table>
      </ResponsiveTable>
    </div>
  );
}

function InventoryStockRow({ row }: { readonly row: InventoryValuationRow }): ReactElement {
  return (
    <tr className={ROW_LINK_ROW_CLASSES}>
      <td className={TD_CLASSES}>
        <RowLink to={`/inventory/${row.catalogItemId}`}>{row.name}</RowLink>
      </td>
      <td className={cx(TD_CLASSES, 'text-text-muted')}>{row.code ?? '—'}</td>
      <td className={cx(TD_CLASSES, 'text-right tabular-nums')}>{row.onHandQuantity}</td>
      <td className={cx(TD_CLASSES, 'text-right font-mono tabular-nums')}>
        {row.unitCost === null ? '—' : formatMoney(row.unitCost)}
      </td>
      <td className={cx(TD_CLASSES, 'text-right font-mono tabular-nums')}>
        {formatMoney(row.value)}
      </td>
      <td className={TD_CLASSES}>
        {row.belowReorderPoint && <Pill tone="negative">Below reorder point</Pill>}
      </td>
    </tr>
  );
}
