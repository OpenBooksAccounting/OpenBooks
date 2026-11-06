import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { FormEvent, ReactElement } from 'react';
import { useId, useState } from 'react';

import { api, expectNoContent, idempotencyHeader, newIdempotencyKey, unwrap } from '../../api';
import type { IdempotentVariables, components } from '../../api';
import {
  ActionMenu,
  Button,
  ConfirmDialog,
  Dialog,
  DialogClose,
  DialogContent,
  ErrorBanner,
  Field,
  FieldLabel,
  Pill,
  ResponsiveTable,
  TextInput,
  useToast,
} from '../../components';
import { cx } from '../../lib/cx';
import {
  EmptyRow,
  Notice,
  SettingsSection,
  TABLE_CLASSES,
  TD_CLASSES,
  TH_CLASSES,
} from './section';
import { preconditionOf } from './support';

/**
 * Dimensions — the reporting axes and their values (OB-050; spec §2.5, ROADMAP D-18,
 * D-29).
 *
 * ## The two things this section exists to keep visible
 *
 * **The bound is eight, and archived axes count against it** (D-29). The server refuses
 * the ninth with a `precondition_failed`, and a screen that only relayed that refusal
 * would teach the limit at the moment it is most annoying to learn — after a user has
 * named an axis and typed its code. So the count is on the heading row from the first
 * axis, and the two facts that make the number surprising (archived ones count; deleting
 * is the only way to free a slot, because archiving is not) are stated before the limit is
 * reached rather than in the error that follows it.
 *
 * **Archive and delete are different operations and are never one control.** A value that
 * journal lines carry cannot be deleted — `fk_jld_value` is `ON DELETE RESTRICT`, and the
 * service turns that into `dimension_value_in_use` — and archiving is the only removal
 * available to it. They are not two words for tidying up: deleting an in-use value would
 * restate every sliced report ever run without moving a single amount, which is dangerous
 * precisely because the trial balance would not change. The delete dialog says so before
 * it is pressed, and when the server refuses it offers the archive that would have
 * worked, rather than leaving the user to find a second button.
 */

/**
 * D-29's bound, restated here because `packages/web` consumes the REST API only and
 * `MAX_DIMENSIONS_PER_ORG` lives in `@openbooks/shared-types`, which this package does not
 * depend on. It is advisory in the same sense `permissions` on `GET /v1/auth/me` is: the
 * server is the authority and refuses the ninth axis under a locking count whatever this
 * screen believes. If the two ever disagree, the refusal is still correct and the counter
 * is merely stale.
 */
const MAX_AXES_PER_ORG = 8;

const DIMENSIONS_QUERY_KEY = ['settings', 'dimensions'] as const;
const valuesQueryKey = (dimensionId: string) =>
  ['settings', 'dimensions', dimensionId, 'values'] as const;

/** Axes top out at eight, so one page is every page; values may genuinely be long. */
const PAGE_LIMIT = 200;

type Dimension = components['schemas']['Dimension'];
type DimensionValue = components['schemas']['DimensionValue'];

type AxisDialog =
  | { readonly kind: 'create' }
  | { readonly kind: 'rename'; readonly dimension: Dimension }
  | { readonly kind: 'delete'; readonly dimension: Dimension };

/**
 * User-facing wording is "dimension" throughout (DS-X4) — the section title, the buttons and
 * the copy. "Axis" survives only in identifiers, where the spec and ROADMAP use it.
 */
export function DimensionsSection(): ReactElement {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [dialog, setDialog] = useState<AxisDialog | null>(null);
  const [openAxisId, setOpenAxisId] = useState<string | null>(null);

  const dimensions = useQuery({
    queryKey: DIMENSIONS_QUERY_KEY,
    /**
     * No `isActive` filter, deliberately. The bound counts archived axes, so a list that
     * hid them would show "7 of 8" to an org the server will refuse at the next create.
     */
    queryFn: async () =>
      unwrap(await api.GET('/v1/dimensions', { params: { query: { limit: PAGE_LIMIT } } })),
  });

  const invalidateAxes = async (): Promise<void> => {
    await queryClient.invalidateQueries({ queryKey: DIMENSIONS_QUERY_KEY });
  };

  const create = useMutation({
    mutationFn: async ({
      idempotencyKey,
      ...body
    }: IdempotentVariables<{ code: string; name: string; description: string | null }>) =>
      unwrap(
        await api.POST('/v1/dimensions', {
          body,
          params: { header: idempotencyHeader(idempotencyKey) },
        }),
      ),
    onSuccess: async (data) => {
      setDialog(null);
      toast.success(`Created the ${data.name} dimension`);
      await invalidateAxes();
    },
  });

  const rename = useMutation({
    mutationFn: async ({
      idempotencyKey,
      dimensionId,
      ...body
    }: IdempotentVariables<{
      dimensionId: string;
      name: string;
      description: string | null;
    }>) =>
      unwrap(
        await api.PATCH('/v1/dimensions/{dimensionId}', {
          body,
          params: { path: { dimensionId }, header: idempotencyHeader(idempotencyKey) },
        }),
      ),
    onSuccess: async (data) => {
      setDialog(null);
      toast.success(`Saved ${data.name}`);
      await invalidateAxes();
    },
  });

  const setArchived = useMutation({
    mutationFn: async ({
      idempotencyKey,
      dimensionId,
      archived,
    }: IdempotentVariables<{ dimensionId: string; archived: boolean; name: string }>) => {
      const params = { path: { dimensionId }, header: idempotencyHeader(idempotencyKey) };
      return archived
        ? unwrap(await api.POST('/v1/dimensions/{dimensionId}/archive', { params }))
        : unwrap(await api.POST('/v1/dimensions/{dimensionId}/unarchive', { params }));
    },
    onSuccess: async (_data, variables) => {
      // Archiving is reversible and unconfirmed, so it toasts with Undo (DS-F1) instead of
      // asking first; the unarchive endpoint is what makes that honest.
      if (variables.archived) {
        toast.success(`Archived ${variables.name}`, {
          undo: {
            run: async () => {
              await setArchived.mutateAsync({
                dimensionId: variables.dimensionId,
                name: variables.name,
                archived: false,
                idempotencyKey: newIdempotencyKey(),
              });
            },
          },
        });
      } else {
        toast.success(`Restored ${variables.name}`);
      }
      await invalidateAxes();
    },
  });

  const remove = useMutation({
    mutationFn: async ({
      idempotencyKey,
      dimensionId,
    }: IdempotentVariables<{ dimensionId: string; name: string }>) =>
      expectNoContent(
        await api.DELETE('/v1/dimensions/{dimensionId}', {
          params: { path: { dimensionId }, header: idempotencyHeader(idempotencyKey) },
        }),
      ),
    onSuccess: async (_data, variables) => {
      setDialog(null);
      toast.success(`Deleted ${variables.name}`);
      await invalidateAxes();
    },
  });

  const axes = dimensions.data?.items ?? [];
  const openAxis = axes.find((axis) => axis.id === openAxisId);
  const archivedCount = axes.filter((axis) => !axis.isActive).length;
  const atLimit = axes.length >= MAX_AXES_PER_ORG;
  const nearLimit = axes.length >= MAX_AXES_PER_ORG - 2;

  return (
    <SettingsSection
      id="dimensions"
      group="Accounting"
      title="Dimensions"
      description="Tag transactions by department, location or project, then slice reports by them."
      actions={
        <>
          <span className="text-sm text-text-muted">
            {String(axes.length)} of {String(MAX_AXES_PER_ORG)} dimensions
            {archivedCount > 0 && ` (${String(archivedCount)} archived)`}
          </span>
          <Button
            variant="primary"
            disabled={atLimit || dimensions.isPending}
            onClick={() => {
              create.reset();
              setDialog({ kind: 'create' });
            }}
          >
            New dimension
          </Button>
        </>
      }
    >
      {dimensions.isError && (
        <ErrorBanner
          error={dimensions.error}
          onRetry={() => {
            void dimensions.refetch();
          }}
        />
      )}

      {nearLimit && (
        <Notice
          tone={atLimit ? 'warning' : 'info'}
          title={
            atLimit
              ? 'You have used all eight dimensions'
              : `${String(MAX_AXES_PER_ORG - axes.length)} more ${
                  MAX_AXES_PER_ORG - axes.length === 1 ? 'dimension' : 'dimensions'
                } can be added`
          }
        >
          Archived dimensions still count toward the limit of eight. Only deleting a dimension that
          has no values frees a slot.
        </Notice>
      )}

      {setArchived.isError && <ErrorBanner error={setArchived.error} />}

      <ResponsiveTable>
        <table className={TABLE_CLASSES}>
          <caption className="sr-only">Dimensions</caption>
          <thead>
            <tr>
              <th scope="col" className={TH_CLASSES}>
                Code
              </th>
              <th scope="col" className={TH_CLASSES}>
                Name
              </th>
              <th scope="col" className={TH_CLASSES}>
                Status
              </th>
              <th scope="col" className={cx(TH_CLASSES, 'text-right')}>
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {axes.length === 0 && (
              <EmptyRow columns={4}>
                {dimensions.isPending
                  ? 'Loading…'
                  : 'No dimensions yet. Entries can still be posted; they just can’t be sliced.'}
              </EmptyRow>
            )}
            {axes.map((axis) => (
              <tr key={axis.id}>
                <td className={cx(TD_CLASSES, 'tabular-nums')}>{axis.code}</td>
                <td className={TD_CLASSES}>
                  <span className="text-text">{axis.name}</span>
                  {axis.description !== null && axis.description !== '' && (
                    <span className="block text-sm text-text-muted">{axis.description}</span>
                  )}
                </td>
                <td className={TD_CLASSES}>
                  <Pill tone={axis.isActive ? 'positive' : 'muted'}>
                    {axis.isActive ? 'Active' : 'Archived'}
                  </Pill>
                </td>
                <td className={cx(TD_CLASSES, 'text-right')}>
                  <div className="flex justify-end gap-1">
                    <Button
                      size="sm"
                      aria-expanded={openAxisId === axis.id}
                      onClick={() => {
                        setOpenAxisId(openAxisId === axis.id ? null : axis.id);
                      }}
                    >
                      Values
                    </Button>
                    <ActionMenu
                      size="sm"
                      aria-label={`Actions for ${axis.name}`}
                      items={[
                        {
                          label: 'Rename',
                          onSelect: () => {
                            rename.reset();
                            setDialog({ kind: 'rename', dimension: axis });
                          },
                        },
                        {
                          label: axis.isActive ? 'Archive' : 'Unarchive',
                          onSelect: () => {
                            setArchived.mutate({
                              dimensionId: axis.id,
                              name: axis.name,
                              archived: axis.isActive,
                              idempotencyKey: newIdempotencyKey(),
                            });
                          },
                        },
                        {
                          label: 'Delete',
                          tone: 'danger',
                          onSelect: () => {
                            remove.reset();
                            setDialog({ kind: 'delete', dimension: axis });
                          },
                        },
                      ]}
                    />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ResponsiveTable>

      {openAxis !== undefined && <DimensionValues key={openAxis.id} dimension={openAxis} />}

      <AxisFormDialog
        title="New dimension"
        description="Give it a code and a name. The code can’t be changed later."
        open={dialog?.kind === 'create'}
        submitLabel="Create dimension"
        pending={create.isPending}
        error={create.error}
        onClose={() => {
          setDialog(null);
        }}
        onSubmit={(values) => {
          create.mutate({ ...values, idempotencyKey: newIdempotencyKey() });
        }}
      />

      <AxisFormDialog
        title="Rename dimension"
        description="You can change the name and description, but not the code."
        open={dialog?.kind === 'rename'}
        submitLabel="Save"
        pending={rename.isPending}
        error={rename.error}
        initial={dialog?.kind === 'rename' ? dialog.dimension : undefined}
        onClose={() => {
          setDialog(null);
        }}
        onSubmit={(values) => {
          if (dialog?.kind !== 'rename') return;
          rename.mutate({
            dimensionId: dialog.dimension.id,
            name: values.name,
            description: values.description,
            idempotencyKey: newIdempotencyKey(),
          });
        }}
      />

      <ConfirmDialog
        open={dialog?.kind === 'delete'}
        onOpenChange={(open) => {
          if (!open) setDialog(null);
        }}
        tone="danger"
        title={dialog?.kind === 'delete' ? `Delete ${dialog.dimension.name}?` : 'Delete dimension'}
        consequence={
          dialog?.kind === 'delete'
            ? `${dialog.dimension.name} will be removed for good. A dimension that still has values can’t be deleted; archive it instead.`
            : ''
        }
        confirmLabel="Delete dimension"
        onConfirm={async () => {
          if (dialog?.kind !== 'delete') return;
          await remove.mutateAsync({
            dimensionId: dialog.dimension.id,
            name: dialog.dimension.name,
            idempotencyKey: newIdempotencyKey(),
          });
        }}
      />
    </SettingsSection>
  );
}

interface AxisFormValues {
  readonly code: string;
  readonly name: string;
  readonly description: string | null;
}

interface AxisFormDialogProps {
  readonly title: string;
  readonly description: string;
  readonly open: boolean;
  readonly submitLabel: string;
  readonly pending: boolean;
  readonly error: unknown;
  readonly initial?: Dimension | undefined;
  readonly onClose: () => void;
  readonly onSubmit: (values: AxisFormValues) => void;
}

/**
 * The create and rename forms are one component because they differ only in whether the
 * code is editable — and the code being immutable after creation is the thing worth
 * showing rather than hiding, so the rename form still renders it, disabled.
 */
function AxisFormDialog({
  title,
  description,
  open,
  submitLabel,
  pending,
  error,
  initial,
  onClose,
  onSubmit,
}: AxisFormDialogProps): ReactElement {
  const formId = useId();
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [seeded, setSeeded] = useState<string | null>(null);

  // Seeded from the row being renamed the first time this dialog opens for it, rather than
  // in an effect: an effect would also fire while the user is typing and undo their edit.
  const seedKey = open ? (initial?.id ?? 'new') : null;
  if (seedKey !== null && seedKey !== seeded) {
    setSeeded(seedKey);
    setCode(initial?.code ?? '');
    setName(initial?.name ?? '');
    setNote(initial?.description ?? '');
  }
  if (seedKey === null && seeded !== null) setSeeded(null);

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    onSubmit({ code: code.trim(), name: name.trim(), description: note.trim() || null });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        title={title}
        description={description}
        footer={
          <>
            <DialogClose asChild>
              <Button>Cancel</Button>
            </DialogClose>
            <Button variant="primary" type="submit" form={formId} loading={pending}>
              {submitLabel}
            </Button>
          </>
        }
        error={error}
      >
        <form id={formId} onSubmit={submit} className="flex flex-col gap-3">
          <Field
            required
            hint={
              initial === undefined
                ? 'A short code like DEPT. It can’t be changed later.'
                : undefined
            }
          >
            <FieldLabel>Code</FieldLabel>
            <TextInput
              value={code}
              disabled={initial !== undefined}
              onChange={(event) => {
                setCode(event.target.value);
              }}
            />
          </Field>
          <Field required>
            <FieldLabel>Name</FieldLabel>
            <TextInput
              value={name}
              onChange={(event) => {
                setName(event.target.value);
              }}
            />
          </Field>
          <Field>
            <FieldLabel>Description</FieldLabel>
            <TextInput
              value={note}
              onChange={(event) => {
                setNote(event.target.value);
              }}
            />
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type ValueDialog =
  | { readonly kind: 'create' }
  | { readonly kind: 'rename'; readonly value: DimensionValue }
  | { readonly kind: 'delete'; readonly value: DimensionValue }
  // Reached from a refused delete: the value is in use, so archiving is the only removal.
  | { readonly kind: 'archive-instead'; readonly value: DimensionValue };

function DimensionValues({ dimension }: { readonly dimension: Dimension }): ReactElement {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [dialog, setDialog] = useState<ValueDialog | null>(null);
  const [draftCode, setDraftCode] = useState('');
  const [draftName, setDraftName] = useState('');

  const queryKey = valuesQueryKey(dimension.id);

  const values = useQuery({
    queryKey,
    queryFn: async () =>
      unwrap(
        await api.GET('/v1/dimensions/{dimensionId}/values', {
          params: { path: { dimensionId: dimension.id }, query: { limit: PAGE_LIMIT } },
        }),
      ),
  });

  const invalidate = async (): Promise<void> => {
    await queryClient.invalidateQueries({ queryKey });
  };

  const create = useMutation({
    mutationFn: async ({
      idempotencyKey,
      ...body
    }: IdempotentVariables<{ code: string; name: string }>) =>
      unwrap(
        await api.POST('/v1/dimensions/{dimensionId}/values', {
          body,
          params: {
            path: { dimensionId: dimension.id },
            header: idempotencyHeader(idempotencyKey),
          },
        }),
      ),
    onSuccess: async (data) => {
      setDialog(null);
      toast.success(`Added ${data.name}`);
      await invalidate();
    },
  });

  const rename = useMutation({
    mutationFn: async ({
      idempotencyKey,
      valueId,
      ...body
    }: IdempotentVariables<{ valueId: string; name: string }>) =>
      unwrap(
        await api.PATCH('/v1/dimension-values/{valueId}', {
          body,
          params: { path: { valueId }, header: idempotencyHeader(idempotencyKey) },
        }),
      ),
    onSuccess: async (data) => {
      setDialog(null);
      toast.success(`Saved ${data.name}`);
      await invalidate();
    },
  });

  const setArchived = useMutation({
    mutationFn: async ({
      idempotencyKey,
      valueId,
      archived,
    }: IdempotentVariables<{ valueId: string; archived: boolean; name: string }>) => {
      const params = { path: { valueId }, header: idempotencyHeader(idempotencyKey) };
      return archived
        ? unwrap(await api.POST('/v1/dimension-values/{valueId}/archive', { params }))
        : unwrap(await api.POST('/v1/dimension-values/{valueId}/unarchive', { params }));
    },
    onSuccess: async (_data, variables) => {
      setDialog(null);
      if (variables.archived) {
        toast.success(`Archived ${variables.name}`, {
          undo: {
            run: async () => {
              await setArchived.mutateAsync({
                valueId: variables.valueId,
                name: variables.name,
                archived: false,
                idempotencyKey: newIdempotencyKey(),
              });
            },
          },
        });
      } else {
        toast.success(`Restored ${variables.name}`);
      }
      await invalidate();
    },
  });

  const remove = useMutation({
    mutationFn: async ({
      idempotencyKey,
      valueId,
    }: IdempotentVariables<{ valueId: string; name: string }>) =>
      expectNoContent(
        await api.DELETE('/v1/dimension-values/{valueId}', {
          params: { path: { valueId }, header: idempotencyHeader(idempotencyKey) },
        }),
      ),
    onSuccess: async (_data, variables) => {
      setDialog(null);
      toast.success(`Deleted ${variables.name}`);
      await invalidate();
    },
  });

  const items = values.data?.items ?? [];

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border bg-surface-sunken p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-text">
          Values on {dimension.name}{' '}
          <span className="text-sm font-normal tabular-nums text-text-muted">{dimension.code}</span>
        </h3>
        <Button
          disabled={!dimension.isActive}
          onClick={() => {
            create.reset();
            setDraftCode('');
            setDraftName('');
            setDialog({ kind: 'create' });
          }}
        >
          New value
        </Button>
      </div>

      {!dimension.isActive && (
        <Notice tone="info">
          This dimension is archived, so it takes no new values or tags. Anything already tagged is
          unchanged.
        </Notice>
      )}

      {values.isError && (
        <ErrorBanner
          error={values.error}
          onRetry={() => {
            void values.refetch();
          }}
        />
      )}
      {setArchived.isError && dialog?.kind !== 'archive-instead' && (
        <ErrorBanner error={setArchived.error} />
      )}

      <ResponsiveTable>
        <table className={TABLE_CLASSES}>
          <caption className="sr-only">Values on {dimension.name}</caption>
          <thead>
            <tr>
              <th scope="col" className={TH_CLASSES}>
                Code
              </th>
              <th scope="col" className={TH_CLASSES}>
                Name
              </th>
              <th scope="col" className={TH_CLASSES}>
                Status
              </th>
              <th scope="col" className={cx(TH_CLASSES, 'text-right')}>
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 && (
              <EmptyRow columns={4}>
                {values.isPending ? 'Loading…' : 'No values on this dimension yet.'}
              </EmptyRow>
            )}
            {items.map((value) => (
              <tr key={value.id}>
                <td className={cx(TD_CLASSES, 'tabular-nums')}>{value.code}</td>
                <td className={TD_CLASSES}>{value.name}</td>
                <td className={TD_CLASSES}>
                  <Pill tone={value.isActive ? 'positive' : 'muted'}>
                    {value.isActive ? 'Active' : 'Archived'}
                  </Pill>
                </td>
                <td className={cx(TD_CLASSES, 'text-right')}>
                  <div className="flex justify-end gap-1">
                    <ActionMenu
                      size="sm"
                      aria-label={`Actions for ${value.name}`}
                      items={[
                        {
                          label: 'Rename',
                          onSelect: () => {
                            rename.reset();
                            setDraftName(value.name);
                            setDialog({ kind: 'rename', value });
                          },
                        },
                        // Archive and delete stay separate items: archiving is the only
                        // removal a value in use has, and deleting one is refused by a
                        // foreign key rather than by anyone's care.
                        {
                          label: value.isActive ? 'Archive' : 'Unarchive',
                          onSelect: () => {
                            setArchived.mutate({
                              valueId: value.id,
                              name: value.name,
                              archived: value.isActive,
                              idempotencyKey: newIdempotencyKey(),
                            });
                          },
                        },
                        {
                          label: 'Delete',
                          tone: 'danger',
                          onSelect: () => {
                            remove.reset();
                            setDialog({ kind: 'delete', value });
                          },
                        },
                      ]}
                    />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ResponsiveTable>

      {values.data?.nextCursor != null && (
        <Notice tone="info">Showing the first {String(PAGE_LIMIT)} values on this axis.</Notice>
      )}

      <ValueFormDialog
        title="New value"
        open={dialog?.kind === 'create'}
        submitLabel="Add value"
        pending={create.isPending}
        error={create.error}
        code={draftCode}
        name={draftName}
        onCodeChange={setDraftCode}
        onNameChange={setDraftName}
        onClose={() => {
          setDialog(null);
        }}
        onSubmit={() => {
          create.mutate({
            code: draftCode.trim(),
            name: draftName.trim(),
            idempotencyKey: newIdempotencyKey(),
          });
        }}
      />

      <ValueFormDialog
        title="Rename value"
        open={dialog?.kind === 'rename'}
        submitLabel="Save"
        pending={rename.isPending}
        error={rename.error}
        codeReadOnly={dialog?.kind === 'rename' ? dialog.value.code : ''}
        code={dialog?.kind === 'rename' ? dialog.value.code : ''}
        name={draftName}
        onCodeChange={setDraftCode}
        onNameChange={setDraftName}
        onClose={() => {
          setDialog(null);
        }}
        onSubmit={() => {
          if (dialog?.kind !== 'rename') return;
          rename.mutate({
            valueId: dialog.value.id,
            name: draftName.trim(),
            idempotencyKey: newIdempotencyKey(),
          });
        }}
      />

      <ConfirmDialog
        open={dialog?.kind === 'delete'}
        // A refused delete hands over to the archive dialog (below); that hand-off must not be
        // undone by this dialog closing itself afterwards.
        onOpenChange={(open) => {
          if (!open) setDialog((current) => (current?.kind === 'delete' ? null : current));
        }}
        tone="danger"
        title={dialog?.kind === 'delete' ? `Delete ${dialog.value.name}?` : 'Delete value'}
        consequence={
          dialog?.kind === 'delete'
            ? `${dialog.value.name} will be removed for good. This only works if no entry uses it.`
            : ''
        }
        confirmLabel="Delete value"
        onConfirm={async () => {
          if (dialog?.kind !== 'delete') return;
          const target = dialog.value;
          try {
            await remove.mutateAsync({
              valueId: target.id,
              name: target.name,
              idempotencyKey: newIdempotencyKey(),
            });
          } catch (error) {
            // `dimension_value_in_use` is the server's stable token for "entries carry this
            // value", the one case where archiving is the only removal there is — so offer
            // that instead of leaving the user with a refusal.
            if (preconditionOf(error) === 'dimension_value_in_use') {
              setDialog({ kind: 'archive-instead', value: target });
              return;
            }
            throw error;
          }
        }}
      />

      <ConfirmDialog
        open={dialog?.kind === 'archive-instead'}
        onOpenChange={(open) => {
          if (!open) setDialog(null);
        }}
        title={
          dialog?.kind === 'archive-instead' ? `Archive ${dialog.value.name}?` : 'Archive value'
        }
        consequence="Entries use this value, so it can’t be deleted. Archiving keeps them as they are and stops offering it for new tags."
        confirmLabel="Archive instead"
        onConfirm={async () => {
          if (dialog?.kind !== 'archive-instead') return;
          await setArchived.mutateAsync({
            valueId: dialog.value.id,
            name: dialog.value.name,
            archived: true,
            idempotencyKey: newIdempotencyKey(),
          });
        }}
      />
    </div>
  );
}

interface ValueFormDialogProps {
  readonly title: string;
  readonly open: boolean;
  readonly submitLabel: string;
  readonly pending: boolean;
  readonly error: unknown;
  readonly code: string;
  readonly codeReadOnly?: string;
  readonly name: string;
  readonly onCodeChange: (value: string) => void;
  readonly onNameChange: (value: string) => void;
  readonly onClose: () => void;
  readonly onSubmit: () => void;
}

function ValueFormDialog({
  title,
  open,
  submitLabel,
  pending,
  error,
  code,
  codeReadOnly,
  name,
  onCodeChange,
  onNameChange,
  onClose,
  onSubmit,
}: ValueFormDialogProps): ReactElement {
  const formId = useId();
  const immutable = codeReadOnly !== undefined;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        title={title}
        description="A value is one choice within this dimension. Its code can’t be changed later."
        error={error}
        footer={
          <>
            <DialogClose asChild>
              <Button>Cancel</Button>
            </DialogClose>
            <Button variant="primary" type="submit" form={formId} loading={pending}>
              {submitLabel}
            </Button>
          </>
        }
      >
        <form
          id={formId}
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit();
          }}
        >
          <Field
            required
            hint={immutable ? undefined : 'A short code like SALES. It can’t be changed later.'}
          >
            <FieldLabel>Code</FieldLabel>
            <TextInput
              value={code}
              disabled={immutable}
              onChange={(event) => {
                onCodeChange(event.target.value);
              }}
            />
          </Field>
          <Field required>
            <FieldLabel>Name</FieldLabel>
            <TextInput
              value={name}
              onChange={(event) => {
                onNameChange(event.target.value);
              }}
            />
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  );
}
