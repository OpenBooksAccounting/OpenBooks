import type { ReactElement } from 'react';
import { useMemo, useState } from 'react';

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
import { DeactivateTemplateDialog } from './recurring-journals/deactivate-dialog';
import { TemplateList } from './recurring-journals/list';
import {
  useIntentKey,
  useSetTemplateActive,
  useTemplateList,
  useTemplateReferenceData,
} from './recurring-journals/queries';
import type { RecurringJournalTemplate } from './recurring-journals/queries';
import { TemplateFormDialog } from './recurring-journals/template-form';

/**
 * Recurring journals (OB-167) — templates the scheduler turns into ordinary GL
 * journals each cycle (OB-162; ROADMAP D-90) — `recurring-invoices.tsx`'s shape.
 *
 * ## What a template is not, and why this screen stays small
 *
 * A template is not a journal with a repeat flag. It holds no `status`, and each cycle is
 * posted (or landed as a draft, per `materializationMode`) exactly as if a human had
 * started it, through the same posting path a human uses, unattended, via a system actor.
 * This screen's whole job is therefore the schedule and the fixed lines a cycle will post,
 * not anything about a journal already materialised — those are ordinary journals from the
 * moment they post and are read on the Journals screen, not here.
 *
 * ## Three ways a template stops running, and they are not one control
 *
 * - **Pause** — `PATCH { isActive: false }` — reversible, a toggle on the list.
 * - **Resume** — `PATCH { isActive: true }` — the same toggle, the other way.
 * - **Stop repeating** (the wire route is `deactivate`) — `POST …/deactivate` — a one-way
 *   door, confirmed in its own dialog.
 *
 * There is no dedicated pause/resume route; both are the general update carrying one
 * field. Folding stop into the same toggle would make an irreversible action one
 * accidental second click away from a reversible one, which is why it stays a separate,
 * confirmed control (`deactivate-dialog.tsx`).
 */

const DEFAULT_FILTERS = { status: 'active' };

const FILTER_OPTIONS = [
  { value: 'active', label: 'Active only' },
  { value: 'all', label: 'Active and paused' },
];

export function RecurringJournalsScreen(): ReactElement {
  const [{ status }, setFilters] = useUrlFilters(DEFAULT_FILTERS);
  const filter = status === 'all' ? 'all' : 'active';
  const toast = useToast();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<RecurringJournalTemplate | null>(null);
  const [deactivating, setDeactivating] = useState<RecurringJournalTemplate | null>(null);

  const reference = useTemplateReferenceData();
  const list = useTemplateList(filter === 'active' ? true : null);
  const setActive = useSetTemplateActive();
  const intentKey = useIntentKey();

  const templates = useMemo(
    () => list.data?.pages.flatMap((page) => page.items) ?? [],
    [list.data],
  );

  const [togglePendingId, setTogglePendingId] = useState<string | null>(null);

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Recurring journals"
        subtitle="Journal entries that repeat on a schedule, like rent or insurance."
        actions={
          <Button
            variant="primary"
            disabled={reference.data === null}
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
          >
            New recurring journal
          </Button>
        }
      />

      <FilterPanel activeCount={filter === 'all' ? 1 : 0}>
        <Field className="w-48">
          <FieldLabel>Status</FieldLabel>
          <Select
            value={filter}
            options={FILTER_OPTIONS}
            onValueChange={(value) => {
              setFilters({ status: value === 'all' ? 'all' : 'active' });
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

      <TemplateList
        templates={templates}
        loading={list.isPending}
        empty={
          filter === 'active' ? (
            <EmptyState
              title="No active recurring journals"
              body="Set up an entry that repeats on a schedule, like rent or insurance. You can pause it any time."
              action={
                <Button
                  variant="primary"
                  disabled={reference.data === null}
                  onClick={() => {
                    setEditing(null);
                    setFormOpen(true);
                  }}
                >
                  New recurring journal
                </Button>
              }
            />
          ) : (
            <EmptyState title="No recurring journals yet" />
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
              idempotencyKey: intentKey(`${template.isActive ? 'pause' : 'resume'}:${template.id}`),
            },
            {
              onSuccess: () => {
                toast.success(
                  template.isActive ? 'Recurring journal paused' : 'Recurring journal resumed',
                );
              },
              onSettled: () => setTogglePendingId(null),
            },
          );
        }}
        onDeactivate={(template) => {
          setDeactivating(template);
        }}
      />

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
      />
    </div>
  );
}
