import { useQueryClient } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { useMemo, useState } from 'react';

import { presentApiError } from '../../api';
import {
  ActionMenu,
  Button,
  Combobox,
  ConfirmDialog,
  ErrorBanner,
  Field,
  FieldLabel,
  ResponsiveTable,
  TextInput,
  formatMoney,
  useToast,
} from '../../components';
import type { ComboboxOption } from '../../components';
import { cx } from '../../lib/cx';
import { todayLocal } from '../../lib/dates';
import { useIsCompact } from '../../lib/use-viewport';
import { ContactFormDialog } from '../contacts/contact-form';
import { CatalogItemDialog } from '../settings/catalog-item-dialog';
import { useCatalogItemChoices } from '../settings/catalog-queries';
import { EstimateHeader } from './estimate-header';
import { blankLine, lineIsComplete, stateFromEstimate, toUpdateRequest } from './estimate-state';
import type { EstimateFormState, EstimateLineDraft } from './estimate-state';
import { LineCard, LineRow, applyCatalogItem } from './line-row';
import {
  CONTACTS_QUERY_KEY,
  useApproveEstimate,
  useDiscardEstimate,
  useIntentKey,
  useUpdateEstimate,
} from './queries';
import type { Estimate, EstimateReferenceData } from './queries';

/**
 * The draft editor, as a routed page (estimates redesign) — `sales/document-editor.tsx`'s
 * shape for a non-posting document.
 *
 * ## Always a saved draft, never a create branch
 *
 * `estimates.tsx` pre-creates an empty draft and navigates here with its id, so `estimate`
 * is always a real, saved `Estimate` and the only mutation that saves fields is
 * `useUpdateEstimate`.
 *
 * ## One primary, and it only approves (DS-A1, DS-A2)
 *
 * The header offers Save draft (secondary) and **Approve** (primary); Discard lives in the
 * More menu and opens a danger `ConfirmDialog` (DS-A3). Approve is a `ConfirmDialog` too
 * (DS-F3): it saves first when there are unsaved edits — it approves what the *server* holds
 * — then approves, and a refusal from either stays inside the dialog (DS-F4). Sending is a
 * separate step on the detail page the approval lands on; the button no longer claims to do
 * both.
 *
 * ## Totals stay server-computed
 *
 * An estimate line carries no tax rate and `taxMode` never varies (`estimate-state.ts`), and
 * the server is the only arithmetic (D-35), so totals refresh on save rather than live; the
 * card says so while there are unsaved edits.
 */
export interface EstimateEditorProps {
  /** Always a saved draft — see the file header for why there is no create branch here. */
  readonly estimate: Estimate;
  readonly reference: EstimateReferenceData;
  readonly onApproved: (estimate: Estimate) => void;
  readonly onDiscarded: () => void;
}

export function EstimateEditor({
  estimate,
  reference,
  onApproved,
  onDiscarded,
}: EstimateEditorProps): ReactElement {
  const queryClient = useQueryClient();
  const isCompact = useIsCompact();
  const toast = useToast();
  const asOf = todayLocal();

  const [state, setState] = useState<EstimateFormState>(() => stateFromEstimate(estimate));
  const [saved, setSaved] = useState<Estimate>(estimate);
  const [dirty, setDirty] = useState(false);
  const [confirming, setConfirming] = useState<'approve' | 'discard' | null>(null);
  const [newCustomerName, setNewCustomerName] = useState<string | null>(null);
  /**
   * The line that opened the inline "Create item" dialog, and the description it had
   * typed — held so the created item can be applied back to that line (D-CAT-2).
   */
  const [creatingItemFor, setCreatingItemFor] = useState<{ key: string; typed: string } | null>(
    null,
  );

  // An estimate seeds from the sales catalog; its picker suggests only active sales items.
  const catalogItems = useCatalogItemChoices('sales');

  const update = useUpdateEstimate();
  const approve = useApproveEstimate();
  const discard = useDiscardEstimate();
  const intentKey = useIntentKey();

  const busy = update.isPending || approve.isPending || discard.isPending;

  /**
   * The last Save refusal, held rather than derived from the mutation: only the most recent
   * attempt is the one the user is looking at. Approve and Discard failures render inside
   * their own `ConfirmDialog`, so they never reach this banner.
   */
  const [failure, setFailure] = useState<unknown>(null);
  const presented = failure === null ? null : presentApiError(failure);
  const fieldErrors = presented?.fieldErrors ?? {};

  function edit(next: EstimateFormState): void {
    setState(next);
    setDirty(true);
  }

  function editLine(line: EstimateLineDraft): void {
    edit({
      ...state,
      lines: state.lines.map((existing) => (existing.key === line.key ? line : existing)),
    });
  }

  const customerOptions = useMemo<ComboboxOption[]>(
    () =>
      reference.customers.map((contact) => ({
        value: contact.id,
        label: contact.displayName,
        ...(contact.code === null ? {} : { detail: contact.code }),
        // Archived contacts are listed and disabled rather than omitted, so a draft that
        // already names one still shows which customer it is for.
        disabled: !contact.isActive && contact.id !== state.contactId,
      })),
    [reference.customers, state.contactId],
  );

  const accountOptions = useMemo<ComboboxOption[]>(
    () =>
      reference.accounts.map((account) => ({
        value: account.id,
        label: account.name,
        detail: account.code,
        disabled: !account.isActive,
      })),
    [reference.accounts],
  );

  const linesComplete = state.lines.length > 0 && state.lines.every(lineIsComplete);
  const customerName = reference.contactsById.get(saved.contactId)?.displayName ?? 'this customer';

  async function persist(): Promise<Estimate> {
    const patch = toUpdateRequest(state);
    const result = await update.mutateAsync({
      estimateId: estimate.id,
      patch,
      // Minted per save and never held against the estimate, so the *same* key with edited
      // content is an `idempotency_key_conflict` rather than a silent replay.
      idempotencyKey: intentKey(`update:${estimate.id}:${JSON.stringify(patch)}`),
    });
    // Re-read from the response rather than keeping the local copy — this is where the
    // server's own recompute of every line's figures arrives.
    setState(stateFromEstimate(result));
    setSaved(result);
    setDirty(false);
    return result;
  }

  async function handleSave(): Promise<void> {
    setFailure(null);
    try {
      await persist();
      toast.success('Draft saved');
    } catch (error) {
      setFailure(error);
    }
  }

  /** Throws on refusal so the `ConfirmDialog` keeps itself open and shows the error. */
  async function handleApprove(): Promise<void> {
    // Approve saves first: it approves what the *server* holds, and an editor that let it
    // run against a stale stored draft would number a version the user cannot see.
    if (dirty) await persist();
    const approved = await approve.mutateAsync({
      estimateId: estimate.id,
      idempotencyKey: intentKey(`approve:${estimate.id}`),
    });
    toast.success('Estimate approved');
    onApproved(approved);
  }

  async function handleDiscard(): Promise<void> {
    await discard.mutateAsync({
      estimateId: estimate.id,
      idempotencyKey: intentKey(`discard:${estimate.id}`),
    });
    toast.success('Draft discarded');
    onDiscarded();
  }

  /**
   * Built once and handed to `EstimateHeader`; on compact the `DocumentHeader` pins these to
   * the bottom bar, so there is no second copy to keep in step.
   */
  const actions = (
    <>
      <ActionMenu
        items={[
          {
            label: 'Discard draft',
            tone: 'danger',
            disabled: busy,
            onSelect: () => setConfirming('discard'),
          },
        ]}
      />
      <Button
        loading={update.isPending}
        disabled={busy || !dirty}
        onClick={() => {
          void handleSave();
        }}
      >
        {isCompact ? 'Save as draft' : 'Save draft'}
      </Button>
      <Button variant="primary" disabled={busy} onClick={() => setConfirming('approve')}>
        Approve
      </Button>
    </>
  );

  const memoField = (
    <Field className="w-full max-w-prose" error={fieldErrors['memo']}>
      <FieldLabel>Notes and terms</FieldLabel>
      <textarea
        className="min-h-24 w-full resize-y rounded-md border border-control bg-surface px-3 py-2 text-base text-text placeholder:text-text-subtle focus:outline-none focus:ring-2 focus:ring-accent"
        aria-label="Notes and terms"
        value={state.memo}
        disabled={busy}
        onChange={(event) => {
          edit({ ...state, memo: event.target.value });
        }}
      />
    </Field>
  );

  const customerField = (
    <Field required className="min-w-64 flex-1" error={fieldErrors['contactId']}>
      <FieldLabel>Customer</FieldLabel>
      <Combobox
        options={customerOptions}
        value={state.contactId}
        disabled={busy}
        placeholder="Search customers…"
        emptyMessage="No customers yet."
        onValueChange={(value) => {
          edit({ ...state, contactId: value });
        }}
        onCreate={{
          label: (q) => (q.trim() === '' ? 'New customer' : `Create "${q.trim()}"`),
          onSelect: (q) => {
            setNewCustomerName(q.trim());
          },
        }}
      />
    </Field>
  );

  const issueDateField = (
    <Field required className="w-44" error={fieldErrors['issueDate']}>
      <FieldLabel>Issue date</FieldLabel>
      <TextInput
        type="date"
        value={state.issueDate}
        disabled={busy}
        onChange={(event) => {
          edit({ ...state, issueDate: event.target.value });
        }}
      />
    </Field>
  );

  const expiryDateField = (
    <Field className="w-44" error={fieldErrors['expiryDate']} hint="Shown on the estimate.">
      <FieldLabel>Expiry date</FieldLabel>
      <TextInput
        type="date"
        value={state.expiryDate}
        disabled={busy}
        onChange={(event) => {
          edit({ ...state, expiryDate: event.target.value });
        }}
      />
    </Field>
  );

  const referenceField = (
    <Field className="w-56" error={fieldErrors['reference']}>
      <FieldLabel>Reference</FieldLabel>
      <TextInput
        value={state.reference}
        disabled={busy}
        onChange={(event) => {
          edit({ ...state, reference: event.target.value });
        }}
      />
    </Field>
  );

  const lineHint =
    state.lines.length === 0 ? (
      <span className="text-sm text-text-muted">Add at least one line to approve.</span>
    ) : (
      !linesComplete && (
        <span className="text-sm text-text-muted">
          Every line needs a quantity, a unit price and an account.
        </span>
      )
    );

  return (
    <section className="flex flex-col gap-4" aria-label="Estimate draft">
      <EstimateHeader
        document={saved}
        asOf={asOf}
        customerName={customerName === 'this customer' ? undefined : customerName}
        actions={actions}
      />

      <p className="text-sm text-text-muted">{dirty ? 'Unsaved changes' : 'All changes saved'}</p>

      {presented !== null && <ErrorBanner error={failure} />}

      {isCompact ? (
        <>
          <div className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4">
            {customerField}
            <div className="flex gap-3">
              {issueDateField}
              {expiryDateField}
            </div>
            {referenceField}
          </div>

          <ul aria-label="Estimate lines" className="flex flex-col gap-3">
            {state.lines.map((line, index) => (
              <LineCard
                key={line.key}
                line={line}
                index={index}
                accountOptions={accountOptions}
                catalogItems={catalogItems.data ?? []}
                fieldErrors={fieldErrors}
                disabled={busy}
                onChange={editLine}
                onCreateItem={(typed) => {
                  setCreatingItemFor({ key: line.key, typed });
                }}
                onRemove={() => {
                  edit({ ...state, lines: state.lines.filter((it) => it.key !== line.key) });
                }}
              />
            ))}
          </ul>

          <div className="flex items-center gap-3">
            <Button
              disabled={busy}
              onClick={() => {
                edit({ ...state, lines: [...state.lines, blankLine()] });
              }}
            >
              Add line
            </Button>
            {lineHint}
          </div>

          {memoField}

          <EstimateTotalsCard estimate={saved} dirty={dirty} />
        </>
      ) : (
        <>
          <div className="flex flex-wrap gap-4 rounded-lg border border-border bg-surface p-4">
            {customerField}
            {issueDateField}
            {expiryDateField}
            {referenceField}
          </div>

          <ResponsiveTable>
            <table className="w-full border-collapse">
              <caption className="sr-only">Estimate lines</caption>
              <thead>
                <tr className="text-left text-xs text-text-subtle">
                  <th scope="col" className="p-1 font-medium">
                    Description
                  </th>
                  <th scope="col" className="p-1 text-right font-medium">
                    Qty
                  </th>
                  <th scope="col" className="p-1 text-right font-medium">
                    Unit price
                  </th>
                  <th scope="col" className="p-1 font-medium">
                    Account
                  </th>
                  <th scope="col" className="p-1 font-medium">
                    <span className="sr-only">Remove</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {state.lines.map((line, index) => (
                  <LineRow
                    key={line.key}
                    line={line}
                    index={index}
                    accountOptions={accountOptions}
                    catalogItems={catalogItems.data ?? []}
                    fieldErrors={fieldErrors}
                    disabled={busy}
                    onChange={editLine}
                    onCreateItem={(typed) => {
                      setCreatingItemFor({ key: line.key, typed });
                    }}
                    onRemove={() => {
                      edit({ ...state, lines: state.lines.filter((it) => it.key !== line.key) });
                    }}
                  />
                ))}
              </tbody>
            </table>
          </ResponsiveTable>

          <div className="flex items-center gap-3">
            <Button
              disabled={busy}
              onClick={() => {
                edit({ ...state, lines: [...state.lines, blankLine()] });
              }}
            >
              Add another line
            </Button>
            {lineHint}
          </div>

          {memoField}

          <div className="flex justify-end">
            <EstimateTotalsCard estimate={saved} dirty={dirty} />
          </div>
        </>
      )}

      <ConfirmDialog
        open={confirming === 'approve'}
        onOpenChange={(next) => {
          if (!next) setConfirming(null);
        }}
        title="Approve this estimate?"
        consequence={`${customerName}’s estimate for ${formatMoney(saved.totals.gross)} gets its number and can then be sent or converted to an invoice. It can’t go back to a draft.`}
        confirmLabel="Approve"
        onConfirm={handleApprove}
      />

      <ConfirmDialog
        open={confirming === 'discard'}
        onOpenChange={(next) => {
          if (!next) setConfirming(null);
        }}
        title="Discard this draft?"
        consequence={`The draft estimate for ${customerName} (${formatMoney(saved.totals.gross)}) will be deleted. This can’t be undone.`}
        confirmLabel="Discard draft"
        tone="danger"
        onConfirm={handleDiscard}
      />

      {/* Inline customer creation: seeded with the typed name and pre-marked a customer, and
          on success the contacts list is refetched (this screen's own query key) and the new
          customer selected. */}
      <ContactFormDialog
        contact={null}
        open={newCustomerName !== null}
        onOpenChange={(open) => {
          if (!open) setNewCustomerName(null);
        }}
        initialDisplayName={newCustomerName ?? ''}
        initialIsCustomer
        onCreated={(created) => {
          void queryClient.invalidateQueries({ queryKey: CONTACTS_QUERY_KEY });
          edit({ ...state, contactId: created.id });
        }}
      />

      {/* Inline item creation from a line's description picker: preset to the sales side and
          seeded with the typed text. On success the new item is applied to the line that
          asked for it (D-CAT-2), and the create mutation's own invalidation refetches the
          picker's choices. */}
      <CatalogItemDialog
        open={creatingItemFor !== null}
        onOpenChange={(open) => {
          if (!open) setCreatingItemFor(null);
        }}
        presetDirection="sales"
        initialName={creatingItemFor?.typed ?? ''}
        onSaved={(item) => {
          const key = creatingItemFor?.key;
          if (key === undefined) return;
          edit({
            ...state,
            lines: state.lines.map((existing) =>
              existing.key === key ? applyCatalogItem(existing, item) : existing,
            ),
          });
        }}
      />
    </section>
  );
}

/**
 * Subtotal / tax / total, read off `estimate.totals` rather than computed here — the same
 * server-is-the-only-arithmetic rule `sales/totals.tsx`'s `TotalsPanel` follows, minus the
 * outstanding-balance line that panel adds: an estimate settles nothing, so there is
 * nothing to subtract from the total.
 */
function EstimateTotalsCard({
  estimate,
  dirty,
}: {
  readonly estimate: Estimate;
  readonly dirty: boolean;
}): ReactElement {
  const stale = cx('font-mono tabular-nums', dirty && 'text-text-subtle');

  return (
    <div className="flex w-full flex-col gap-2 rounded-lg border border-border bg-surface p-4 sm:w-72">
      <div className="flex justify-between text-sm text-text-muted">
        <span>Subtotal</span>
        <span className={stale}>{formatMoney(estimate.totals.net)}</span>
      </div>
      <div className="flex justify-between text-sm text-text-muted">
        <span>Tax</span>
        <span className={stale}>{formatMoney(estimate.totals.tax)}</span>
      </div>
      <div className="flex justify-between border-t border-border pt-2 text-base font-semibold text-text">
        <span>Total</span>
        <span className={cx('font-mono tabular-nums', dirty && 'text-text-subtle')}>
          {formatMoney(estimate.totals.gross)}
        </span>
      </div>
      {dirty && <p className="text-sm text-text-muted">Recalculated when this draft is saved.</p>}
    </div>
  );
}
