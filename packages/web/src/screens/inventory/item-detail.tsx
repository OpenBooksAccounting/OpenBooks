import type { ReactElement } from 'react';
import { Link, useParams } from 'react-router-dom';

import {
  EmptyState,
  ErrorBanner,
  PageHeader,
  Pill,
  ResponsiveTable,
  formatMoney,
} from '../../components';
import type { PillTone } from '../../components';
import { cx } from '../../lib/cx';
import { formatDate } from '../../lib/dates';
import { documentRoute } from '../../lib/routes';
import { enumLabel } from '../../lib/vocab';
import { TABLE_CLASSES, TD_CLASSES, TH_CLASSES } from '../settings/section';
import { useItemLedger } from './queries';
import type { InventoryItemLedger, InventoryLedgerEntry } from './queries';

/**
 * One tracked item, drilled into (OB-224) — `fixed-assets/schedule-view.tsx`'s shape: a
 * summary of the thing itself, above the one table this screen adds to it, both read
 * straight off the server rather than recomputed.
 *
 * The movement ledger is the append-only audit trail behind the header's on-hand: every
 * receipt, sale, adjustment, true-up and reversal, oldest first, each carrying the running
 * on-hand quantity and value it left. The last entry's running totals equal the header's,
 * by construction on the server (`InventoryItemLedger`'s own contract) — nothing here
 * re-folds the deltas to check that.
 */
export function InventoryItemDetail(): ReactElement {
  const { itemId } = useParams();

  if (itemId === undefined) {
    return <ErrorBanner error={new Error('No item id in the route.')} />;
  }

  return <ItemDetailContent itemId={itemId} />;
}

function ItemDetailContent({ itemId }: { readonly itemId: string }): ReactElement {
  const ledger = useItemLedger(itemId);

  return (
    <div className="flex flex-col gap-4">
      {ledger.isPending && (
        <>
          <InventoryCrumb />
          <p role="status" className="text-text-subtle">
            Loading the item…
          </p>
        </>
      )}

      {ledger.isError && (
        <>
          <InventoryCrumb />
          <ErrorBanner
            error={ledger.error}
            onRetry={() => {
              void ledger.refetch();
            }}
          />
        </>
      )}

      {ledger.data !== undefined && <ItemDetailBody item={ledger.data} />}
    </div>
  );
}

function InventoryCrumb(): ReactElement {
  return <Link to="/inventory">Inventory</Link>;
}

function ItemDetailBody({ item }: { readonly item: InventoryItemLedger }): ReactElement {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        breadcrumb={
          <>
            <InventoryCrumb /> › Item
          </>
        }
        title={item.name}
        subtitle={item.code !== null ? `SKU ${item.code}` : undefined}
        aside={
          item.reorderPoint !== null ? (
            <Pill tone="muted">Reorder at {item.reorderPoint}</Pill>
          ) : undefined
        }
      />

      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
        <Fact label="On hand" value={item.onHandQuantity} />
        <Fact
          label="Unit cost"
          value={item.unitCost === null ? '—' : formatMoney(item.unitCost)}
          money
        />
        <Fact label="Value" value={formatMoney(item.value)} money />
        <Fact label="Reorder point" value={item.reorderPoint ?? '—'} />
      </dl>

      <MovementTable entries={item.entries} />
    </div>
  );
}

function Fact({
  label,
  value,
  money = false,
}: {
  readonly label: string;
  readonly value: string;
  readonly money?: boolean;
}): ReactElement {
  return (
    <div className="flex flex-col">
      <dt className="text-sm font-medium text-text-muted">{label}</dt>
      <dd className={cx('tabular-nums text-text', money && 'font-mono')}>{value}</dd>
    </div>
  );
}

const MOVEMENT_LABELS: Readonly<Record<InventoryLedgerEntry['movementType'], string>> = {
  receipt: 'Receipt',
  sale: 'Sale',
  adjustment: 'Adjustment',
  true_up: 'Cost correction',
  reversal: 'Reversed',
};

/** What a movement's `sourceDocType` calls the document that caused it. */
const SOURCE_LABELS: Readonly<Record<string, string>> = {
  bill: 'Bill',
  invoice: 'Invoice',
  adjustment: 'Stock adjustment',
};

/**
 * P-17. The wire carries the source document's kind and id but no document number, so the
 * label is the kind plus the movement's date (D-UX-14 defers a server-side number). Only a
 * bill or an invoice has a page to open; an adjustment is a stock-only entry.
 */
function SourceCell({ entry }: { readonly entry: InventoryLedgerEntry }): ReactElement {
  if (entry.sourceDocType === null) return <>—</>;
  const label = enumLabel(SOURCE_LABELS, entry.sourceDocType);
  if (entry.sourceDocId === null) return <>{label}</>;
  if (entry.sourceDocType === 'bill' || entry.sourceDocType === 'invoice') {
    return (
      <Link
        to={documentRoute(entry.sourceDocType, entry.sourceDocId)}
        className="text-accent-text hover:underline"
      >
        {label} of {formatDate(entry.movementDate)}
      </Link>
    );
  }
  return <>{label}</>;
}

const MOVEMENT_TONES: Readonly<Record<InventoryLedgerEntry['movementType'], PillTone>> = {
  receipt: 'positive',
  sale: 'accent',
  adjustment: 'neutral',
  true_up: 'muted',
  reversal: 'negative',
};

function MovementTable({
  entries,
}: {
  readonly entries: readonly InventoryLedgerEntry[];
}): ReactElement {
  if (entries.length === 0) {
    return (
      <EmptyState
        title="No movements yet"
        body="Movements appear when you receive, sell or adjust this item."
      />
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <h2 className="text-lg font-semibold text-text">Stock history</h2>
      <ResponsiveTable>
        <table className={TABLE_CLASSES}>
          <caption className="sr-only">Stock history, oldest first</caption>
          <thead>
            <tr>
              <th scope="col" className={TH_CLASSES}>
                Date
              </th>
              <th scope="col" className={TH_CLASSES}>
                Type
              </th>
              <th scope="col" className={TH_CLASSES}>
                Source
              </th>
              <th scope="col" className={cx(TH_CLASSES, 'text-right')}>
                Qty change
              </th>
              <th scope="col" className={cx(TH_CLASSES, 'text-right')}>
                Value change
              </th>
              <th scope="col" className={cx(TH_CLASSES, 'text-right')}>
                Running on hand
              </th>
              <th scope="col" className={cx(TH_CLASSES, 'text-right')}>
                Running value
              </th>
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => (
              <tr key={entry.id}>
                <td className={TD_CLASSES}>{formatDate(entry.movementDate)}</td>
                <td className={TD_CLASSES}>
                  <Pill tone={MOVEMENT_TONES[entry.movementType]}>
                    {enumLabel(MOVEMENT_LABELS, entry.movementType)}
                  </Pill>
                </td>
                <td className={TD_CLASSES}>
                  <SourceCell entry={entry} />
                </td>
                <td className={cx(TD_CLASSES, 'text-right tabular-nums')}>{entry.quantityDelta}</td>
                <td className={cx(TD_CLASSES, 'text-right font-mono tabular-nums')}>
                  {formatMoney(entry.valueDelta)}
                </td>
                <td className={cx(TD_CLASSES, 'text-right tabular-nums')}>
                  {entry.runningQuantity}
                </td>
                <td className={cx(TD_CLASSES, 'text-right font-mono tabular-nums')}>
                  {formatMoney(entry.runningValue)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ResponsiveTable>
    </div>
  );
}
