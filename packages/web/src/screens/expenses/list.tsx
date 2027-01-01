import type { ReactElement } from 'react';
import { Link } from 'react-router-dom';

import {
  ActionMenu,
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
import { DOCUMENT_STATUS, documentListStatus } from '../../lib/vocab';
import { TABLE_CLASSES, TD_CLASSES, TH_CLASSES } from '../settings/section';
import type { BillSummary, ExpenseReferenceData } from './queries';

/**
 * One page of expenses.
 *
 * `status` and `totals` are read off the response, never derived — computed server-side
 * (D-38) exactly as `purchases/bills-tab.tsx` reads them for a vendor bill, which an
 * expense is (D-M1). Approve and Discard are offered only on a draft: approving is the
 * one-way step that posts the journal and turns this into a payable (D-38), and there is
 * no expense-specific void here at all — a correction after approval is the existing bill
 * void, out of this screen's scope.
 *
 * The whole row opens the expense (DS-P2): a draft opens the editor dialog (a draft is the
 * only thing this screen edits), anything later opens the bill, which is where an approved
 * expense is read, paid and voided.
 */
export interface ExpenseListProps {
  readonly expenses: readonly BillSummary[];
  readonly reference: ExpenseReferenceData;
  /** Today, for the overdue pill — the same line the Bills list draws. */
  readonly asOf: string;
  /** Set only while a filter is narrowing the list, so the empty state can offer to clear it. */
  readonly filtered?: { readonly onClear: () => void } | undefined;
  readonly onNew: () => void;
  readonly onEdit: (expense: BillSummary) => void;
  readonly onApprove: (expense: BillSummary) => void;
  readonly onDiscard: (expense: BillSummary) => void;
}

const OPEN_BUTTON_CLASSES =
  'rounded-sm text-left text-accent-text hover:underline after:absolute after:inset-0 ' +
  "after:content-[''] focus-visible:outline-2 focus-visible:outline-offset-1 " +
  'focus-visible:outline-focus';

export function ExpenseList({
  expenses,
  reference,
  asOf,
  filtered,
  onNew,
  onEdit,
  onApprove,
  onDiscard,
}: ExpenseListProps): ReactElement {
  if (expenses.length === 0) {
    return (
      <EmptyState
        title="No expenses yet"
        body="Add one to track an employee reimbursement."
        action={
          <Button variant="primary" onClick={onNew}>
            New expense
          </Button>
        }
        {...(filtered === undefined ? {} : { filtered })}
      />
    );
  }

  return (
    <ResponsiveTable>
      <table className={TABLE_CLASSES}>
        <caption className="sr-only">Expenses</caption>
        <thead>
          <tr>
            <th scope="col" className={TH_CLASSES}>
              Number
            </th>
            <th scope="col" className={TH_CLASSES}>
              Employee
            </th>
            <th scope="col" className={TH_CLASSES}>
              Issued
            </th>
            <th scope="col" className={TH_CLASSES}>
              Due
            </th>
            <th scope="col" className={TH_CLASSES}>
              Status
            </th>
            <th scope="col" className={cx(TH_CLASSES, 'text-right')}>
              Total
            </th>
            <th scope="col" className={cx(TH_CLASSES, 'text-right')}>
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {expenses.map((expense) => {
            const status =
              DOCUMENT_STATUS[
                documentListStatus(
                  {
                    status: expense.status,
                    outstanding: expense.settlement.outstanding,
                    dueDate: expense.dueDate,
                  },
                  asOf,
                )
              ];
            const label = expense.documentNumber ?? 'Draft';
            const payable = expense.status !== 'draft' && expense.status !== 'void';

            return (
              <tr key={expense.id} className={ROW_LINK_ROW_CLASSES}>
                <td className={cx(TD_CLASSES, 'tabular-nums')}>
                  {expense.status === 'draft' ? (
                    <button
                      type="button"
                      className={OPEN_BUTTON_CLASSES}
                      onClick={() => {
                        onEdit(expense);
                      }}
                    >
                      {label}
                    </button>
                  ) : (
                    <RowLink to={documentRoute('expense', expense.id)}>{label}</RowLink>
                  )}
                </td>
                <td className={TD_CLASSES}>
                  {reference.employeesById.get(expense.contactId)?.displayName ??
                    'Unknown employee'}
                </td>
                <td className={cx(TD_CLASSES, 'tabular-nums')}>{formatDate(expense.issueDate)}</td>
                <td className={cx(TD_CLASSES, 'tabular-nums')}>{formatDate(expense.dueDate)}</td>
                <td className={TD_CLASSES}>
                  <Pill tone={status.tone}>{status.label}</Pill>
                  {payable && (
                    <span className="mt-1 block text-sm text-text-subtle">
                      Payable from{' '}
                      <Link
                        to="/purchases?state=open"
                        className="relative z-10 text-accent-text hover:underline"
                      >
                        Bills
                      </Link>
                      .
                    </span>
                  )}
                </td>
                <td className={cx(TD_CLASSES, 'text-right font-mono tabular-nums')}>
                  {formatMoney(expense.totals.gross)}
                </td>
                <td className={cx(TD_CLASSES, 'text-right')}>
                  {expense.status === 'draft' && (
                    <div className="relative z-10 flex justify-end gap-1">
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => {
                          onApprove(expense);
                        }}
                      >
                        Approve
                      </Button>
                      <ActionMenu
                        size="sm"
                        aria-label={`More actions for ${label}`}
                        items={[
                          {
                            label: 'Discard draft',
                            tone: 'danger',
                            onSelect: () => {
                              onDiscard(expense);
                            },
                          },
                        ]}
                      />
                    </div>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </ResponsiveTable>
  );
}
