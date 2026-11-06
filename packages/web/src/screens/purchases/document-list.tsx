import type { ReactElement } from 'react';
import { useNavigate } from 'react-router-dom';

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
import { statusPresentation, vocabularyFor } from './ap-document';
import type { ApDocumentSummary, DocumentKind } from './ap-document';
import type { Contact, ReferenceData } from './queries';

/**
 * A page of bills or vendor credits.
 *
 * The bill list carries **two** number columns and they are labelled by owner, because
 * they are two different numbers doing two different jobs (D-36): "Our number" is the
 * gapless per-org sequence, assigned at approval and blank before it, and "Vendor's
 * number" is what the supplier printed and will quote when chasing. A single column
 * called "Reference" would make the pair indistinguishable at a glance, which is the
 * confusion the whole D-36 argument is about.
 *
 * `status` and `outstanding` are read, never computed. Both are derived on the server from
 * the journal columns and the allocations (D-34, D-38); a list that summed allocations
 * itself would be the second source of truth those decisions exist to refuse. The one
 * thing derived here is the **overdue** pill — a date comparison against `asOf`, not a
 * money figure — which `statusPresentation` draws the same way the summary's `totalOverdue`
 * and the aging report's `current` bucket do.
 *
 * Below `md` this renders as a stack of cards instead of the table (D-123's compact tier),
 * with the amount labelled "Total amount" once nothing is owed and "Still owed" while a
 * balance remains — the switch the mobile design turns on.
 */
export interface DocumentListProps {
  readonly kind: DocumentKind;
  readonly items: readonly ApDocumentSummary[];
  readonly reference: ReferenceData;
  /**
   * Employees, for the rows whose contact is not a vendor. An expense is a bill paid to an
   * employee (D-M2), so it lands in this list under the employee's name rather than as an
   * "Unknown vendor". Optional: absent until the lookup has loaded.
   */
  readonly employeesById?: ReadonlyMap<string, Contact> | undefined;
  /** The date the overdue pill is measured against — today, echoed from the summary. */
  readonly asOf: string;
  readonly truncated: boolean;
  /** Set only while a filter is narrowing the list, so the empty state can offer to clear it. */
  readonly filtered?: { readonly onClear: () => void } | undefined;
}

interface Payee {
  readonly name: string;
  readonly isExpense: boolean;
}

export function DocumentList({
  kind,
  items,
  reference,
  employeesById,
  asOf,
  truncated,
  filtered,
}: DocumentListProps): ReactElement {
  const vocabulary = vocabularyFor(kind);
  const isCompact = useIsCompact();
  const navigate = useNavigate();

  if (items.length === 0) {
    return (
      <EmptyState
        title={`No ${vocabulary.plural.toLowerCase()} yet`}
        body={`Enter the first ${vocabulary.singular} to start tracking what you owe.`}
        action={
          <Button variant="primary" onClick={() => void navigate(documentRoute(kind, 'new'))}>
            New {vocabulary.singular}
          </Button>
        }
        {...(filtered === undefined ? {} : { filtered })}
      />
    );
  }

  function payeeOf(item: ApDocumentSummary): Payee {
    const vendor = reference.vendorsById.get(item.contactId);
    if (vendor !== undefined) return { name: vendor.displayName, isExpense: false };
    const employee = employeesById?.get(item.contactId);
    if (employee !== undefined) return { name: employee.displayName, isExpense: true };
    return { name: 'Unknown vendor', isExpense: false };
  }

  return (
    <div className="flex flex-col gap-2">
      {isCompact ? (
        <ul className="flex flex-col gap-3" aria-label={vocabulary.plural}>
          {items.map((item) => (
            <DocumentCard key={item.id} kind={kind} item={item} payee={payeeOf(item)} asOf={asOf} />
          ))}
        </ul>
      ) : (
        <ResponsiveTable>
          <table className="w-full border-collapse">
            <caption className="sr-only">{vocabulary.plural}</caption>
            <thead>
              <tr className="text-left text-sm text-text-muted">
                <th scope="col" className="p-2 font-medium">
                  {vocabulary.ourNumberLabel}
                </th>
                <th scope="col" className="p-2 font-medium">
                  {vocabulary.referenceLabel}
                </th>
                <th scope="col" className="p-2 font-medium">
                  Vendor
                </th>
                <th scope="col" className="p-2 font-medium">
                  Issued
                </th>
                {kind === 'bill' && (
                  <th scope="col" className="p-2 font-medium">
                    Due
                  </th>
                )}
                <th scope="col" className="p-2 font-medium">
                  Status
                </th>
                <th scope="col" className="p-2 text-right font-medium">
                  Total
                </th>
                <th scope="col" className="p-2 text-right font-medium">
                  {vocabulary.outstandingLabel}
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => {
                const status = statusPresentation(item, asOf, kind);
                const payee = payeeOf(item);
                return (
                  <tr key={item.id} className={cx('border-t border-border', ROW_LINK_ROW_CLASSES)}>
                    <td className="p-2 text-base tabular-nums">
                      <RowLink to={documentRoute(kind, item.id)}>
                        {item.documentNumber ?? 'Draft'}
                      </RowLink>
                    </td>
                    <td className="p-2 text-base text-text">{item.reference ?? '—'}</td>
                    <td className="p-2 text-base text-text">
                      <span className="inline-flex flex-wrap items-center gap-2">
                        {payee.name}
                        {payee.isExpense && <Pill tone="neutral">Expense</Pill>}
                      </span>
                    </td>
                    <td className="p-2 text-base tabular-nums text-text-muted">
                      {formatDate(item.issueDate)}
                    </td>
                    {kind === 'bill' && (
                      <td className="p-2 text-base tabular-nums text-text-muted">
                        {formatDate(item.dueDate)}
                      </td>
                    )}
                    <td className="p-2">
                      <div className="flex flex-wrap items-center gap-1">
                        <Pill tone={status.tone}>{status.label}</Pill>
                        {item.committed !== '0' && <Pill tone="neutral">Payment pending</Pill>}
                      </div>
                    </td>
                    <td className="p-2 text-right font-mono text-base tabular-nums text-text">
                      {formatMoney(item.totals.gross)}
                    </td>
                    <td className="p-2 text-right font-mono text-base tabular-nums text-text">
                      {formatMoney(item.settlement.outstanding)}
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
          Showing the first page. Narrow the filter — by vendor, by status, or by the vendor’s own
          number — to reach the rest.
        </p>
      )}
    </div>
  );
}

/**
 * One bill or vendor credit as a card, for the compact tier.
 *
 * The whole card is the open control (`RowLink`'s stretched anchor), so a tap anywhere on it
 * does what a click on the number does in the table. The amount label switches on what is
 * left: once `outstanding` is zero the card leads with the document total, and while a
 * balance remains it leads with what is still owed — the same figure the table's
 * outstanding column shows.
 */
function DocumentCard({
  kind,
  item,
  payee,
  asOf,
}: {
  readonly kind: DocumentKind;
  readonly item: ApDocumentSummary;
  readonly payee: Payee;
  readonly asOf: string;
}): ReactElement {
  const vocabulary = vocabularyFor(kind);
  const status = statusPresentation(item, asOf, kind);
  const settled = item.settlement.outstanding === '0';
  const subline =
    item.reference ?? (item.documentNumber === null ? 'Draft' : `#${item.documentNumber}`);

  return (
    <li
      className={cx(
        'flex flex-col gap-3 rounded-lg border border-border bg-surface p-4',
        ROW_LINK_ROW_CLASSES,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-lg font-semibold text-text">
            <RowLink to={documentRoute(kind, item.id)}>{payee.name}</RowLink>
          </p>
          <p className="truncate text-sm text-text-subtle">{subline}</p>
        </div>
        <div className="flex flex-shrink-0 flex-wrap items-center justify-end gap-1">
          <Pill tone={status.tone}>{status.label}</Pill>
          {payee.isExpense && <Pill tone="neutral">Expense</Pill>}
          {item.committed !== '0' && <Pill tone="neutral">Payment pending</Pill>}
        </div>
      </div>

      <div className="flex items-end justify-between gap-3 border-t border-border pt-3">
        <div>
          <p className="text-sm font-medium text-text-muted">
            {kind === 'bill' ? 'Due date' : 'Issued'}
          </p>
          <p className="mt-0.5 text-sm tabular-nums text-text">
            {formatDate(kind === 'bill' ? item.dueDate : item.issueDate)}
          </p>
        </div>
        <div className="text-right">
          <p className="text-sm font-medium text-text-muted">
            {settled ? 'Total amount' : vocabulary.outstandingLabel}
          </p>
          <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-text">
            {formatMoney(settled ? item.totals.gross : item.settlement.outstanding)}
          </p>
        </div>
      </div>
    </li>
  );
}
