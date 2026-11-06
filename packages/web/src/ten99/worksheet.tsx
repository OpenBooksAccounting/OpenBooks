import type { ReactElement } from 'react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import type { Ten99Run, Ten99WorksheetRow } from '@openbooks/shared-types';

import { newIdempotencyKey } from '../api';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
  Field,
  FieldLabel,
  MoneyInput,
  Pill,
  ResponsiveTable,
  formatMinorUnits,
  formatMoney,
  useToast,
} from '../components';
import { cx } from '../lib/cx';
import { TABLE_CLASSES, TD_CLASSES, TH_CLASSES } from '../screens/settings/section';
import { useCreateTen99Run, useTen99Worksheet } from './queries';
import { VendorTaxProfileDialog } from './vendor-tax-profile-dialog';

/**
 * The Worksheet tab of the 1099 Center (OB-228 Wave-1 Stream D).
 *
 * This is the human-review step D-228-3 is built around: the worksheet is cash actually
 * paid to each 1099-eligible vendor in the tax year (card and third-party payments
 * excluded server-side, D-228-4), with three flags per row — over threshold, has a TIN on
 * file, likely exempt as a corporation — and **nothing here generates a form on its own**.
 * "Generate 1099s" is a deliberate second step, gated on there being at least one
 * over-threshold vendor, so a run is never produced from an empty or stale worksheet.
 */
export function Ten99Worksheet({ taxYear }: { readonly taxYear: number }): ReactElement {
  const navigate = useNavigate();
  const [thresholdMinor, setThresholdMinor] = useState<string | null>(null);
  const [editingContactId, setEditingContactId] = useState<string | null>(null);
  const [editingContactName, setEditingContactName] = useState('');
  const [confirming, setConfirming] = useState(false);
  const toast = useToast();

  const worksheet = useTen99Worksheet(taxYear, thresholdMinor ?? undefined);
  const createRun = useCreateTen99Run();

  const rows = worksheet.data?.rows ?? [];
  const overThreshold = rows.filter((row) => row.meetsThreshold);
  const canGenerate = overThreshold.length > 0;

  function openProfile(row: Ten99WorksheetRow): void {
    setEditingContactId(row.contactId);
    setEditingContactName(row.contactName);
  }

  /** A run is immutable once generated, so it is confirmed first (DS-F3, P-19). */
  function generate(): Promise<unknown> {
    return new Promise<Ten99Run>((resolve, reject) => {
      createRun.mutate(
        {
          taxYear,
          ...(thresholdMinor === null ? {} : { thresholdMinor }),
          idempotencyKey: newIdempotencyKey(),
        },
        {
          onSuccess: (run) => {
            toast.success(
              `Generated ${String(run.forms.length)} ${run.forms.length === 1 ? 'form' : 'forms'}`,
            );
            void navigate(`/ten99/runs/${run.id}`);
            resolve(run);
          },
          onError: reject,
        },
      );
    });
  }

  const thresholdText =
    worksheet.data === undefined ? 'threshold' : formatMoney(worksheet.data.thresholdMinor);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-surface p-3">
        <Field className="w-40" hint={`Leave blank to use the standard ${thresholdText}.`}>
          <FieldLabel>Reporting threshold</FieldLabel>
          <MoneyInput
            value={thresholdMinor}
            placeholder={
              worksheet.data === undefined
                ? '0.00'
                : formatMinorUnits(worksheet.data.thresholdMinor)
            }
            onValueChange={setThresholdMinor}
          />
        </Field>

        <div className="flex-1" />

        <div className="flex flex-col items-end gap-1">
          <Button
            variant="primary"
            disabled={!canGenerate}
            onClick={() => {
              setConfirming(true);
            }}
          >
            Generate 1099s
          </Button>
          {overThreshold.length === 0 && worksheet.isSuccess && (
            <p className="text-sm text-text-muted">
              No vendor is over the reporting threshold yet.
            </p>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Generate 1099s for ${String(taxYear)}?`}
        consequence={`${String(overThreshold.length)} ${
          overThreshold.length === 1 ? 'vendor is' : 'vendors are'
        } over ${thresholdText}. The run can't be changed once it's generated.`}
        confirmLabel="Generate 1099s"
        onConfirm={generate}
      />

      <p className="max-w-prose text-base text-text-muted">
        These are cash payments to your vendors in {taxYear}; card and third-party payments are left
        out. <strong className="font-medium text-text">Generate 1099s</strong> turns this list into
        forms you can download. Nothing is sent to the IRS.
      </p>

      {worksheet.error != null && (
        <ErrorBanner error={worksheet.error} onRetry={() => void worksheet.refetch()} />
      )}

      {worksheet.isPending && <p className="text-text-subtle">Loading the worksheet…</p>}

      {worksheet.isSuccess && rows.length === 0 && (
        <EmptyState
          title={`No vendors to report for ${String(taxYear)}`}
          body="Vendors marked eligible for a 1099 and paid in cash appear here."
        />
      )}

      {worksheet.isSuccess && rows.length > 0 && (
        <ResponsiveTable aria-label="1099 worksheet">
          <table className={TABLE_CLASSES}>
            <caption className="sr-only">
              1099 worksheet for {taxYear}, one row per eligible vendor
            </caption>
            <thead>
              <tr>
                <th scope="col" className={TH_CLASSES}>
                  Vendor
                </th>
                <th scope="col" className={TH_CLASSES}>
                  Legal name
                </th>
                <th scope="col" className={TH_CLASSES}>
                  TIN
                </th>
                <th scope="col" className={cx(TH_CLASSES, 'text-right')}>
                  Paid
                </th>
                <th scope="col" className={TH_CLASSES}>
                  Review
                </th>
                <th scope="col" className={TH_CLASSES}>
                  <span className="sr-only">Edit profile</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <WorksheetRow key={row.contactId} row={row} onEdit={() => openProfile(row)} />
              ))}
            </tbody>
          </table>
        </ResponsiveTable>
      )}

      <VendorTaxProfileDialog
        contactId={editingContactId}
        contactName={editingContactName}
        onClose={() => {
          setEditingContactId(null);
        }}
      />
    </div>
  );
}

function WorksheetRow({
  row,
  onEdit,
}: {
  readonly row: Ten99WorksheetRow;
  readonly onEdit: () => void;
}): ReactElement {
  return (
    <tr>
      <td className={TD_CLASSES}>{row.contactName}</td>
      <td className={cx(TD_CLASSES, 'text-text-muted')}>{row.legalName}</td>
      <td className={cx(TD_CLASSES, 'whitespace-nowrap tabular-nums text-text-muted')}>
        {row.taxIdLast4 === null ? '—' : `••${row.taxIdLast4}`}
      </td>
      <td className={cx(TD_CLASSES, 'text-right font-mono tabular-nums')}>
        {formatMoney(row.paidMinor)}
      </td>
      <td className={TD_CLASSES}>
        <div className="flex flex-wrap gap-1">
          <Pill tone={row.meetsThreshold ? 'accent' : 'neutral'}>
            {row.meetsThreshold ? 'Over threshold' : 'Under threshold'}
          </Pill>
          <Pill tone={row.hasTaxId ? 'positive' : 'negative'}>
            {row.hasTaxId ? 'Has TIN' : 'No TIN'}
          </Pill>
          {row.likelyExempt && <Pill tone="muted">Likely exempt</Pill>}
        </div>
      </td>
      <td className={cx(TD_CLASSES, 'text-right')}>
        <Button size="sm" onClick={onEdit}>
          Edit profile
        </Button>
      </td>
    </tr>
  );
}
