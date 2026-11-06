import type { ChangeEvent, ReactElement } from 'react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

import { newIdempotencyKey } from '../../api';
import {
  Button,
  ConfirmDialog,
  ErrorBanner,
  Field,
  FieldLabel,
  PageHeader,
  TextInput,
  formatMoney,
  useToast,
} from '../../components';
import { cx } from '../../lib/cx';
import { formatDate, todayLocal } from '../../lib/dates';
import { QuickBooksImportPreview } from './preview';
import type {
  QuickBooksImportPreview as QuickBooksImportPreviewData,
  QuickBooksImportRequest,
  QuickBooksImportResult,
} from './queries';
import { useImportQuickBooks, usePreviewQuickBooksImport } from './queries';

/**
 * Import a QuickBooks cutover (Phase 3, the launch gate; ROADMAP D-33, the QuickBooks
 * migration format seam pinned in `packages/shared-types/src/imports/quickbooks.ts`).
 *
 * ## The shape of the task
 *
 * A one-time cutover, not a sync: a chart of accounts, optional customer and vendor lists,
 * and an optional opening trial balance, brought across as a single atomic commit. Every
 * file is CSV, which is text — read client-side with `FileReader.readAsText`, exactly as
 * `bank-import` reads its file — and sent as a string in the JSON body, so there is no
 * multipart. Modelled closely on that screen: preview first (writes nothing), then import
 * (all-or-nothing), with `ErrorBanner` for whatever either call refuses.
 *
 * ## Preview, then import — no poll
 *
 * Unlike the bank statement import, applying a chart plus contacts plus one journal is
 * already small, bounded and synchronous server-side (the module header in
 * `packages/shared-types/src/imports/quickbooks.ts`), so there is no queued handle and no
 * `ImportProgress`-style poll here — `useImportQuickBooks` resolves with the finished
 * `QuickBooksImportResult` directly.
 *
 * ## What blocks Import
 *
 * A successful preview is necessary but not sufficient. Three things the commit itself would
 * refuse are surfaced here first, so Import stays disabled and says why rather than letting
 * the user discover them from a failed commit: an account or contact code already in use, a
 * trial-balance line naming an account the chart file does not have, and an unbalanced trial
 * balance. Row-level `issues` do not block — a bad customer row is simply skipped, not fatal
 * to the cutover.
 */
export function QuickBooksImportScreen(): ReactElement {
  const [asOfDate, setAsOfDate] = useState<string>(() => todayLocal());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const toast = useToast();
  const [accounts, setAccounts] = useState<FileState | null>(null);
  const [customers, setCustomers] = useState<FileState | null>(null);
  const [vendors, setVendors] = useState<FileState | null>(null);
  const [trialBalance, setTrialBalance] = useState<FileState | null>(null);

  const previewMutation = usePreviewQuickBooksImport();
  const importMutation = useImportQuickBooks();

  const preview = previewMutation.data ?? null;
  const result = importMutation.data ?? null;

  const request = useMemo<QuickBooksImportRequest | null>(() => {
    if (accounts === null || asOfDate === '') return null;
    return {
      asOfDate,
      accounts: accounts.content,
      ...(customers === null ? {} : { customers: customers.content }),
      ...(vendors === null ? {} : { vendors: vendors.content }),
      ...(trialBalance === null ? {} : { trialBalance: trialBalance.content }),
    };
  }, [asOfDate, accounts, customers, vendors, trialBalance]);

  function resetDownstream(): void {
    previewMutation.reset();
    importMutation.reset();
  }

  function readFile(
    onLoaded: (state: FileState) => void,
  ): (event: ChangeEvent<HTMLInputElement>) => void {
    return (event: ChangeEvent<HTMLInputElement>): void => {
      const file = event.target.files?.[0];
      if (file === undefined) return;
      const reader = new FileReader();
      reader.onload = () => {
        onLoaded({
          filename: file.name,
          content: typeof reader.result === 'string' ? reader.result : '',
        });
        resetDownstream();
      };
      // Text, never binary: a QuickBooks list export is CSV and the wire body is a string
      // (the module header's reasoning, mirroring `bank-import.tsx`'s `onFile`).
      reader.readAsText(file);
    };
  }

  function runPreview(): void {
    if (request === null) return;
    previewMutation.mutate({ ...request, idempotencyKey: newIdempotencyKey() });
  }

  async function runImport(): Promise<void> {
    if (request === null) return;
    // The ConfirmDialog owns the pending and error states, so this must reject.
    await importMutation.mutateAsync({ ...request, idempotencyKey: newIdempotencyKey() });
    toast.success('Import complete');
  }

  function startOver(): void {
    setAccounts(null);
    setCustomers(null);
    setVendors(null);
    setTrialBalance(null);
    resetDownstream();
  }

  const blockers = preview === null ? [] : blockingProblems(preview);
  const canPreview = request !== null;
  const canImport = preview !== null && blockers.length === 0 && request !== null;

  return (
    <div className="flex max-w-content flex-col gap-6">
      <PageHeader
        title="Import from QuickBooks"
        subtitle="Bring your accounts, customers, vendors and opening balances across once. History stays in QuickBooks."
      />

      {result === null && (
        <>
          <div className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-3">
            <FileInput
              required
              label="Chart of accounts"
              hint="Name and Type. Number and Description are optional."
              file={accounts}
              onFile={readFile(setAccounts)}
            />
            <FileInput
              label="Customers"
              hint="Name, plus optional Number, Email and Phone."
              file={customers}
              onFile={readFile(setCustomers)}
            />
            <FileInput
              label="Vendors"
              hint="Same columns as customers."
              file={vendors}
              onFile={readFile(setVendors)}
            />
            <FileInput
              label="Trial balance"
              hint="Account, Debit and Credit. Posted as the opening journal."
              file={trialBalance}
              onFile={readFile(setTrialBalance)}
            />

            <Field className="w-48" hint="The opening journal's entry date.">
              <FieldLabel>As of date</FieldLabel>
              <TextInput
                type="date"
                value={asOfDate}
                onChange={(event) => {
                  setAsOfDate(event.target.value);
                  resetDownstream();
                }}
              />
            </Field>
          </div>

          <div className="flex gap-2">
            {/* One primary per view (DS-A1): Preview until there is one, then Import. */}
            <Button
              variant={preview === null ? 'primary' : 'secondary'}
              loading={previewMutation.isPending}
              disabled={!canPreview}
              onClick={runPreview}
            >
              Preview
            </Button>
            <Button
              variant={preview === null ? 'secondary' : 'primary'}
              disabled={!canImport}
              onClick={() => {
                setConfirmOpen(true);
              }}
            >
              Import
            </Button>
          </div>

          {blockers.length > 0 && (
            <ul
              role="alert"
              className="flex flex-col gap-1 rounded-lg border border-danger-border bg-danger-soft p-3 text-sm text-danger-text"
            >
              {blockers.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          )}

          {previewMutation.isError && (
            <ErrorBanner error={previewMutation.error} onRetry={runPreview} />
          )}

          {preview !== null && <QuickBooksImportPreview preview={preview} />}

          <ConfirmDialog
            open={confirmOpen}
            onOpenChange={setConfirmOpen}
            title="Import from QuickBooks?"
            consequence={preview === null ? '' : describeImport(preview, asOfDate)}
            confirmLabel="Import"
            onConfirm={runImport}
          />
        </>
      )}

      {result !== null && <ImportSummary result={result} onImportAnother={startOver} />}
    </div>
  );
}

interface FileState {
  readonly filename: string;
  readonly content: string;
}

/** What Import would create, in one sentence (DS-F3). */
function describeImport(preview: QuickBooksImportPreviewData, asOfDate: string): string {
  const parts = [
    `${preview.accounts.toCreate} account${preview.accounts.toCreate === 1 ? '' : 's'}`,
  ];
  if (preview.contacts.customers > 0) {
    parts.push(
      `${preview.contacts.customers} customer${preview.contacts.customers === 1 ? '' : 's'}`,
    );
  }
  if (preview.contacts.vendors > 0) {
    parts.push(`${preview.contacts.vendors} vendor${preview.contacts.vendors === 1 ? '' : 's'}`);
  }
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0];
  const opening =
    preview.openingBalance === null
      ? ''
      : ` and post an opening balance of ${formatMoney(preview.openingBalance.totalDebits)} dated ${formatDate(asOfDate)}`;
  return `This creates ${list ?? ''}${opening}. It cannot be undone from here.`;
}

function FileInput({
  label,
  hint,
  file,
  onFile,
  required = false,
}: {
  readonly required?: boolean;
  readonly label: string;
  readonly hint: string;
  readonly file: FileState | null;
  readonly onFile: (event: ChangeEvent<HTMLInputElement>) => void;
}): ReactElement {
  return (
    <div className="flex flex-wrap items-end gap-3">
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium text-text">
          {label}
          {required && <span aria-hidden="true"> *</span>}
        </span>
        <input
          type="file"
          aria-label={label}
          required={required}
          accept=".csv,text/csv"
          onChange={onFile}
          className={cx(
            'block text-sm text-text-muted',
            'file:mr-3 file:rounded-md file:border file:border-border file:bg-surface',
            'file:px-3 file:py-1.5 file:text-text hover:file:bg-surface-hover',
          )}
        />
        <span className="text-sm text-text-subtle">{hint}</span>
      </label>

      {file !== null && <p className="text-sm text-text-subtle">{file.filename}</p>}
    </div>
  );
}

/**
 * The reasons Import stays disabled after a successful preview — everything the commit would
 * itself refuse (the screen header's reasoning). Row-level `issues` are deliberately excluded:
 * those rows are skipped, not blocking.
 */
function blockingProblems(preview: QuickBooksImportPreviewData): readonly string[] {
  const problems: string[] = [];

  if (preview.accounts.conflicts.length > 0) {
    problems.push(
      `${preview.accounts.conflicts.length} account code${
        preview.accounts.conflicts.length === 1 ? '' : 's'
      } already in use: ${preview.accounts.conflicts.join(', ')}.`,
    );
  }
  if (preview.contacts.conflicts.length > 0) {
    problems.push(
      `${preview.contacts.conflicts.length} contact code${
        preview.contacts.conflicts.length === 1 ? '' : 's'
      } already in use: ${preview.contacts.conflicts.join(', ')}.`,
    );
  }
  if (preview.openingBalance !== null) {
    if (!preview.openingBalance.balanced) {
      problems.push('The trial balance does not balance.');
    }
    if (preview.openingBalance.unmatchedAccounts.length > 0) {
      problems.push(
        `${preview.openingBalance.unmatchedAccounts.length} trial-balance line${
          preview.openingBalance.unmatchedAccounts.length === 1 ? '' : 's'
        } name an account the chart does not have: ` +
          `${preview.openingBalance.unmatchedAccounts.join(', ')}.`,
      );
    }
  }

  return problems;
}

function ImportSummary({
  result,
  onImportAnother,
}: {
  readonly result: QuickBooksImportResult;
  readonly onImportAnother: () => void;
}): ReactElement {
  return (
    <div
      role="status"
      className="flex flex-col gap-3 rounded-lg border border-success-border bg-success-soft p-4"
    >
      <p className="text-sm font-semibold text-success-text">Import complete.</p>
      <ul className="text-sm text-text">
        <li>
          {result.accountsCreated} account{result.accountsCreated === 1 ? '' : 's'} created
        </li>
        <li>
          {result.customersCreated} customer{result.customersCreated === 1 ? '' : 's'} created
        </li>
        <li>
          {result.vendorsCreated} vendor{result.vendorsCreated === 1 ? '' : 's'} created
        </li>
        {result.openingJournalId !== null && <li>Opening journal posted</li>}
      </ul>
      <div className="flex flex-wrap gap-3 text-sm">
        <Link to="/accounts" className="font-medium text-accent-text hover:underline">
          View the chart of accounts
        </Link>
        <Link to="/reports" className="font-medium text-accent-text hover:underline">
          View reports
        </Link>
      </div>
      <div>
        <Button onClick={onImportAnother}>Import another</Button>
      </div>
    </div>
  );
}
