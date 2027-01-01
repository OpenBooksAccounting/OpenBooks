import type { ReactElement } from 'react';
import { useNavigate } from 'react-router-dom';

import { useCan } from '../../auth/use-can';
import { Button, ErrorBanner, Field, FieldLabel, FilterPanel, Select } from '../../components';
import type { SelectOption } from '../../components';
import { todayLocal } from '../../lib/dates';
import { documentRoute } from '../../lib/routes';
import { useUrlFilters } from '../../lib/use-url-filters';
import { STATUS_LABELS } from './ap-document';
import { BillsPageHeader } from './page-header';
import { useEmployees, useReferenceData, useVendorCredits } from './queries';
import type { DocumentStatus } from './queries';
import { VendorCreditList } from './vendor-credit-list';

/**
 * What vendors owe back. A credit is a document in its own right rather than a negative bill
 * (D-39), with its own number series (D-36), so it has a tab and not a row among the bills.
 */
const FILTER_DEFAULTS = { vendor: '', status: '' };

const STATUSES: readonly DocumentStatus[] = ['draft', 'approved', 'part_paid', 'paid', 'void'];

const STATUS_OPTIONS: readonly SelectOption[] = [
  { value: 'all', label: 'Any status' },
  ...STATUSES.map((status) => ({ value: status, label: STATUS_LABELS[status] })),
];

export function VendorCreditsTab(): ReactElement {
  const navigate = useNavigate();
  const can = useCan();
  const [params, setParams] = useUrlFilters(FILTER_DEFAULTS);
  const contactId = params.vendor === '' ? null : params.vendor;
  const status = STATUSES.find((entry) => entry === params.status) ?? null;

  const reference = useReferenceData();
  const credits = useVendorCredits(contactId, status);
  const employeesById = useEmployees(
    credits.items.some(
      (item) => reference.data !== null && !reference.data.vendorsById.has(item.contactId),
    ),
  );
  const activeCount = (contactId === null ? 0 : 1) + (status === null ? 0 : 1);

  return (
    <div className="flex flex-col gap-6">
      <BillsPageHeader
        tab="credits"
        {...(can('vendor_credits.write')
          ? {
              actions: (
                <Button
                  variant="primary"
                  onClick={() => void navigate(documentRoute('vendor_credit', 'new'))}
                >
                  New vendor credit
                </Button>
              ),
            }
          : {})}
      />
      <p className="max-w-prose text-base text-text-muted">
        Credits your vendors have given you. When you pay that vendor, you can take the credit off
        the payment.
      </p>

      {reference.error != null && (
        <ErrorBanner error={reference.error} onRetry={reference.refetch} />
      )}

      <FilterPanel activeCount={activeCount}>
        <Field className="w-64 max-w-full">
          <FieldLabel>Vendor</FieldLabel>
          <Select
            value={contactId ?? 'all'}
            options={[
              { value: 'all', label: 'Any vendor' },
              ...(reference.data?.vendors ?? []).map((vendor) => ({
                value: vendor.id,
                label: vendor.displayName,
              })),
            ]}
            onValueChange={(value) => {
              setParams({ vendor: value === 'all' ? '' : value });
            }}
          />
        </Field>
        <Field className="w-40 max-w-full">
          <FieldLabel>Status</FieldLabel>
          <Select
            value={status ?? 'all'}
            options={STATUS_OPTIONS}
            onValueChange={(value) => {
              setParams({ status: value === 'all' ? '' : value });
            }}
          />
        </Field>
      </FilterPanel>

      {credits.error != null ? (
        <ErrorBanner error={credits.error} onRetry={credits.refetch} />
      ) : credits.isPending || reference.data === null ? (
        <p className="text-text-subtle">Loading vendor credits…</p>
      ) : (
        <VendorCreditList
          items={credits.items}
          vendorNameOf={(id) =>
            reference.data?.vendorsById.get(id)?.displayName ??
            employeesById?.get(id)?.displayName ??
            'Unknown vendor'
          }
          asOf={todayLocal()}
          truncated={credits.truncated}
          filtered={
            activeCount > 0
              ? {
                  onClear: () => {
                    setParams({ vendor: '', status: '' });
                  },
                }
              : undefined
          }
        />
      )}
    </div>
  );
}
