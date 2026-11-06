import type { ReactElement } from 'react';
import { useState } from 'react';

import { newIdempotencyKey } from '../api';
import {
  Button,
  Combobox,
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
  Field,
  FieldLabel,
  PageHeader,
  Pill,
  ResponsiveTable,
  TextInput,
  useToast,
} from '../components';
import type { PillTone } from '../components';
import { cx } from '../lib/cx';
import { formatDate, formatTimestamp, todayLocal } from '../lib/dates';
import { formatMoney } from '../money/format';
import { useCreateCustomerStatement, useCustomerStatements } from './customer-statements/queries';
import type { CustomerStatement } from './customer-statements/queries';
import { useSalesReferenceData } from './sales/queries';

/**
 * Customer statement of account (OB-220 part 1).
 *
 * ## What this screen is not
 *
 * A statement is the aging report (`money-in/aging.tsx`) scoped to one customer, rendered
 * to a branded PDF server-side and optionally emailed — `POST /v1/customer-statements`'s
 * own description. This screen therefore needs no aging logic of its own: it collects a
 * customer, an as-of date and an optional recipient, and shows what has already been
 * rendered, the same division `statement-packages.tsx` draws for the P&L/Balance
 * Sheet/Cash Flow bundle. `downloadUrl` is a short-lived signed URL minted fresh on every
 * list read, so — as that screen's own comment puts it — the link on each row is only ever
 * the one just fetched, never cached across a remount the way the row's other fields
 * safely are.
 */

const STATUS_TONE: Readonly<Record<CustomerStatement['status'], PillTone>> = {
  generated: 'neutral',
  sent: 'positive',
  failed: 'negative',
};

const STATUS_LABEL: Readonly<Record<CustomerStatement['status'], string>> = {
  generated: 'Generated',
  sent: 'Sent',
  failed: 'Failed',
};

const LINK_CLASSES = cx(
  'rounded-sm text-text underline-offset-2 hover:underline',
  'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus',
);

export function CustomerStatementsScreen(): ReactElement {
  const reference = useSalesReferenceData();
  const statements = useCustomerStatements();
  const create = useCreateCustomerStatement();

  const [contactId, setContactId] = useState<string | null>(null);
  const toast = useToast();
  const [asOf, setAsOf] = useState(todayLocal());
  const [recipientEmail, setRecipientEmail] = useState('');
  const [confirmingSend, setConfirmingSend] = useState(false);

  // Same filter `screens/sales.tsx`'s "New invoice" seeding applies: a statement is a
  // customer-facing document, so the picker offers only contacts flagged as customers.
  const customers = reference.data?.contacts.filter((contact) => contact.isCustomer) ?? [];
  const customerOptions = customers.map((contact) => ({
    value: contact.id,
    label: contact.displayName,
  }));

  const trimmedEmail = recipientEmail.trim();
  const referenceReady = reference.data !== null;
  const canSubmit = contactId !== null && asOf !== '' && referenceReady && !create.isPending;

  const customerName = customers.find((contact) => contact.id === contactId)?.displayName ?? '';

  async function generate(): Promise<void> {
    if (contactId === null) return;
    await create.mutateAsync({
      contactId,
      asOf,
      ...(trimmedEmail === '' ? {} : { delivery: { recipientEmail: trimmedEmail } }),
      idempotencyKey: newIdempotencyKey(),
    });
    toast.success(
      trimmedEmail === ''
        ? `Statement for ${customerName} generated`
        : `Statement for ${customerName} emailed to ${trimmedEmail}`,
    );
    setRecipientEmail('');
  }

  function submit(): void {
    if (!canSubmit) return;
    // Emailing a customer cannot be taken back, so it asks first (DS-F3); a download-only
    // statement sends nothing and does not.
    if (trimmedEmail !== '') {
      setConfirmingSend(true);
      return;
    }
    // The failure renders in the banner below; nothing more to do with the rejection.
    generate().catch(() => undefined);
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Customer statements"
        subtitle="A PDF of what one customer owes. Download it or email it."
      />

      <div className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-surface p-3">
        <Field className="w-64" required>
          <FieldLabel>Customer</FieldLabel>
          <Combobox
            value={contactId}
            options={customerOptions}
            placeholder="Choose a customer…"
            emptyMessage="No customers yet."
            disabled={create.isPending || !referenceReady}
            onValueChange={setContactId}
          />
        </Field>

        <Field className="w-40" required>
          <FieldLabel>As of</FieldLabel>
          <TextInput
            type="date"
            value={asOf}
            disabled={create.isPending}
            onChange={(event) => {
              setAsOf(event.target.value);
            }}
          />
        </Field>

        <Field className="w-64" hint="Leave blank to download only.">
          <FieldLabel>Email to</FieldLabel>
          <TextInput
            type="email"
            value={recipientEmail}
            placeholder="customer@example.com"
            disabled={create.isPending}
            onChange={(event) => {
              setRecipientEmail(event.target.value);
            }}
          />
        </Field>

        <Button
          variant="primary"
          className="ml-auto"
          loading={create.isPending}
          disabled={!canSubmit}
          onClick={submit}
        >
          {trimmedEmail === '' ? 'Generate' : 'Generate and email'}
        </Button>
      </div>

      <ConfirmDialog
        open={confirmingSend}
        onOpenChange={setConfirmingSend}
        title="Email this statement?"
        consequence={`${customerName} will receive their statement as of ${formatDate(asOf)} at ${trimmedEmail}.`}
        confirmLabel="Email statement"
        onConfirm={generate}
      />

      {create.isError && !confirmingSend && <ErrorBanner error={create.error} />}

      {reference.error !== null && (
        <ErrorBanner
          error={reference.error}
          onRetry={() => {
            reference.refetch();
          }}
        />
      )}

      {statements.isError && (
        <ErrorBanner
          error={statements.error}
          onRetry={() => {
            void statements.refetch();
          }}
        />
      )}

      {statements.isPending && <p className="text-text-muted">Loading…</p>}

      {statements.isSuccess && statements.data.statements.length === 0 && (
        <EmptyState
          title="No statements yet"
          body="Choose a customer and a date above, then generate a statement of what they owe."
        />
      )}

      {statements.isSuccess && statements.data.statements.length > 0 && (
        <ResponsiveTable>
          <table className="w-full border-collapse text-base">
            <caption className="sr-only">Customer statements, newest first</caption>
            <thead>
              <tr className="border-b border-border text-left text-sm text-text-muted">
                <th scope="col" className="py-2 pr-3 font-medium">
                  Customer
                </th>
                <th scope="col" className="py-2 pr-3 font-medium">
                  As of
                </th>
                <th scope="col" className="py-2 pr-3 font-medium">
                  Status
                </th>
                <th scope="col" className="py-2 pr-3 text-right font-medium">
                  Balance due
                </th>
                <th scope="col" className="py-2 pr-3 font-medium">
                  Generated by
                </th>
                <th scope="col" className="py-2 font-medium">
                  <span className="sr-only">Download</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {statements.data.statements.map((statement) => (
                <StatementRow key={statement.id} statement={statement} />
              ))}
            </tbody>
          </table>
        </ResponsiveTable>
      )}
    </div>
  );
}

function StatementRow({ statement }: { readonly statement: CustomerStatement }): ReactElement {
  return (
    <tr className="border-b border-border align-top last:border-0">
      <td className="py-2 pr-3 text-sm text-text">{statement.contactName}</td>
      <td className="py-2 pr-3 text-sm whitespace-nowrap tabular-nums">
        {formatDate(statement.asOf)}
      </td>
      <td className="py-2 pr-3">
        <Pill tone={STATUS_TONE[statement.status]}>{STATUS_LABEL[statement.status]}</Pill>
      </td>
      <td className="py-2 pr-3 text-right font-mono text-sm tabular-nums text-text">
        {formatMoney(statement.closingBalanceMinor)}
      </td>
      <td className="py-2 pr-3 text-sm text-text-muted">
        <span>{formatTimestamp(statement.createdAt)}</span>
        <span className="block text-sm text-text-subtle">
          {statement.generatedByName ?? 'A user no longer in this organization'}
        </span>
      </td>
      <td className="py-2 text-right">
        <div className="flex flex-col items-end gap-1">
          <a href={statement.downloadUrl} target="_blank" rel="noreferrer" className={LINK_CLASSES}>
            Download PDF
          </a>
          {statement.publicUrl !== null && (
            <a href={statement.publicUrl} target="_blank" rel="noreferrer" className={LINK_CLASSES}>
              Customer link
            </a>
          )}
        </div>
      </td>
    </tr>
  );
}
