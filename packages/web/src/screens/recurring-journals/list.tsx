import type { ReactElement, ReactNode } from 'react';

import { ActionMenu, Button, Pill, ResponsiveTable, ROW_LINK_ROW_CLASSES } from '../../components';
import { cx } from '../../lib/cx';
import { formatDate } from '../../lib/dates';
import { EmptyRow, TABLE_CLASSES, TD_CLASSES, TH_CLASSES } from '../settings/section';
import type { RecurringJournalTemplate } from './queries';
import { MATERIALIZATION_MODE_LABELS, cadenceLabel } from './vocabulary';

/**
 * One page of templates — `recurring-invoices/list.tsx`'s shape, without a customer
 * column: a GL template names no single counterparty of its own (`contactId` is a
 * per-*line* field, `queries.ts`'s header explains why), so there is nothing here to show
 * one contact for.
 *
 * `nextRunDate` and `isActive` are read, never derived — both come straight off the
 * response, because the engine that advances them
 * (`packages/server/.../recurring-journals/engine.ts`) is the one place that decides what
 * "next" means (D-90). This table shows what the server last said, and a pause, a resume
 * or a stop changes that by calling back into it, never by predicting the new value
 * locally.
 */
export interface TemplateListProps {
  readonly templates: readonly RecurringJournalTemplate[];
  readonly loading: boolean;
  /** Shown instead of the table when there are no templates and nothing is loading. */
  readonly empty: ReactNode;
  readonly togglePendingId: string | null;
  readonly onEdit: (template: RecurringJournalTemplate) => void;
  readonly onToggleActive: (template: RecurringJournalTemplate) => void;
  readonly onDeactivate: (template: RecurringJournalTemplate) => void;
}

export function TemplateList({
  templates,
  loading,
  empty,
  togglePendingId,
  onEdit,
  onToggleActive,
  onDeactivate,
}: TemplateListProps): ReactElement {
  if (templates.length === 0 && !loading) return <>{empty}</>;

  return (
    <ResponsiveTable>
      <table className={TABLE_CLASSES}>
        <caption className="sr-only">Recurring journals</caption>
        <thead>
          <tr>
            <th scope="col" className={TH_CLASSES}>
              Name
            </th>
            <th scope="col" className={TH_CLASSES}>
              Cadence
            </th>
            <th scope="col" className={TH_CLASSES}>
              Creates
            </th>
            <th scope="col" className={TH_CLASSES}>
              Next run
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
          {templates.length === 0 && <EmptyRow columns={6}>Loading…</EmptyRow>}
          {templates.map((template) => (
            <tr key={template.id} className={ROW_LINK_ROW_CLASSES}>
              <td className={TD_CLASSES}>
                {/* The name is the row's one real control; its ::after stretches over the
                    row so the whole row opens the editor (DS-P2). The buttons at the end
                    sit above that overlay with `relative z-10`. */}
                <button
                  type="button"
                  onClick={() => {
                    onEdit(template);
                  }}
                  className="rounded-sm text-left text-accent-text after:absolute after:inset-0 after:content-[''] hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
                >
                  {template.name}
                </button>
                {template.memo !== null && template.memo !== '' && (
                  <span className="block text-sm text-text-muted">{template.memo}</span>
                )}
              </td>
              <td className={TD_CLASSES}>
                {cadenceLabel(template.frequency, template.intervalCount)}
              </td>
              <td className={TD_CLASSES}>
                {MATERIALIZATION_MODE_LABELS[template.materializationMode]}
              </td>
              <td className={cx(TD_CLASSES, 'tabular-nums')}>
                {template.isActive ? formatDate(template.nextRunDate) : '—'}
              </td>
              <td className={TD_CLASSES}>
                <Pill tone={template.isActive ? 'positive' : 'muted'}>
                  {template.isActive ? 'Active' : 'Paused'}
                </Pill>
              </td>
              <td className={cx(TD_CLASSES, 'text-right')}>
                <div className="relative z-10 flex justify-end gap-1">
                  <Button
                    size="sm"
                    loading={togglePendingId === template.id}
                    aria-label={`${template.isActive ? 'Pause' : 'Resume'} ${template.name}`}
                    onClick={() => {
                      onToggleActive(template);
                    }}
                  >
                    {template.isActive ? 'Pause' : 'Resume'}
                  </Button>
                  {/* Stopping for good is a menu item that opens a confirmation, not a
                      red button in every row (DS-A3). */}
                  <ActionMenu
                    size="sm"
                    aria-label={`More actions for ${template.name}`}
                    items={[
                      {
                        label: 'Stop repeating…',
                        tone: 'danger',
                        onSelect: () => {
                          onDeactivate(template);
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
  );
}
