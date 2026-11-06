import type { ReactElement } from 'react';
import { useState } from 'react';
import { Link } from 'react-router-dom';

import {
  Button,
  EmptyState,
  ErrorBanner,
  Field,
  FieldLabel,
  FilterPanel,
  PageHeader,
  Select,
  useToast,
} from '../components';
import { useUrlFilters } from '../lib/use-url-filters';
import { BatchIssueDialog } from './pay-bills/batch-issue-dialog';
import { CancelDialog } from './pay-bills/cancel-dialog';
import { IssueDialog } from './pay-bills/issue-dialog';
import { PendingPaymentsTable } from './pay-bills/pending-payments-table';
import type { PendingPayment, PendingPaymentStatus, Rail } from './pay-bills/queries';
import {
  railLabel,
  useBankAccountOptions,
  useIntentKey,
  usePendingPayments,
  useUpdatePendingPayment,
} from './pay-bills/queries';

/**
 * Payments made (OB-116; ROADMAP D-64, D-65, D-68, D-109, D-110; renamed from
 * "Disbursements" by D-UX-8) — every payment Pay bills created, with payment-method routing,
 * issue and cancel.
 *
 * ## What "issue" does that "build" did not
 *
 * Building reserves a bill's `committed` and posts nothing (D-64) — a pending payment is
 * pencil. Issuing is the moment it becomes real: `POST …/issue` posts the journal, the
 * `payAmount` allocations, any settlement discount and any applied vendor credit, all in one
 * transaction (D-65), and for `rail: 'check'` draws a real check number from the bank
 * account's register. That is why this screen, and not Pay bills, is where a check
 * number appears.
 */

type StatusFilter = PendingPaymentStatus | 'all';

const FILTER_DEFAULTS = { status: 'open' };

const STATUS_OPTIONS: readonly { readonly value: StatusFilter; readonly label: string }[] = [
  { value: 'open', label: 'Open' },
  { value: 'issued', label: 'Issued' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'all', label: 'All' },
];

export function DisbursementsScreen(): ReactElement {
  const [filters, setFilters, clearFilters] = useUrlFilters(FILTER_DEFAULTS);
  const statusFilter: StatusFilter = STATUS_OPTIONS.some((o) => o.value === filters.status)
    ? (filters.status as StatusFilter)
    : 'open';
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(new Set());
  const [issuing, setIssuing] = useState<PendingPayment | null>(null);
  const [cancelling, setCancelling] = useState<PendingPayment | null>(null);
  const [batchIssueOpen, setBatchIssueOpen] = useState(false);
  const [railPendingId, setRailPendingId] = useState<string | null>(null);

  const list = usePendingPayments(statusFilter === 'all' ? null : statusFilter);
  const updateRail = useUpdatePendingPayment();
  const intentKey = useIntentKey();
  const bankAccounts = useBankAccountOptions();
  const toast = useToast();

  const payments = list.data ?? [];
  const selectedPayments = payments.filter(
    (payment) => selectedIds.has(payment.id) && payment.status === 'open',
  );

  function toggleSelect(payment: PendingPayment): void {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(payment.id)) next.delete(payment.id);
      else next.add(payment.id);
      return next;
    });
  }

  function changeRail(payment: PendingPayment, rail: Rail): void {
    setRailPendingId(payment.id);
    updateRail.mutate(
      {
        pendingPaymentId: payment.id,
        patch: { rail },
        idempotencyKey: intentKey(`rail:${payment.id}:${rail}`),
      },
      {
        onSuccess: () => {
          toast.success(`Payment method changed to ${railLabel(rail)}`);
        },
        onSettled: () => setRailPendingId(null),
      },
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Payments made"
        subtitle="Review payments waiting to be sent, then issue them. Issued and cancelled payments are under Status."
        actions={
          selectedPayments.length > 0 ? (
            <Button
              variant="primary"
              onClick={() => {
                setBatchIssueOpen(true);
              }}
            >
              Issue {selectedPayments.length} selected
            </Button>
          ) : undefined
        }
      />

      <FilterPanel activeCount={statusFilter === 'open' ? 0 : 1}>
        <Field className="w-44">
          <FieldLabel>Status</FieldLabel>
          <Select
            value={statusFilter}
            options={STATUS_OPTIONS}
            onValueChange={(value) => {
              setFilters({ status: value });
              setSelectedIds(new Set());
            }}
          />
        </Field>
      </FilterPanel>

      {list.isError && (
        <ErrorBanner
          error={list.error}
          onRetry={() => {
            void list.refetch();
          }}
        />
      )}

      {updateRail.isError && <ErrorBanner error={updateRail.error} />}

      <PendingPaymentsTable
        payments={payments}
        loading={list.isPending}
        selectedIds={selectedIds}
        railPendingId={railPendingId}
        disabled={false}
        onToggleSelect={toggleSelect}
        onChangeRail={changeRail}
        onIssue={setIssuing}
        onCancel={setCancelling}
      />

      {!list.isPending && !list.isError && payments.length === 0 && (
        <EmptyState
          title={
            statusFilter === 'open'
              ? 'No payments waiting'
              : statusFilter === 'all'
                ? 'No payments yet'
                : `No ${statusFilter} payments`
          }
          body={
            statusFilter === 'open'
              ? 'Payments you create from Pay bills wait here until you issue them.'
              : 'Payments you create from Pay bills show up here.'
          }
          action={
            <Link to="/pay-bills" className="font-medium text-accent-text hover:underline">
              Go to Pay bills
            </Link>
          }
          {...(statusFilter === 'issued' || statusFilter === 'cancelled'
            ? { filtered: { onClear: clearFilters } }
            : {})}
        />
      )}

      <IssueDialog
        payment={issuing}
        bankAccounts={bankAccounts}
        onOpenChange={(open) => {
          if (!open) setIssuing(null);
        }}
      />

      <CancelDialog
        payment={cancelling}
        onOpenChange={(open) => {
          if (!open) setCancelling(null);
        }}
      />

      <BatchIssueDialog
        payments={selectedPayments}
        bankAccounts={bankAccounts}
        open={batchIssueOpen}
        onOpenChange={(open) => {
          setBatchIssueOpen(open);
          if (!open) setSelectedIds(new Set());
        }}
      />
    </div>
  );
}
