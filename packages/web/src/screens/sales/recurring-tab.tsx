import type { ReactElement } from 'react';
import { useMemo, useState } from 'react';

import { useCan } from '../../auth/use-can';
import {
  Button,
  EmptyState,
  ErrorBanner,
  Field,
  FieldLabel,
  FilterPanel,
  Select,
  useToast,
} from '../../components';
import { useUrlFilters } from '../../lib/use-url-filters';
import { DeactivateTemplateDialog } from '../recurring-invoices/deactivate-dialog';
import { TemplateList } from '../recurring-invoices/list';
import {
  useIntentKey,
  useSetTemplateActive,
  useTemplateList,
  useTemplateReferenceData,
} from '../recurring-invoices/queries';
import type { RecurringInvoiceTemplate } from '../recurring-invoices/queries';
import { TemplateFormDialog } from '../recurring-invoices/template-form';
import { InvoicesPageHeader } from './page-header';

/**
 * Templates the scheduler materialises into ordinary invoices each cycle (D-75, D-76). A
 * template holds no totals and no journal of its own; once raised, an invoice is edited on
 * the Invoices tab like any other.
 *
 * Pause and resume are `PATCH { isActive }` and reversible. Stop repeating is the one-way
 * `deactivate`, confirmed in its own dialog. The API keeps one flag for both (OB-293), so a
 * template stopped in this session is remembered here and offered no Resume.
 */
// Paused ones are listed too: pausing one must not make it vanish from under the button.
const DEFAULT_FILTERS = { status: 'all' };

const FILTER_OPTIONS = [
  { value: 'all', label: 'Active and paused' },
  { value: 'active', label: 'Active only' },
];

export function RecurringTab(): ReactElement {
  const [{ status }, setFilters] = useUrlFilters(DEFAULT_FILTERS);
  const filter = status === 'active' ? 'active' : 'all';
  const can = useCan();
  const mayWrite = can('invoices.write');
  const toast = useToast();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<RecurringInvoiceTemplate | null>(null);
  const [deactivating, setDeactivating] = useState<RecurringInvoiceTemplate | null>(null);
  const [stoppedIds, setStoppedIds] = useState<ReadonlySet<string>>(new Set());

  const reference = useTemplateReferenceData();
  const list = useTemplateList(filter === 'active' ? true : null);
  const setActive = useSetTemplateActive();
  const intentKey = useIntentKey();

  const templates = useMemo(
    () => list.data?.pages.flatMap((page) => page.items) ?? [],
    [list.data],
  );

  const [togglePendingId, setTogglePendingId] = useState<string | null>(null);

  function openNew(): void {
    setEditing(null);
    setFormOpen(true);
  }

  const newButton = mayWrite ? (
    <Button variant="primary" disabled={reference.data === null} onClick={openNew}>
      New recurring invoice
    </Button>
  ) : null;

  return (
    <div className="flex flex-col gap-6">
      <InvoicesPageHeader tab="recurring" {...(newButton === null ? {} : { actions: newButton })} />
      <p className="max-w-prose text-base text-text-muted">
        Invoices made for you on a schedule, like a monthly retainer. You choose whether each one
        waits for your review or goes straight out as approved.
      </p>

      <FilterPanel activeCount={filter === 'active' ? 1 : 0}>
        <Field className="w-48 max-w-full">
          <FieldLabel>Status</FieldLabel>
          <Select
            value={filter}
            options={FILTER_OPTIONS}
            onValueChange={(value) => {
              setFilters({ status: value === 'active' ? 'active' : 'all' });
            }}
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

      {setActive.isError && <ErrorBanner error={setActive.error} />}

      {reference.data === null || list.isPending ? (
        list.error == null &&
        reference.error == null && <p className="text-text-subtle">Loading recurring invoices…</p>
      ) : (
        <TemplateList
          templates={templates}
          reference={reference.data}
          mayWrite={mayWrite}
          stoppedIds={stoppedIds}
          empty={
            filter === 'all' ? (
              <EmptyState
                title="No recurring invoices yet"
                body="Set up an invoice that is created for you on a schedule. You can pause it any time."
                {...(mayWrite
                  ? { action: <Button onClick={openNew}>New recurring invoice</Button> }
                  : {})}
              />
            ) : (
              <EmptyState
                title="No active recurring invoices"
                filtered={{
                  onClear: () => {
                    setFilters({ status: 'all' });
                  },
                }}
              />
            )
          }
          togglePendingId={togglePendingId}
          onEdit={(template) => {
            setEditing(template);
            setFormOpen(true);
          }}
          onToggleActive={(template) => {
            setTogglePendingId(template.id);
            setActive.mutate(
              {
                templateId: template.id,
                active: !template.isActive,
                idempotencyKey: intentKey(
                  `${template.isActive ? 'pause' : 'resume'}:${template.id}`,
                ),
              },
              {
                onSuccess: () => {
                  toast.success(
                    template.isActive ? 'Recurring invoice paused' : 'Recurring invoice resumed',
                  );
                },
                onSettled: () => {
                  setTogglePendingId(null);
                },
              },
            );
          }}
          onDeactivate={setDeactivating}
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

      {reference.data !== null && (
        <TemplateFormDialog
          template={editing}
          reference={reference.data}
          open={formOpen}
          onOpenChange={(open) => {
            setFormOpen(open);
            if (!open) setEditing(null);
          }}
        />
      )}

      <DeactivateTemplateDialog
        template={deactivating}
        onOpenChange={(open) => {
          if (!open) setDeactivating(null);
        }}
        onStopped={(templateId) => {
          setStoppedIds((current) => new Set(current).add(templateId));
        }}
      />
    </div>
  );
}
