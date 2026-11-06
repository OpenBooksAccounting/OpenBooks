import type { ReactElement } from 'react';

import { ErrorBanner, ResponsiveTable } from '../../components';
import { Link } from 'react-router-dom';
import { cx } from '../../lib/cx';
import { TABLE_CLASSES, TD_CLASSES, TH_CLASSES } from '../settings/section';
import { useReorderAlerts } from './queries';
import type { ReorderAlert } from './queries';

/**
 * Items at or below their reorder point (OB-224) — the same `belowReorderPoint` flag the
 * valuation report carries per row, pulled into its own compact table so a reorder decision
 * does not require scanning the full valuation for the flag.
 */
export function ReorderAlertsView(): ReactElement {
  const alerts = useReorderAlerts();

  if (alerts.isPending) {
    return (
      <p role="status" className="text-text-subtle">
        Loading reorder alerts…
      </p>
    );
  }

  if (alerts.isError) {
    return (
      <ErrorBanner
        error={alerts.error}
        onRetry={() => {
          void alerts.refetch();
        }}
      />
    );
  }

  return <ReorderAlertsTable alerts={alerts.data.alerts} />;
}

function ReorderAlertsTable({
  alerts,
}: {
  readonly alerts: readonly ReorderAlert[];
}): ReactElement {
  if (alerts.length === 0) {
    // Good news, not an empty table (DS-P5).
    return (
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold text-text">Reorder alerts</h2>
        <p className="text-base text-text-muted">All items are above their reorder point.</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <h2 className="text-lg font-semibold text-text">Reorder alerts</h2>
      <ResponsiveTable>
        <table className={TABLE_CLASSES}>
          <caption className="sr-only">Items at or below their reorder point</caption>
          <thead>
            <tr>
              <th scope="col" className={TH_CLASSES}>
                Item
              </th>
              <th scope="col" className={cx(TH_CLASSES, 'text-right')}>
                On hand
              </th>
              <th scope="col" className={cx(TH_CLASSES, 'text-right')}>
                Reorder point
              </th>
            </tr>
          </thead>
          <tbody>
            {alerts.map((alert) => (
              <tr key={alert.catalogItemId}>
                <td className={TD_CLASSES}>
                  <Link
                    to={`/inventory/${alert.catalogItemId}`}
                    className="text-accent-text hover:underline"
                  >
                    {alert.name}
                  </Link>
                </td>
                <td className={cx(TD_CLASSES, 'text-right tabular-nums')}>
                  {alert.onHandQuantity}
                </td>
                <td className={cx(TD_CLASSES, 'text-right tabular-nums')}>{alert.reorderPoint}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </ResponsiveTable>
    </div>
  );
}
