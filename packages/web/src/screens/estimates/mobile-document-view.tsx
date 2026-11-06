import type { ReactElement } from 'react';

import { formatMoney } from '../../components';
import type { Estimate, EstimateReferenceData } from './queries';

/**
 * The compact (phone-width) body of a read-only estimate: the lines as cards and the totals
 * strip. The header, status and actions are the shared `DocumentHeader` (whose action bar
 * pins to the bottom on compact), so this file renders content only.
 *
 * Every figure is copied off `estimate`, never recomputed (D-35) — totals are the server's.
 */
export function MobileLineList({
  estimate,
  reference,
}: {
  readonly estimate: Estimate;
  readonly reference: EstimateReferenceData;
}): ReactElement {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm font-medium text-text-muted">Line items</p>
      <ul className="flex flex-col gap-2">
        {estimate.lines.map((line) => (
          <li
            key={line.lineId}
            className="flex flex-col gap-1 rounded-lg border border-border bg-surface p-3"
          >
            <div className="flex items-start justify-between gap-3">
              <p className="min-w-0 truncate font-medium text-text">{line.description}</p>
              <p className="shrink-0 font-mono text-sm tabular-nums text-text">
                {formatMoney(line.grossAmount)}
              </p>
            </div>
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm tabular-nums text-text-muted">
                Qty: {line.quantity} × {formatMoney(line.unitAmount)}
              </p>
              <p className="text-sm text-text-muted">
                {reference.accountsById.get(line.accountId)?.name ?? '—'}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function MobileTotals({ estimate }: { readonly estimate: Estimate }): ReactElement {
  return (
    <div className="flex flex-col gap-1 rounded-lg border border-border bg-surface-sunken p-3">
      <div className="flex justify-between text-sm text-text-muted">
        <span>Subtotal</span>
        <span className="font-mono tabular-nums text-text">{formatMoney(estimate.totals.net)}</span>
      </div>
      <div className="flex justify-between text-sm text-text-muted">
        <span>Tax</span>
        <span className="font-mono tabular-nums text-text">{formatMoney(estimate.totals.tax)}</span>
      </div>
      <div className="flex justify-between border-t border-border pt-1 text-sm font-semibold text-text">
        <span>Total</span>
        <span className="font-mono tabular-nums">{formatMoney(estimate.totals.gross)}</span>
      </div>
    </div>
  );
}
