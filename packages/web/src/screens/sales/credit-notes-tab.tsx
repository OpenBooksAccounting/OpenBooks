import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { useCan } from '../../auth/use-can';
import {
  Button,
  EmptyState,
  ErrorBanner,
  Field,
  FieldLabel,
  FilterPanel,
  Pill,
  ROW_LINK_ROW_CLASSES,
  ResponsiveTable,
  RowLink,
  Select,
  formatMoney,
} from '../../components';
import type { SelectOption } from '../../components';
import { cx } from '../../lib/cx';
import { formatDate } from '../../lib/dates';
import { documentRoute } from '../../lib/routes';
import { useUrlFilters } from '../../lib/use-url-filters';
import { useIsCompact } from '../../lib/use-viewport';
import { TH_CLASSES } from '../settings/section';
import { AllocateDialog } from './allocate-dialog';
import { invalidateInvoicesPage } from './invalidate';
import { NewDocumentDialog } from './new-document-dialog';
import { CREDIT_STATUS } from './invoice-list';
import { InvoicesPageHeader } from './page-header';
import { creditNoteApi, salesKeys, useDocument, useSalesReferenceData } from './queries';
import type { CreditNoteSummary, DocumentStatus, SalesDocument } from './queries';

/**
 * What customers are owed back. A credit note is a document rather than a negative invoice
 * (D-39), with its own number series (D-36), so it has a tab and not a row among invoices.
 */
const FILTER_DEFAULTS = { customer: '', status: '' };

const PAGE_LIMIT = 50;

const STATUSES: readonly DocumentStatus[] = ['draft', 'approved', 'part_paid', 'paid', 'void'];

const STATUS_OPTIONS: readonly SelectOption[] = [
  { value: 'all', label: 'Any status' },
  ...STATUSES.map((status) => ({ value: status, label: CREDIT_STATUS[status].label })),
];

/** Only an approved credit has anything to spend; a draft is in no ledger yet. */
function available(item: CreditNoteSummary): string | null {
  return item.status === 'draft' || item.status === 'void' ? null : item.settlement.outstanding;
}

function useCreditNotes(contactId: string | null, status: DocumentStatus | null) {
  return useInfiniteQuery({
    queryKey: [...salesKeys.list('credit_note'), 'paged', contactId, status],
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam }) =>
      creditNoteApi.list({
        limit: PAGE_LIMIT,
        ...(contactId === null ? {} : { contactId }),
        ...(status === null ? {} : { status }),
        ...(pageParam === null ? {} : { cursor: pageParam }),
      }),
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
}

export function CreditNotesTab(): ReactElement {
  const navigate = useNavigate();
  const can = useCan();
  const queryClient = useQueryClient();
  const mayWrite = can('credit_notes.write');
  const [params, setParams] = useUrlFilters(FILTER_DEFAULTS);
  const contactId = params.customer === '' ? null : params.customer;
  const status = STATUSES.find((entry) => entry === params.status) ?? null;
  const activeCount = (contactId === null ? 0 : 1) + (status === null ? 0 : 1);

  const [creating, setCreating] = useState(false);
  const [usingId, setUsingId] = useState<string | null>(null);

  const reference = useSalesReferenceData();
  const list = useCreditNotes(contactId, status);
  // The list carries summaries, and applying a credit works on the credit note itself.
  const using = useDocument('credit_note', usingId);

  const items = (list.data?.pages.flatMap((page) => page.items) ?? []) as CreditNoteSummary[];
  const nameOf = (id: string): string =>
    reference.data?.contactsById.get(id)?.displayName ?? 'Unknown customer';

  const newButton =
    mayWrite && reference.data !== null ? (
      <Button
        variant="primary"
        onClick={() => {
          setCreating(true);
        }}
      >
        New credit note
      </Button>
    ) : null;

  return (
    <div className="flex flex-col gap-6">
      <InvoicesPageHeader tab="credits" {...(newButton === null ? {} : { actions: newButton })} />
      <p className="max-w-prose text-base text-text-muted">
        Credits you have given customers. When that customer pays, you can take the credit off what
        they owe.
      </p>

      {reference.error != null && (
        <ErrorBanner error={reference.error} onRetry={reference.refetch} />
      )}

      <FilterPanel activeCount={activeCount}>
        <Field className="w-64 max-w-full">
          <FieldLabel>Customer</FieldLabel>
          <Select
            value={contactId ?? 'all'}
            options={[
              { value: 'all', label: 'Any customer' },
              ...(reference.data?.contacts ?? [])
                .filter((contact) => contact.isCustomer)
                .map((contact) => ({ value: contact.id, label: contact.displayName })),
            ]}
            onValueChange={(value) => {
              setParams({ customer: value === 'all' ? '' : value });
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

      {using.error != null && usingId !== null && (
        <ErrorBanner error={using.error} onRetry={using.refetch} />
      )}

      {list.error != null && (
        <ErrorBanner
          error={list.error}
          onRetry={() => {
            void list.refetch();
          }}
        />
      )}

      {list.isPending || (reference.data === null && reference.error == null) ? (
        <p className="text-text-subtle">Loading credit notes…</p>
      ) : list.data === undefined ? null : items.length === 0 ? (
        <EmptyState
          title="No credit notes yet"
          body="Make a credit note when you owe a customer money back."
          {...(newButton === null
            ? {}
            : {
                action: (
                  <Button
                    onClick={() => {
                      setCreating(true);
                    }}
                  >
                    New credit note
                  </Button>
                ),
              })}
          {...(activeCount === 0
            ? {}
            : {
                filtered: {
                  onClear: () => {
                    setParams({ customer: '', status: '' });
                  },
                },
              })}
        />
      ) : (
        <CreditNoteList
          items={items}
          nameOf={nameOf}
          mayUse={mayWrite}
          loadingId={using.document === null && using.error == null ? usingId : null}
          onUse={setUsingId}
        />
      )}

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

      {creating && reference.data !== null && (
        <NewDocumentDialog
          kind="credit_note"
          open
          onOpenChange={setCreating}
          reference={reference.data}
          onCreated={(created: SalesDocument) => {
            void navigate(documentRoute('credit_note', created.id));
          }}
        />
      )}

      {using.document !== null && !('dueDate' in using.document) && (
        <AllocateDialog
          creditNote={using.document}
          open
          onOpenChange={(open) => {
            if (!open) setUsingId(null);
          }}
          onApplied={() => {
            void invalidateInvoicesPage(queryClient);
          }}
        />
      )}
    </div>
  );
}

interface CreditNoteListProps {
  readonly items: readonly CreditNoteSummary[];
  readonly nameOf: (contactId: string) => string;
  readonly mayUse: boolean;
  readonly loadingId: string | null;
  readonly onUse: (creditNoteId: string) => void;
}

function CreditNoteList({
  items,
  nameOf,
  mayUse,
  loadingId,
  onUse,
}: CreditNoteListProps): ReactElement {
  const isCompact = useIsCompact();

  const rows = items.map((item) => {
    const customer = nameOf(item.contactId);
    const left = available(item);
    const use =
      mayUse && left !== null && left !== '0' ? (
        // Above the row's stretched link, or this would open the credit note.
        <Button
          size="sm"
          className={cx('relative z-10', isCompact && 'min-h-[44px]')}
          loading={loadingId === item.id}
          aria-label={`Use the credit for ${customer} on an invoice`}
          onClick={() => {
            onUse(item.id);
          }}
        >
          Use on an invoice
        </Button>
      ) : null;
    return {
      item,
      customer,
      use,
      available: left === null ? '—' : formatMoney(left),
      status: CREDIT_STATUS[item.status],
      number: item.documentNumber === null ? 'Draft' : `Credit #${item.documentNumber}`,
    };
  });

  if (isCompact) {
    return (
      <ul className="flex flex-col gap-3" aria-label="Credit notes">
        {rows.map((row) => (
          <li
            key={row.item.id}
            className={cx(
              'flex flex-col gap-3 rounded-lg border border-border bg-surface p-4',
              ROW_LINK_ROW_CLASSES,
            )}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-lg font-semibold text-text">
                  <RowLink to={documentRoute('credit_note', row.item.id)}>{row.customer}</RowLink>
                </p>
                <p className="truncate text-sm text-text-subtle">{row.number}</p>
              </div>
              <Pill tone={row.status.tone}>{row.status.label}</Pill>
            </div>
            <div className="flex items-end justify-between gap-3 border-t border-border pt-3">
              <div>
                <p className="text-sm font-medium text-text-muted">Issued</p>
                <p className="text-sm tabular-nums text-text">{formatDate(row.item.issueDate)}</p>
              </div>
              <div className="text-right">
                <p className="text-sm font-medium text-text-muted">Available</p>
                <p className="font-mono text-base font-semibold tabular-nums text-text">
                  {row.available}
                </p>
              </div>
            </div>
            {row.use}
          </li>
        ))}
      </ul>
    );
  }

  return (
    <ResponsiveTable>
      <table className="w-full border-collapse text-left text-base">
        <caption className="sr-only">Credit notes</caption>
        <thead>
          <tr>
            <th scope="col" className={TH_CLASSES}>
              Customer
            </th>
            <th scope="col" className={TH_CLASSES}>
              Issued
            </th>
            <th scope="col" className={TH_CLASSES}>
              Status
            </th>
            <th scope="col" className={cx(TH_CLASSES, 'text-right')}>
              Total
            </th>
            <th scope="col" className={cx(TH_CLASSES, 'text-right')}>
              Available
            </th>
            <th scope="col" className={TH_CLASSES}>
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.item.id} className={cx('border-b border-border', ROW_LINK_ROW_CLASSES)}>
              <td className="p-2">
                <span className="font-medium">
                  <RowLink to={documentRoute('credit_note', row.item.id)}>{row.customer}</RowLink>
                </span>
                <span className="block text-sm text-text-subtle">{row.number}</span>
              </td>
              <td className="p-2 whitespace-nowrap tabular-nums text-text">
                {formatDate(row.item.issueDate)}
              </td>
              <td className="p-2">
                <Pill tone={row.status.tone}>{row.status.label}</Pill>
              </td>
              <td className="p-2 text-right font-mono tabular-nums text-text">
                {formatMoney(row.item.totals.gross)}
              </td>
              <td className="p-2 text-right font-mono tabular-nums text-text">{row.available}</td>
              <td className="p-2 text-right">{row.use}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </ResponsiveTable>
  );
}
