import type { ReactElement, ReactNode } from 'react';
import { Link } from 'react-router-dom';

import {
  EmptyState,
  Pill,
  ROW_LINK_ROW_CLASSES,
  ResponsiveTable,
  RowLink,
  formatMoney,
} from '../../components';
import { cx } from '../../lib/cx';
import { formatDate } from '../../lib/dates';
import { documentRoute } from '../../lib/routes';
import { useIsCompact } from '../../lib/use-viewport';
import { withArticle } from '../../lib/vocab';
import { isExpired, statusPresentation } from './estimate-presentation';
import type { EstimateReferenceData, EstimateSummary } from './queries';
import { PLURAL, SINGULAR } from './vocabulary';

/**
 * A page of estimates — the AR-quote mirror of `sales/document-list.tsx`, adapted to a
 * non-posting document.
 *
 * ## No settlement column, because nothing here is ever settled
 *
 * An estimate posts no journal and takes no payment (D-M3), so the last column is simply the
 * total. A row does exactly one thing — open the estimate (DS-P2, `RowLink`) — and every
 * action lives on the page it routes to. There is no row-number column: a position in a
 * sorted, filtered page is not an identifier anyone uses.
 *
 * ## Expiry is the only date that reddens
 *
 * `expiryDate` is informational, so it reddens only when `isExpired` says the estimate
 * has actually lapsed (approved, unconverted, past its date).
 */
export interface EstimateListProps {
  readonly estimates: readonly EstimateSummary[];
  readonly reference: EstimateReferenceData;
  /** The date `isExpired`/`statusPresentation` measure against — today, echoed from the summary. */
  readonly asOf: string;
  readonly truncated: boolean;
  /** Present only while a filter is active, so the empty state offers "Clear filters" (DS-P5). */
  readonly onClearFilters?: (() => void) | undefined;
  /** The org has no customers at all, so the useful next step is adding one. */
  readonly noCustomers: boolean;
  /** The "New estimate" button, offered by the empty state. */
  readonly newAction: ReactNode;
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const LINK_BUTTON_CLASSES =
  'inline-flex h-9 items-center justify-center gap-2 rounded-md border border-control bg-surface px-3 text-base font-medium text-text transition-colors hover:bg-surface-hover';

export function EstimateList({
  estimates,
  reference,
  asOf,
  truncated,
  onClearFilters,
  noCustomers,
  newAction,
}: EstimateListProps): ReactElement {
  const isCompact = useIsCompact();

  if (estimates.length === 0) {
    if (onClearFilters !== undefined) {
      return <EmptyState title="No estimates" filtered={{ onClear: onClearFilters }} />;
    }
    if (noCustomers) {
      return (
        <EmptyState
          title="No estimates yet"
          body={`${capitalize(withArticle(SINGULAR.toLowerCase()))} is addressed to a customer. Add a customer to get started.`}
          action={
            <Link to="/customers" className={LINK_BUTTON_CLASSES}>
              Add a customer
            </Link>
          }
        />
      );
    }
    return (
      <EmptyState
        title="No estimates yet"
        body="A new estimate starts as a draft. Nothing is sent or converted until you say so."
        action={newAction}
      />
    );
  }

  function customerName(estimate: EstimateSummary): string {
    return reference.contactsById.get(estimate.contactId)?.displayName ?? 'Unknown contact';
  }

  return (
    <div className="flex flex-col gap-2">
      {isCompact ? (
        <ul className="flex flex-col gap-3" aria-label={PLURAL}>
          {estimates.map((estimate) => (
            <EstimateCard
              key={estimate.id}
              estimate={estimate}
              customerName={customerName(estimate)}
              asOf={asOf}
            />
          ))}
        </ul>
      ) : (
        <ResponsiveTable>
          <table className="w-full border-collapse text-sm">
            <caption className="sr-only">{PLURAL}</caption>
            <thead>
              <tr className="text-left text-sm text-text-muted">
                <th scope="col" className="p-2 font-medium">
                  Number
                </th>
                <th scope="col" className="p-2 font-medium">
                  Customer
                </th>
                <th scope="col" className="p-2 font-medium">
                  Expires
                </th>
                <th scope="col" className="p-2 font-medium">
                  Status
                </th>
                <th scope="col" className="p-2 text-right font-medium">
                  Total
                </th>
              </tr>
            </thead>
            <tbody>
              {estimates.map((estimate) => {
                const status = statusPresentation(estimate, asOf);
                const expired = isExpired(estimate, asOf);
                return (
                  <tr
                    key={estimate.id}
                    className={cx('border-t border-border', ROW_LINK_ROW_CLASSES)}
                  >
                    <td className="p-2 tabular-nums">
                      <RowLink to={documentRoute('estimate', estimate.id)}>
                        {estimate.documentNumber ?? 'Draft'}
                      </RowLink>
                    </td>
                    <td className="p-2 text-text">{customerName(estimate)}</td>
                    <td
                      className={cx(
                        'p-2 tabular-nums',
                        expired ? 'text-danger-text' : 'text-text-muted',
                      )}
                    >
                      {formatDate(estimate.expiryDate)}
                    </td>
                    <td className="p-2">
                      <Pill tone={status.tone}>{status.label}</Pill>
                    </td>
                    <td className="p-2 text-right font-mono tabular-nums text-text">
                      {formatMoney(estimate.totals.gross)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </ResponsiveTable>
      )}

      {truncated && (
        <p className="text-sm text-text-subtle">
          Showing the first page. Narrow the filter — by customer, by status, or by number — to
          reach the rest.
        </p>
      )}
    </div>
  );
}

/** One estimate as a card for the compact tier; the customer name is the stretched link. */
function EstimateCard({
  estimate,
  customerName,
  asOf,
}: {
  readonly estimate: EstimateSummary;
  readonly customerName: string;
  readonly asOf: string;
}): ReactElement {
  const status = statusPresentation(estimate, asOf);
  const expired = isExpired(estimate, asOf);
  const subline = estimate.documentNumber === null ? 'Draft' : `#${estimate.documentNumber}`;

  return (
    <li
      className={cx(
        'flex flex-col gap-3 rounded-lg border border-border bg-surface p-4',
        ROW_LINK_ROW_CLASSES,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-lg font-semibold">
            <RowLink to={documentRoute('estimate', estimate.id)}>{customerName}</RowLink>
          </p>
          <p className="truncate text-sm tabular-nums text-text-subtle">{subline}</p>
        </div>
        <Pill tone={status.tone}>{status.label}</Pill>
      </div>

      <div className="flex items-end justify-between gap-3 border-t border-border pt-3">
        <div>
          <p className="text-sm font-medium text-text-muted">Expires</p>
          <p
            className={cx(
              'mt-0.5 text-sm tabular-nums',
              expired ? 'text-danger-text' : 'text-text',
            )}
          >
            {formatDate(estimate.expiryDate)}
          </p>
        </div>
        <div className="text-right">
          <p className="text-sm font-medium text-text-muted">Total</p>
          <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-text">
            {formatMoney(estimate.totals.gross)}
          </p>
        </div>
      </div>
    </li>
  );
}
