import type { ReactElement } from 'react';
import { useMemo, useState } from 'react';

import {
  Button,
  ConfirmDialog,
  ErrorBanner,
  Field,
  FieldLabel,
  FilterPanel,
  PageHeader,
  Select,
  TextInput,
  formatMoney,
  useToast,
} from '../components';
import type { SelectOption } from '../components';
import { todayLocal } from '../lib/dates';
import { useUrlFilters } from '../lib/use-url-filters';
import { ExpenseFormDialog } from './expenses/expense-form';
import { ExpenseList } from './expenses/list';
import {
  expenseIntentKey,
  releaseExpenseIntentKey,
  useApproveExpense,
  useDiscardExpense,
  useExpenseList,
  useExpenseReferenceData,
} from './expenses/queries';
import type { BillSummary, ExpenseStatus } from './expenses/queries';

/**
 * Employee expenses (D-M1, D-M2): an expense **is** a bill whose contact carries
 * `isEmployee`, entered and approved here and reimbursed by Pay Bills settling that same
 * document — there is no separate reimbursement request, and no expense-specific void.
 *
 * ## Why this is not another tab on `purchases.tsx`
 *
 * `/v1/expenses` is its own set of routes with its own request schemas
 * (`CreateExpenseRequest`, not `CreateBillRequest`), scoped server-side to employee
 * contacts rather than vendor contacts, and this screen mirrors that split: its own
 * employee picker (`expenses/queries.ts`'s `useExpenseReferenceData`), its own simpler
 * line editor with no tax rate (`expense-state.ts`'s own commentary on why), and no vendor
 * credit, allocation or void UI at all — those remain `purchases.tsx`'s concern for the
 * one correction this screen explicitly defers to it.
 *
 * ## What a row action does, and does not, do
 *
 * Approve and Discard act from the list (`list.tsx`), each carrying one idempotency key
 * per `(operation, expenseId)` (`expenseIntentKey`) so a double click is one intent rather
 * than two journals. Both are confirmed first (`ConfirmDialog`, DS-F3): approving is D-38's
 * irreversible step, and the error from a refused one renders inside the dialog (DS-F4).
 * Once approved the row says reimbursement happens from Bills, so nobody goes looking
 * here for an action that lives elsewhere.
 *
 * ## The editor stays a dialog (D-UX open question, DS-L2)
 *
 * The form is five short fields and a line table; with `max-w-dialog` and the dead
 * `max-w-3xl` gone it fits a 900px-tall viewport without scrolling, so a routed page would
 * buy nothing. Revisit if the form grows (tax, attachments).
 *
 * Search and the employee filter run on the loaded pages: `/v1/expenses` filters by status
 * only. Summary cards are omitted — there is no expenses summary endpoint, and summing a
 * paged list would be wrong past the first page (D-UX-14).
 */
const STATUS_OPTIONS: readonly SelectOption[] = [
  { value: 'all', label: 'Any status' },
  { value: 'draft', label: 'Draft' },
  { value: 'approved', label: 'Unpaid' },
  { value: 'part_paid', label: 'Partly paid' },
  { value: 'paid', label: 'Paid' },
  { value: 'void', label: 'Void' },
];

const EXPENSE_STATUSES: readonly ExpenseStatus[] = [
  'draft',
  'approved',
  'part_paid',
  'paid',
  'void',
];

function asStatus(value: string): ExpenseStatus | null {
  return EXPENSE_STATUSES.find((status) => status === value) ?? null;
}

const FILTER_DEFAULTS = { status: '', q: '', employee: '' };

export function ExpensesScreen(): ReactElement {
  const toast = useToast();
  const [params, setParams] = useUrlFilters(FILTER_DEFAULTS);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [approving, setApproving] = useState<BillSummary | null>(null);
  const [discarding, setDiscarding] = useState<BillSummary | null>(null);

  const status = asStatus(params.status);
  const reference = useExpenseReferenceData();
  const list = useExpenseList(status);
  const approve = useApproveExpense();
  const discard = useDiscardExpense();

  const loaded = useMemo(() => list.data?.pages.flatMap((page) => page.items) ?? [], [list.data]);

  const query = params.q.trim().toLowerCase();
  const expenses = useMemo(() => {
    const employees = reference.data?.employeesById;
    return loaded.filter((expense) => {
      if (params.employee !== '' && expense.contactId !== params.employee) return false;
      if (query === '') return true;
      const name = employees?.get(expense.contactId)?.displayName ?? '';
      return [expense.documentNumber ?? '', expense.reference ?? '', name].some((text) =>
        text.toLowerCase().includes(query),
      );
    });
  }, [loaded, params.employee, query, reference.data]);

  const activeFilterCount =
    (status !== null ? 1 : 0) + (params.employee !== '' ? 1 : 0) + (query !== '' ? 1 : 0);

  function nameOf(expense: BillSummary): string {
    return reference.data?.employeesById.get(expense.contactId)?.displayName ?? 'an employee';
  }

  function openCreate(): void {
    setEditingId(null);
    setFormOpen(true);
  }

  function openEdit(expense: BillSummary): void {
    setEditingId(expense.id);
    setFormOpen(true);
  }

  async function confirmApprove(): Promise<void> {
    if (approving === null) return;
    await approve.mutateAsync({
      expenseId: approving.id,
      idempotencyKey: expenseIntentKey('approve', approving.id),
    });
    releaseExpenseIntentKey('approve', approving.id);
    toast.success('Expense approved');
  }

  async function confirmDiscard(): Promise<void> {
    if (discarding === null) return;
    await discard.mutateAsync({
      expenseId: discarding.id,
      idempotencyKey: expenseIntentKey('discard', discarding.id),
    });
    releaseExpenseIntentKey('discard', discarding.id);
    releaseExpenseIntentKey('approve', discarding.id);
    toast.success('Draft discarded');
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Expenses"
        subtitle="Expenses are purchases your team paid for personally and need reimbursing."
        actions={
          <Button variant="primary" disabled={reference.data === null} onClick={openCreate}>
            New expense
          </Button>
        }
      />

      <FilterPanel activeCount={activeFilterCount}>
        <Field className="min-w-64 flex-1">
          <FieldLabel>Search</FieldLabel>
          <TextInput
            placeholder="Number, reference or employee…"
            value={params.q}
            onChange={(event) => setParams({ q: event.target.value })}
          />
        </Field>
        <Field className="w-56 max-w-full">
          <FieldLabel>Employee</FieldLabel>
          <Select
            value={params.employee === '' ? 'all' : params.employee}
            options={[
              { value: 'all', label: 'Any employee' },
              ...(reference.data?.employees ?? []).map((employee) => ({
                value: employee.id,
                label: employee.displayName,
              })),
            ]}
            onValueChange={(value) => setParams({ employee: value === 'all' ? '' : value })}
          />
        </Field>
        <Field className="w-40 max-w-full">
          <FieldLabel>Status</FieldLabel>
          <Select
            value={params.status === '' ? 'all' : params.status}
            options={STATUS_OPTIONS}
            onValueChange={(value) => setParams({ status: value === 'all' ? '' : value })}
          />
        </Field>
      </FilterPanel>

      {reference.error != null && (
        <ErrorBanner error={reference.error} onRetry={reference.refetch} />
      )}

      {list.error != null && (
        <ErrorBanner
          error={list.error}
          onRetry={() => {
            void list.refetch();
          }}
        />
      )}

      {reference.data === null || list.isPending ? (
        <p className="text-text-subtle">Loading expenses…</p>
      ) : (
        <>
          <ExpenseList
            expenses={expenses}
            reference={reference.data}
            asOf={todayLocal()}
            filtered={
              activeFilterCount > 0
                ? { onClear: () => setParams({ status: '', q: '', employee: '' }) }
                : undefined
            }
            onNew={openCreate}
            onEdit={openEdit}
            onApprove={setApproving}
            onDiscard={setDiscarding}
          />

          {list.hasNextPage && (
            <div>
              <Button
                loading={list.isFetchingNextPage}
                onClick={() => {
                  void list.fetchNextPage();
                }}
              >
                Load more
              </Button>
            </div>
          )}

          <ExpenseFormDialog
            expenseId={editingId}
            reference={reference.data}
            open={formOpen}
            onOpenChange={(open) => {
              setFormOpen(open);
              if (!open) setEditingId(null);
            }}
          />
        </>
      )}

      <ConfirmDialog
        open={approving !== null}
        onOpenChange={(open) => {
          if (!open) setApproving(null);
        }}
        title="Approve expense?"
        consequence={
          approving === null
            ? ''
            : `Approve this ${formatMoney(approving.totals.gross)} expense from ${nameOf(approving)}? ` +
              'Once approved it can’t be edited, only voided, and it appears in Bills, ready to pay.'
        }
        confirmLabel="Approve expense"
        onConfirm={confirmApprove}
      />

      <ConfirmDialog
        open={discarding !== null}
        onOpenChange={(open) => {
          if (!open) setDiscarding(null);
        }}
        title="Discard draft expense?"
        tone="danger"
        consequence={
          discarding === null
            ? ''
            : `This deletes the ${formatMoney(discarding.totals.gross)} draft from ${nameOf(discarding)}. ` +
              'It can’t be undone.'
        }
        confirmLabel="Discard expense"
        onConfirm={confirmDiscard}
      />
    </div>
  );
}
