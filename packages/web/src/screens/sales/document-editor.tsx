import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { useMemo, useState } from 'react';

import { newIdempotencyKey, presentApiError } from '../../api';
import {
  ActionMenu,
  Button,
  Combobox,
  ConfirmDialog,
  ErrorBanner,
  Field,
  FieldLabel,
  ResponsiveTable,
  Select,
  TextInput,
  formatMoney,
  useToast,
} from '../../components';
import type { ComboboxOption, SelectOption } from '../../components';
import { useDimensionAxes } from '../../dimensions';
import { todayLocal } from '../../lib/dates';
import { useIsCompact } from '../../lib/use-viewport';
import { ContactFormDialog } from '../contacts/contact-form';
import { CatalogItemDialog } from '../settings/catalog-item-dialog';
import { useCatalogItemChoices } from '../settings/catalog-queries';
import { SalesDocumentHeader } from './document-header';
import {
  blankLine,
  estimateTotals,
  patchFromState,
  stateAfterSave,
  stateFromDocument,
  unsavedLineCount,
} from './document-state';
import type { EditorLine, EditorState } from './document-state';
import { APPROVE_DOCUMENT, idempotencyKeyFor, releaseIdempotencyKey } from './intent-keys';
import { LineCard, LineRow, NO_TAX_RATE, applyCatalogItem } from './line-row';
import { apiFor, salesKeys } from './queries';
import type {
  SalesDocument,
  SalesDocumentKind,
  SalesReferenceData,
  TaxMode,
  UpdateDocumentBody,
} from './queries';
import { Refusal, preconditionToken } from './refusal';
import { TotalsPanel } from './totals';
import { TAX_MODE_EXPLANATIONS, TAX_MODE_LABELS, vocabularyFor } from './vocabulary';

/**
 * The draft editor, and the button that ends the draft (OB-068; ROADMAP D-35, D-38).
 *
 * ## Approve is the line this screen is built around
 *
 * Before it, a document is editable and discardable exactly as a journal draft is (D-16,
 * D-19), and it holds **no number** — a number reserved by a draft that was then discarded
 * would leave a gap, and a gap in a document series is indistinguishable from a deleted
 * document. After it, the ledger has been told: the number is allocated, a balanced
 * journal is posted, and the only corrections left are a credit note or a void.
 *
 * That is why Approve is a confirmed, separate act carrying **one key per document**
 * rather than one per click (`intent-keys.ts`), and why it is `POST …/approve` rather than
 * a patch of `status`: status is derived from the journals and the allocations on every
 * read (D-38), so there is no field to write and the API publishes none.
 *
 * ## Approving saves first
 *
 * `approve` takes no body — it approves what the *server* holds, and a body would be a
 * second place to say what is being approved. An editor that let Approve run against a
 * stale stored draft would post a document the user cannot see, so unsaved edits are
 * flushed and then the approval is sent. Two writes, two keys, minted differently and for
 * stated reasons: the save's fingerprint is the patch, the approval's is the document id.
 *
 * ## Tax is the server's; the live total is an estimate
 *
 * `taxMode` decides what `unitAmount` *means* (D-35), so changing it reprices the whole
 * document rather than converting the prices already typed — confirmed rather than done
 * silently, because the totals move and nothing the user typed changed. The authoritative
 * repricing is the server's, on save. Between saves the totals shown are an estimate from
 * `estimateTotals`, which calls the server's own `computeDocument` so the two cannot differ
 * at the cent (W-6); a save replaces the estimate with the response's figures.
 *
 * ## Presentation
 *
 * One `actions` node (Save draft / Approve / a More menu holding Discard) is built once and
 * handed to the shared header, so a control is never rendered — and never wired — twice; on
 * a phone the header frame moves it into its bottom bar. Below the `md` breakpoint
 * (D-120/D-123) the form and the lines render as stacked fields and `LineCard`s instead of a
 * card-plus-table; neither swap touches a mutation, a dialog or a key.
 */
export interface DocumentEditorProps {
  readonly document: SalesDocument;
  readonly kind: SalesDocumentKind;
  readonly reference: SalesReferenceData;
  readonly onApproved: (document: SalesDocument, opts?: { readonly openSend?: boolean }) => void;
  readonly onDiscarded: () => void;
  /** Back to the list — the breadcrumb in `DocumentHeader` calls it. */
  readonly onBack: () => void;
}

const TAX_MODE_OPTIONS: readonly SelectOption[] = [
  { value: 'exclusive', label: TAX_MODE_LABELS.exclusive },
  { value: 'inclusive', label: TAX_MODE_LABELS.inclusive },
];

function isTaxMode(value: string): value is TaxMode {
  return value === 'exclusive' || value === 'inclusive';
}

export function DocumentEditor({
  document,
  kind,
  reference,
  onApproved,
  onDiscarded,
  onBack,
}: DocumentEditorProps): ReactElement {
  const queryClient = useQueryClient();
  const documentApi = apiFor(kind);
  const words = vocabularyFor(kind);
  const isCompact = useIsCompact();
  const asOf = todayLocal();
  const toast = useToast();

  const [state, setState] = useState<EditorState>(() => stateFromDocument(document));
  const [saved, setSaved] = useState<SalesDocument>(document);
  const [dirty, setDirty] = useState(false);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set<string>());
  const [confirming, setConfirming] = useState<'approve' | 'discard' | null>(null);
  /** Set when Approve is pressed with unfinished lines; shown only while any remain. */
  const [unfinishedNotice, setUnfinishedNotice] = useState(false);
  const [repricing, setRepricing] = useState<TaxMode | null>(null);
  const [newCustomerName, setNewCustomerName] = useState<string | null>(null);
  /**
   * The line that opened the inline "Create item" dialog, and the description it had typed.
   * Held so the item the dialog creates can be applied back to *that* line (D-CAT-2).
   */
  const [creatingItemFor, setCreatingItemFor] = useState<{ key: string; typed: string } | null>(
    null,
  );

  // An invoice/credit note seeds from the sales catalog; its picker suggests only active sales
  // items, sorted by name. Archived ones are never offered — a hand-typed description is the
  // fallback, not a stale item.
  const catalogItems = useCatalogItemChoices('sales');
  const { axes, isLoading: axesLoading } = useDimensionAxes();
  /**
   * The last refusal, held rather than derived from the three mutations: only the most
   * recent attempt is the one the user is looking at, and reading `approve.error ??
   * save.error` would keep showing an approval failure a later successful save answered.
   */
  const [failure, setFailure] = useState<unknown>(null);

  const contactOptions = useMemo<ComboboxOption[]>(
    () =>
      reference.contacts.map((contact) => ({
        value: contact.id,
        label: contact.displayName,
        ...(contact.code === null ? {} : { detail: contact.code }),
        // Archived contacts are listed and disabled rather than omitted, so a draft that
        // already names one still shows which customer it is for.
        disabled: !contact.isActive && contact.id !== state.contactId,
      })),
    [reference.contacts, state.contactId],
  );

  // Income accounts first (W-7): a sale posts to revenue, so the chart's liabilities and
  // expenses should not be what a customer line offers at the top. The order inside each
  // group is the chart's own; nothing is hidden, since a line may legitimately post elsewhere.
  const accountOptions = useMemo<ComboboxOption[]>(() => {
    const income = reference.accounts.filter((account) => account.type === 'revenue');
    const other = reference.accounts.filter((account) => account.type !== 'revenue');
    return [...income, ...other].map((account) => ({
      value: account.id,
      label: account.name,
      detail: account.type === 'revenue' ? `${account.code} · Income` : account.code,
      disabled: !account.isActive,
    }));
  }, [reference.accounts]);

  const taxRateOptions = useMemo<ComboboxOption[]>(
    () => [
      NO_TAX_RATE,
      ...reference.taxRates.map((rate) => ({
        value: rate.id,
        label: rate.name,
        detail: `${rate.percentage}%`,
        // An archived rate stays on every document that used it and is not offered for a
        // new line — the only form of removal available to a rate a posted document names.
        disabled: !rate.isActive,
      })),
    ],
    [reference.taxRates],
  );

  const save = useMutation({
    mutationFn: async (variables: {
      readonly patch: UpdateDocumentBody;
      readonly idempotencyKey: string;
    }) => documentApi.update(document.id, variables.patch, variables.idempotencyKey),
  });

  const approve = useMutation({
    mutationFn: async (variables: { readonly idempotencyKey: string }) =>
      documentApi.approve(document.id, variables.idempotencyKey),
  });

  const discard = useMutation({
    mutationFn: async (variables: { readonly idempotencyKey: string }) =>
      documentApi.discard(document.id, variables.idempotencyKey),
  });

  const unsavedLines = unsavedLineCount(state);
  const busy = save.isPending || approve.isPending || discard.isPending;
  const estimate = useMemo(
    () => (dirty ? estimateTotals(state, reference.taxRatesById) : null),
    [dirty, state, reference.taxRatesById],
  );
  const customerName =
    state.contactId === null
      ? null
      : (reference.contactsById.get(state.contactId)?.displayName ?? null);
  /** The amount the approve prompt names: the live estimate while edits are unsaved. */
  const approvalTotal = formatMoney(estimate?.totals.gross ?? saved.totals.gross);

  const presented = failure === null ? null : presentApiError(failure);
  const fieldErrors = presented?.fieldErrors ?? {};
  const token = preconditionToken(failure);
  /** Only keys this form renders count: a banner may say "highlighted" only if one is (W-8). */
  const hasFieldErrors = Object.keys(fieldErrors).some(
    (key) =>
      key === 'contactId' ||
      key === 'issueDate' ||
      key === 'dueDate' ||
      key === 'reference' ||
      key === 'memo' ||
      key.startsWith('lines.'),
  );

  function edit(next: EditorState): void {
    setState(next);
    setDirty(true);
  }

  function editLine(line: EditorLine): void {
    edit({
      ...state,
      lines: state.lines.map((existing) => (existing.key === line.key ? line : existing)),
    });
  }

  /** Toggles one line's dimension-tagging panel — mirrors `journal-entry/draft-editor.tsx`. */
  function toggleDetail(key: string): void {
    setExpanded((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }

  /**
   * Confirmed rather than applied, whenever there is anything to reprice. The flag decides
   * what every `unitAmount` already entered *means*, so switching it does not convert the
   * prices — it reads the same numbers the other way, and the totals move without anything
   * the user typed having changed (D-35). Shared by the desktop `Select` and the compact
   * toggle, so the two controls cannot answer the question differently.
   */
  function requestTaxMode(next: TaxMode): void {
    if (next === state.taxMode) return;
    if (state.lines.some((line) => line.unitAmount !== null)) {
      setRepricing(next);
      return;
    }
    edit({ ...state, taxMode: next });
  }

  async function persist(): Promise<SalesDocument> {
    const result = await save.mutateAsync({
      patch: patchFromState(state, kind),
      // Minted per save and never held against the document: the claim fingerprints the
      // patch, so the *same* key with edited content is an `idempotency_key_conflict`.
      idempotencyKey: newIdempotencyKey(),
    });
    // Re-read from the response rather than keeping the local copy. This is where the
    // repricing arrives: the server settles what each line's net, tax and gross are, and
    // the new lines carry the ids this table keys on. Rows the request omitted for being
    // incomplete are carried over rather than erased (OB-257).
    setState(stateAfterSave(result, state));
    setSaved(result);
    setDirty(false);
    queryClient.setQueryData(salesKeys.document(kind, document.id), result);
    void queryClient.invalidateQueries({ queryKey: salesKeys.list(kind) });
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

  /** Pressing Approve: unfinished lines are named on the page instead of opening a prompt
   * the user could only cancel; otherwise the confirmation opens. */
  function requestApprove(): void {
    if (unsavedLines > 0) {
      setUnfinishedNotice(true);
      return;
    }
    setConfirming('approve');
  }

  async function handleApprove(): Promise<void> {
    // An incomplete row is never sent (`completeLines`), so approving now would post the
    // server's copy without it — and an approved document can no longer be edited (D-38).
    // That is the W-1 data loss again by another door; `requestApprove` keeps the prompt
    // from opening, and this guards any other caller.
    if (unsavedLines > 0) return;
    setFailure(null);
    try {
      if (dirty) await persist();
      const approved = await approve.mutateAsync({
        idempotencyKey: idempotencyKeyFor(APPROVE_DOCUMENT, document.id),
      });
      // The intent is spent: this document has a journal now, and a further attempt with
      // the same key would be a replay of an outcome that has already been rendered.
      releaseIdempotencyKey(APPROVE_DOCUMENT, document.id);
      queryClient.setQueryData(salesKeys.document(kind, document.id), approved);
      void queryClient.invalidateQueries({ queryKey: salesKeys.list(kind) });
      toast.success(`${words.singular} approved`);
      // A fresh invoice opens straight into Send, because raising one that is never sent
      // is the common slip; a credit note has no send step.
      onApproved(approved, { openSend: kind === 'invoice' });
    } catch (error) {
      // The document is untouched: a refused approval rolls back the whole transaction,
      // so it is still a draft, still holds no number, and Approve is still the next
      // thing to press — with the key it already had. The control-account refusal has a
      // fix on this page (Settings), so it closes the prompt and shows that; anything
      // else stays inside the prompt (DS-F4).
      const refused = preconditionToken(error);
      if (
        refused === 'receivable_control_account_not_set' ||
        refused === 'receivable_control_account_unusable'
      ) {
        setFailure(error);
        return;
      }
      throw error;
    }
  }

  async function handleDiscard(): Promise<void> {
    setFailure(null);
    await discard.mutateAsync({ idempotencyKey: newIdempotencyKey() });
    releaseIdempotencyKey(APPROVE_DOCUMENT, document.id);
    queryClient.removeQueries({ queryKey: salesKeys.document(kind, document.id) });
    void queryClient.invalidateQueries({ queryKey: salesKeys.list(kind) });
    toast.success('Draft discarded');
    onDiscarded();
  }

  const saveLabel = isCompact ? 'Save as draft' : 'Save draft';

  /**
   * Built once and handed to the header, so the toolbar and the phone's bottom bar cannot
   * drift on a handler. Approve is the one primary (DS-A2); Discard is in the More menu
   * (DS-A3) and still asks first.
   *
   * It says "Approve", not "Approve & Send": it only approves. For an invoice the Send
   * dialog opens next (`onApproved`), but sending is its own step the user can cancel.
   * Carrying one key per document (`intent-keys.ts`) means neither a double click nor a
   * retry after a refusal can allocate two numbers or post two journals.
   */
  const actions = (
    <>
      <ActionMenu
        items={[
          {
            label: 'Discard draft',
            tone: 'danger',
            onSelect: () => setConfirming('discard'),
          },
        ]}
      />
      <Button
        loading={save.isPending}
        disabled={!dirty}
        onClick={() => {
          void handleSave();
        }}
      >
        {saveLabel}
      </Button>
      <Button variant="primary" onClick={requestApprove}>
        Approve
      </Button>
    </>
  );

  const memoField = (
    <Field className="w-full" error={fieldErrors['memo']}>
      <FieldLabel>Notes / Terms</FieldLabel>
      <textarea
        className="min-h-24 w-full resize-y rounded-md border border-control bg-surface px-3 py-2 text-base text-text placeholder:text-text-subtle focus:outline-none focus:ring-2 focus:ring-accent"
        aria-label="Notes / Terms"
        value={state.memo}
        disabled={busy}
        onChange={(event) => {
          edit({ ...state, memo: event.target.value });
        }}
      />
    </Field>
  );

  return (
    <section className="flex flex-col gap-4 md:pb-6" aria-label={`${words.singular} draft`}>
      <SalesDocumentHeader
        kind={kind}
        document={saved}
        customerName={customerName}
        asOf={asOf}
        actions={actions}
        onNavigateList={onBack}
      />

      <p className="text-sm text-text-muted">
        {dirty
          ? 'Unsaved changes.'
          : unsavedLines > 0
            ? `Saved. ${String(unsavedLines)} ${unsavedLines === 1 ? "line isn't" : "lines aren't"} saved yet: add a description, price and account.`
            : 'All changes saved.'}{' '}
        Nothing is posted or numbered until you approve it.
      </p>

      {unfinishedNotice && unsavedLines > 0 && (
        <p role="alert" className="text-sm text-danger-text">
          {unsavedLines === 1 ? '1 line is' : `${String(unsavedLines)} lines are`} not finished.
          Give {unsavedLines === 1 ? 'it' : 'each'} a description, price and account, or remove{' '}
          {unsavedLines === 1 ? 'it' : 'them'}, before approving.
        </p>
      )}

      {presented !== null && presented.code === 'validation_failed' && hasFieldErrors && (
        <ErrorBanner error={failure} fieldsHighlighted />
      )}

      {presented !== null && !(presented.code === 'validation_failed' && hasFieldErrors) && (
        <Refusal error={failure}>
          {token === 'receivable_control_account_not_set' ||
          token === 'receivable_control_account_unusable' ? (
            <p className="text-sm text-text-muted">
              This organization has no usable receivables account set, so invoices can’t be approved
              yet. Choose one in Settings, then approve again. Nothing about this draft was changed.
            </p>
          ) : token === 'document_approved' ? (
            <p className="text-sm text-text-muted">
              This {words.singular.toLowerCase()} was approved after you opened this page, so it
              can’t be edited. Reload to see it. To change it now, issue a credit note or void it.
            </p>
          ) : undefined}
        </Refusal>
      )}

      {isCompact ? (
        <>
          <div className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4">
            <Field required error={fieldErrors['contactId']}>
              <FieldLabel>Customer</FieldLabel>
              <Combobox
                options={contactOptions}
                value={state.contactId}
                disabled={busy}
                placeholder="Search contacts…"
                onValueChange={(value) => {
                  edit({ ...state, contactId: value });
                }}
                onCreate={{
                  label: (q) => (q.trim() === '' ? 'New customer' : `New customer “${q.trim()}”`),
                  onSelect: (q) => {
                    setNewCustomerName(q.trim());
                  },
                }}
              />
            </Field>

            <div className="flex gap-3">
              <Field required className="flex-1" error={fieldErrors['issueDate']}>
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

              {kind === 'invoice' && (
                <Field
                  className="flex-1"
                  error={fieldErrors['dueDate']}
                  hint="Late payments are counted from this date."
                >
                  <FieldLabel>Due date</FieldLabel>
                  <TextInput
                    type="date"
                    value={state.dueDate}
                    disabled={busy}
                    onChange={(event) => {
                      edit({ ...state, dueDate: event.target.value });
                    }}
                  />
                </Field>
              )}
            </div>

            <p className="text-sm text-text-subtle">
              {words.numberLabel}: {saved.documentNumber ?? 'Draft'}
            </p>

            <Field hint={TAX_MODE_EXPLANATIONS[state.taxMode]}>
              <FieldLabel>Tax settings</FieldLabel>
              <label className="flex items-center gap-2 text-sm text-text">
                <input
                  type="checkbox"
                  checked={state.taxMode === 'inclusive'}
                  disabled={busy}
                  onChange={(event) => {
                    requestTaxMode(event.target.checked ? 'inclusive' : 'exclusive');
                  }}
                />
                Prices include tax
              </label>
            </Field>

            <Field error={fieldErrors['reference']} hint={words.referenceHint}>
              <FieldLabel>Reference</FieldLabel>
              <TextInput
                value={state.reference}
                disabled={busy}
                onChange={(event) => {
                  edit({ ...state, reference: event.target.value });
                }}
              />
            </Field>
          </div>

          <ul aria-label={`${words.singular} lines`} className="flex flex-col gap-3">
            {state.lines.map((line, index) => (
              <LineCard
                key={line.key}
                line={line}
                index={index}
                accountOptions={accountOptions}
                taxRateOptions={taxRateOptions}
                catalogItems={catalogItems.data ?? []}
                fieldErrors={fieldErrors}
                stale={dirty}
                estimate={estimate?.lines.get(line.key) ?? null}
                disabled={busy}
                axes={axes}
                axesLoading={axesLoading}
                expanded={expanded.has(line.key)}
                onChange={editLine}
                onCreateItem={(typed) => {
                  setCreatingItemFor({ key: line.key, typed });
                }}
                onRemove={() => {
                  edit({ ...state, lines: state.lines.filter((it) => it.key !== line.key) });
                }}
                onToggleDetail={() => {
                  toggleDetail(line.key);
                }}
              />
            ))}
          </ul>

          <div>
            <Button
              disabled={busy}
              onClick={() => {
                edit({ ...state, lines: [...state.lines, blankLine()] });
              }}
            >
              Add line
            </Button>
          </div>

          {memoField}

          <TotalsPanel
            document={saved}
            reference={reference}
            outstandingLabel={words.outstandingLabel}
            stale={dirty}
            estimate={estimate}
          />
        </>
      ) : (
        <>
          <div className="flex flex-wrap gap-4 rounded-lg border border-border bg-surface p-4">
            <Field required className="min-w-64 flex-1" error={fieldErrors['contactId']}>
              <FieldLabel>Customer</FieldLabel>
              <Combobox
                options={contactOptions}
                value={state.contactId}
                disabled={busy}
                placeholder="Search contacts…"
                onValueChange={(value) => {
                  edit({ ...state, contactId: value });
                }}
                onCreate={{
                  label: (q) => (q.trim() === '' ? 'New customer' : `New customer “${q.trim()}”`),
                  onSelect: (q) => {
                    setNewCustomerName(q.trim());
                  },
                }}
              />
            </Field>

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

            {/* Credit notes carry no due date: nothing about one falls due, and aging never
                ages one (D-39). The field is absent rather than disabled, because a greyed
                box invites the question of what would go in it. */}
            {kind === 'invoice' && (
              <Field
                className="w-44"
                error={fieldErrors['dueDate']}
                hint="Late payments are counted from this date."
              >
                <FieldLabel>Due date</FieldLabel>
                <TextInput
                  type="date"
                  value={state.dueDate}
                  disabled={busy}
                  onChange={(event) => {
                    edit({ ...state, dueDate: event.target.value });
                  }}
                />
              </Field>
            )}

            <Field className="w-56" error={fieldErrors['reference']} hint={words.referenceHint}>
              <FieldLabel>Reference</FieldLabel>
              <TextInput
                value={state.reference}
                disabled={busy}
                onChange={(event) => {
                  edit({ ...state, reference: event.target.value });
                }}
              />
            </Field>
          </div>

          <Field className="max-w-form" hint={TAX_MODE_EXPLANATIONS[state.taxMode]}>
            <FieldLabel>Tax on prices</FieldLabel>
            <Select
              options={TAX_MODE_OPTIONS}
              value={state.taxMode}
              disabled={busy}
              onValueChange={(value) => {
                if (isTaxMode(value)) requestTaxMode(value);
              }}
            />
          </Field>

          <ResponsiveTable>
            <table className="w-full border-collapse">
              <caption className="sr-only">{words.singular} lines</caption>
              <thead>
                <tr className="text-left text-sm text-text-muted">
                  <th scope="col" className="p-1 font-medium">
                    Description
                  </th>
                  <th scope="col" className="p-1 text-right font-medium">
                    Qty
                  </th>
                  <th scope="col" className="p-1 text-right font-medium">
                    {state.taxMode === 'inclusive'
                      ? 'Unit price (incl. tax)'
                      : 'Unit price (excl. tax)'}
                  </th>
                  <th scope="col" className="p-1 font-medium">
                    Account
                  </th>
                  <th scope="col" className="p-1 font-medium">
                    Tax rate
                  </th>
                  <th scope="col" className="p-1 text-right font-medium">
                    Net
                  </th>
                  <th scope="col" className="p-1 text-right font-medium">
                    Total
                  </th>
                  <th scope="col" className="p-1 font-medium">
                    <span className="sr-only">Dimensions</span>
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
                    taxRateOptions={taxRateOptions}
                    catalogItems={catalogItems.data ?? []}
                    fieldErrors={fieldErrors}
                    stale={dirty}
                    estimate={estimate?.lines.get(line.key) ?? null}
                    disabled={busy}
                    axes={axes}
                    axesLoading={axesLoading}
                    expanded={expanded.has(line.key)}
                    onChange={editLine}
                    onCreateItem={(typed) => {
                      setCreatingItemFor({ key: line.key, typed });
                    }}
                    onRemove={() => {
                      edit({ ...state, lines: state.lines.filter((it) => it.key !== line.key) });
                    }}
                    onToggleDetail={() => {
                      toggleDetail(line.key);
                    }}
                  />
                ))}
              </tbody>
            </table>
          </ResponsiveTable>

          <div>
            <Button
              disabled={busy}
              onClick={() => {
                edit({ ...state, lines: [...state.lines, blankLine()] });
              }}
            >
              Add another line
            </Button>
          </div>

          {memoField}

          <div className="flex justify-end">
            <TotalsPanel
              document={saved}
              reference={reference}
              outstandingLabel={words.outstandingLabel}
              stale={dirty}
              estimate={estimate}
            />
          </div>
        </>
      )}

      {/* Approving is the one step that cannot be undone (D-38), so it is confirmed in a
          sentence that names the amount; a refusal stays inside the prompt (DS-F4). */}
      <ConfirmDialog
        open={confirming === 'approve'}
        onOpenChange={(next) => {
          if (!next) setConfirming(null);
        }}
        title={`Approve ${words.singular.toLowerCase()} for ${approvalTotal}?`}
        confirmLabel="Approve"
        onConfirm={handleApprove}
        consequence={
          kind === 'invoice'
            ? 'It gets the next invoice number and can’t be edited afterwards. To change it later, issue a credit note or void it.'
            : 'It gets the next credit note number and can’t be edited afterwards. To change it later, void it.'
        }
      />

      <ConfirmDialog
        open={confirming === 'discard'}
        onOpenChange={(next) => {
          if (!next) setConfirming(null);
        }}
        tone="danger"
        title={`Discard this ${words.singular.toLowerCase()} draft?`}
        confirmLabel="Discard draft"
        onConfirm={handleDiscard}
        consequence={`The draft for ${approvalTotal}${customerName === null ? '' : ` to ${customerName}`} and its lines are deleted. Nothing was posted, so your books don’t change.`}
      />

      <ConfirmDialog
        open={repricing !== null}
        onOpenChange={(next) => {
          if (!next) setRepricing(null);
        }}
        title="Reprice this document?"
        confirmLabel="Reprice"
        onConfirm={() => {
          if (repricing !== null) edit({ ...state, taxMode: repricing });
        }}
        consequence={
          repricing === null
            ? ''
            : `Switching to “${TAX_MODE_LABELS[repricing]}” changes what every unit price means. ${TAX_MODE_EXPLANATIONS[repricing]} The prices you typed stay as they are, so the totals will change.`
        }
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
          void queryClient.invalidateQueries({ queryKey: salesKeys.contacts });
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
          setState((current) => ({
            ...current,
            lines: current.lines.map((existing) =>
              existing.key === key ? applyCatalogItem(existing, item) : existing,
            ),
          }));
          setDirty(true);
        }}
      />
    </section>
  );
}
