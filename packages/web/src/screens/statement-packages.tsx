import type { ReactElement } from 'react';
import { useEffect, useRef, useState } from 'react';

import { newIdempotencyKey } from '../api';
import {
  Button,
  EmptyState,
  ErrorBanner,
  Field,
  FieldLabel,
  PageHeader,
  Pill,
  ResponsiveTable,
  Select,
  TextInput,
  useToast,
} from '../components';
import { cx } from '../lib/cx';
import { formatDateRange, formatTimestamp, todayLocal } from '../lib/dates';
import { DATE_PRESETS, presetRange } from './reports/filters';
import type { DatePreset } from './reports/filters';
import { useCreateStatementPackage, useStatementPackages } from './statement-packages/queries';
import type { ReportBasis, StatementPackage } from './statement-packages/queries';

/**
 * Statement packages (initiative P, OB-195; ROADMAP D-96…D-98) — a branded P&L / balance
 * sheet / cash flow bundle rendered to one PDF for a date range, so an accountant handing a
 * client a period's figures does not run three reports and stitch them by hand.
 *
 * ## What this screen is not
 *
 * It renders nothing itself. `POST /v1/statement-packages` runs the same three reports this
 * package's `reports.tsx` already runs and staples the result into a PDF server-side, so
 * this screen needs no basis logic, no dimension slicing, none of `reports/filters.ts` — it
 * collects a date range and an optional basis override and shows what has already been
 * rendered. `downloadUrl` is a short-lived signed URL minted fresh on every list read
 * (`statement-package.ts`'s own words), so the link on each row is only ever the one just
 * fetched — never cached across a remount the way the row's other fields safely are.
 */

const ORG_DEFAULT_BASIS = 'org-default';

const BASIS_OPTIONS = [
  { value: ORG_DEFAULT_BASIS, label: 'Organization default' },
  { value: 'accrual', label: 'Accrual' },
  { value: 'cash', label: 'Cash' },
];

function toBasis(value: string): ReportBasis | undefined {
  if (value === 'accrual') return 'accrual';
  return value === 'cash' ? 'cash' : undefined;
}

const PRESET_OPTIONS = DATE_PRESETS.map((preset) => ({ value: preset.id, label: preset.label }));

function isPreset(value: string): value is DatePreset {
  return DATE_PRESETS.some((preset) => preset.id === value);
}

export function StatementPackagesScreen(): ReactElement {
  const packages = useStatementPackages();
  const create = useCreateStatementPackage();

  const toast = useToast();
  // Opens on last month: a statement package is for a finished period, and an empty form
  // left the Generate button dead with no reason (B-24).
  const [initial] = useState(() => presetRange('last-month', todayLocal()));
  const [preset, setPreset] = useState<DatePreset>('last-month');
  const [periodStart, setPeriodStart] = useState(initial.from);
  const [periodEnd, setPeriodEnd] = useState(initial.to);
  const [newId, setNewId] = useState<string | null>(null);
  const [basis, setBasis] = useState(ORG_DEFAULT_BASIS);

  const canSubmit = periodStart !== '' && periodEnd !== '' && !create.isPending;

  function submit(): void {
    if (!canSubmit) return;
    const resolvedBasis = toBasis(basis);
    create.mutate(
      {
        periodStart,
        periodEnd,
        ...(resolvedBasis === undefined ? {} : { basis: resolvedBasis }),
        idempotencyKey: newIdempotencyKey(),
      },
      {
        onSuccess: (pkg) => {
          setNewId(pkg.id);
          toast.success(`Package ready for ${formatDateRange(pkg.periodStart, pkg.periodEnd)}`);
        },
      },
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Statement packages"
        subtitle="A branded PDF of your profit and loss, balance sheet and cash flow for a date range. Past packages stay here to re-download."
      />

      <div className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-surface p-3">
        <div className="flex flex-col gap-1">
          <span className="text-sm font-medium text-text">Period</span>
          <Select
            aria-label="Period"
            value={preset}
            options={PRESET_OPTIONS}
            disabled={create.isPending}
            onValueChange={(value) => {
              if (!isPreset(value)) return;
              setPreset(value);
              if (value !== 'custom') {
                const range = presetRange(value, todayLocal());
                setPeriodStart(range.from);
                setPeriodEnd(range.to);
              }
            }}
            className="w-44"
          />
        </div>

        <Field required className="w-44">
          <FieldLabel>Period start</FieldLabel>
          <TextInput
            type="date"
            value={periodStart}
            disabled={create.isPending}
            onChange={(event) => {
              setPreset('custom');
              setPeriodStart(event.target.value);
            }}
          />
        </Field>

        <Field required className="w-44">
          <FieldLabel>Period end</FieldLabel>
          <TextInput
            type="date"
            value={periodEnd}
            disabled={create.isPending}
            onChange={(event) => {
              setPreset('custom');
              setPeriodEnd(event.target.value);
            }}
          />
        </Field>

        <div className="flex flex-col gap-1">
          <span className="text-sm font-medium text-text">Basis</span>
          <Select
            aria-label="Basis"
            value={basis}
            options={BASIS_OPTIONS}
            disabled={create.isPending}
            onValueChange={setBasis}
            className="w-48"
          />
        </div>

        <Button
          variant="primary"
          className="ml-auto"
          loading={create.isPending}
          disabled={periodStart === '' || periodEnd === ''}
          onClick={submit}
        >
          Generate package
        </Button>
      </div>

      {create.isError && <ErrorBanner error={create.error} />}

      {packages.isError && (
        <ErrorBanner
          error={packages.error}
          onRetry={() => {
            void packages.refetch();
          }}
        />
      )}

      {packages.isPending && <p className="text-text-muted">Loading…</p>}

      {packages.isSuccess && packages.data.packages.length === 0 && (
        <EmptyState
          title="No packages yet"
          body="Pick a period above and generate your first package. It bundles your profit and loss, balance sheet and cash flow into one PDF."
        />
      )}

      {packages.isSuccess && packages.data.packages.length > 0 && (
        <ResponsiveTable>
          <table className="w-full border-collapse text-base">
            <caption className="sr-only">Rendered statement packages, newest first</caption>
            <thead>
              <tr className="border-b border-border text-left text-sm text-text-muted">
                <th scope="col" className="py-2 pr-3 font-medium">
                  Period
                </th>
                <th scope="col" className="py-2 pr-3 font-medium">
                  Basis
                </th>
                <th scope="col" className="py-2 pr-3 font-medium">
                  Rendered
                </th>
                <th scope="col" className="py-2 font-medium">
                  <span className="sr-only">Download</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {packages.data.packages.map((pkg) => (
                <PackageRow key={pkg.id} pkg={pkg} isNew={pkg.id === newId} />
              ))}
            </tbody>
          </table>
        </ResponsiveTable>
      )}
    </div>
  );
}

function PackageRow({
  pkg,
  isNew,
}: {
  readonly pkg: StatementPackage;
  readonly isNew: boolean;
}): ReactElement {
  const ref = useRef<HTMLTableRowElement>(null);
  useEffect(() => {
    if (isNew) ref.current?.scrollIntoView?.({ block: 'nearest' });
  }, [isNew]);

  return (
    <tr
      ref={ref}
      className={cx('border-b border-border align-top last:border-0', isNew && 'bg-surface-sunken')}
    >
      <td className="py-2 pr-3 text-sm whitespace-nowrap">
        {formatDateRange(pkg.periodStart, pkg.periodEnd)}
        {isNew && (
          <>
            {' '}
            <Pill tone="positive">New</Pill>
          </>
        )}
      </td>
      <td className="py-2 pr-3 text-sm text-text-muted">
        {pkg.basis === 'cash' ? 'Cash' : 'Accrual'}
      </td>
      <td className="py-2 pr-3 text-sm text-text-muted">
        <span>{formatTimestamp(pkg.createdAt)}</span>
        <span className="block text-sm text-text-subtle">
          {pkg.generatedByName ?? 'Former member'}
        </span>
      </td>
      <td className="py-2 text-right">
        <a
          href={pkg.downloadUrl}
          aria-label={`Download PDF for ${formatDateRange(pkg.periodStart, pkg.periodEnd)}`}
          target="_blank"
          rel="noreferrer"
          className={cx(
            'rounded-sm text-text underline-offset-2 hover:underline',
            'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus',
          )}
        >
          Download PDF
        </a>
      </td>
    </tr>
  );
}
