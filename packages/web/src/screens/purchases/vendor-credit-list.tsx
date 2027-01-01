import type { ReactElement } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import {
  Button,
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
import { TH_CLASSES } from '../settings/section';
import { statusPresentation, vendorCreditSummaryAsDocument } from './ap-document';
import type { VendorCreditSummary } from './queries';

/**
 * A page of vendor credits. What is left on each is read, never computed (D-34): it is total
 * minus allocations, and the server owns that subtraction.
 *
 * "Use on a bill" goes to that vendor's unpaid bills, because a credit is spent by paying a
 * bill; applying one without paying is on the credit's own page.
 */
export interface VendorCreditListProps {
  readonly items: readonly VendorCreditSummary[];
  readonly vendorNameOf: (contactId: string) => string;
  readonly asOf: string;
  readonly truncated: boolean;
  /** Set only while a filter is narrowing the list, so the empty state can offer to clear it. */
  readonly filtered?: { readonly onClear: () => void } | undefined;
}

export function VendorCreditList({
  items,
  vendorNameOf,
  asOf,
  truncated,
  filtered,
}: VendorCreditListProps): ReactElement {
  const isCompact = useIsCompact();
  const navigate = useNavigate();

  if (items.length === 0) {
    return (
      <EmptyState
        title="No vendor credits yet"
        body="Enter a credit when a vendor gives you one."
        action={
          <Button onClick={() => void navigate(documentRoute('vendor_credit', 'new'))}>
            New vendor credit
          </Button>
        }
        {...(filtered === undefined ? {} : { filtered })}
      />
    );
  }

  const rows = items.map((item) => ({
    item,
    vendor: vendorNameOf(item.contactId),
    status: statusPresentation(vendorCreditSummaryAsDocument(item), asOf, 'vendor_credit'),
    numbers: [
      item.reference,
      item.documentNumber === null ? null : `Credit #${item.documentNumber}`,
    ]
      .filter((part) => part !== null && part !== '')
      .join(' · '),
  }));

  return (
    <div className="flex flex-col gap-2">
      {isCompact ? (
        <ul className="flex flex-col gap-3" aria-label="Vendor credits">
          {rows.map(({ item, vendor, status, numbers }) => (
            <li
              key={item.id}
              className={cx(
                'flex flex-col gap-3 rounded-lg border border-border bg-surface p-4',
                ROW_LINK_ROW_CLASSES,
              )}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-lg font-semibold text-text">
                    <RowLink to={documentRoute('vendor_credit', item.id)}>{vendor}</RowLink>
                  </p>
                  <p className="truncate text-sm text-text-subtle">{numbers}</p>
                </div>
                <Pill tone={status.tone}>{status.label}</Pill>
              </div>
              <div className="flex items-end justify-between gap-3 border-t border-border pt-3">
                <div>
                  <p className="text-sm font-medium text-text-muted">Issued</p>
                  <p className="text-sm tabular-nums text-text">{formatDate(item.issueDate)}</p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-medium text-text-muted">Available</p>
                  <p className="font-mono text-base font-semibold tabular-nums text-text">
                    {formatMoney(item.settlement.outstanding)}
                  </p>
                </div>
              </div>
              <UseLink item={item} vendor={vendor} touch />
            </li>
          ))}
        </ul>
      ) : (
        <ResponsiveTable>
          <table className="w-full border-collapse text-left text-base">
            <caption className="sr-only">Vendor credits</caption>
            <thead>
              <tr>
                <th scope="col" className={TH_CLASSES}>
                  Credit
                </th>
                <th scope="col" className={TH_CLASSES}>
                  Issued
                </th>
                <th scope="col" className={TH_CLASSES}>
                  Status
                </th>
                <th scope="col" className={cx(TH_CLASSES, 'text-right')}>
                  Total
                </th>
                <th scope="col" className={cx(TH_CLASSES, 'text-right')}>
                  Available
                </th>
                <th scope="col" className={TH_CLASSES}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ item, vendor, status, numbers }) => (
                <tr key={item.id} className={cx('border-b border-border', ROW_LINK_ROW_CLASSES)}>
                  <td className="p-2">
                    <span className="font-medium">
                      <RowLink to={documentRoute('vendor_credit', item.id)}>{vendor}</RowLink>
                    </span>
                    <span className="block text-sm text-text-subtle">{numbers}</span>
                  </td>
                  <td className="p-2 whitespace-nowrap tabular-nums text-text">
                    {formatDate(item.issueDate)}
                  </td>
                  <td className="p-2">
                    <Pill tone={status.tone}>{status.label}</Pill>
                  </td>
                  <td className="p-2 text-right font-mono tabular-nums text-text">
                    {formatMoney(item.totals.gross)}
                  </td>
                  <td className="p-2 text-right font-mono tabular-nums text-text">
                    {formatMoney(item.settlement.outstanding)}
                  </td>
                  <td className="p-2 text-right">
                    <UseLink item={item} vendor={vendor} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ResponsiveTable>
      )}

      {truncated && (
        <p className="text-sm text-text-subtle">
          Showing the first page. Filter by vendor or status to reach the rest.
        </p>
      )}
    </div>
  );
}

function UseLink({
  item,
  vendor,
  touch = false,
}: {
  readonly item: VendorCreditSummary;
  readonly vendor: string;
  readonly touch?: boolean;
}): ReactElement | null {
  if (item.settlement.outstanding === '0') return null;
  return (
    <Link
      to={`/purchases?${new URLSearchParams({ vendor: item.contactId, state: 'open' }).toString()}`}
      aria-label={`Use the credit from ${vendor} on a bill`}
      // Above the row's stretched link, or this would open the credit.
      className={cx(
        'relative z-10 inline-flex items-center text-sm whitespace-nowrap text-accent-text hover:underline',
        touch && 'min-h-[44px]',
      )}
    >
      Use on a bill
    </Link>
  );
}
