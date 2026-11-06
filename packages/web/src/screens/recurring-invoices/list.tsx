import type { ReactElement, ReactNode } from 'react';

import { ActionMenu, Button, Pill, ResponsiveTable, ROW_LINK_ROW_CLASSES } from '../../components';
import { cx } from '../../lib/cx';
import { formatDate } from '../../lib/dates';
import { EmptyRow, TABLE_CLASSES, TD_CLASSES, TH_CLASSES } from '../settings/section';
import type { RecurringInvoiceTemplate, TemplateReferenceData } from './queries';
import { cadenceLabel } from './vocabulary';

/**
 * One page of templates.
 *
 * `nextRunDate` and `isActive` are read, never derived — both come straight off the
 * response, because the engine that advances them (`packages/server/.../recurring-
 * invoices/`) is the one place that decides what "next" means (D-75, D-76). This table
 * shows what the server last said, and a pause, a resume or a retire changes that by
 * calling back into it, never by predicting the new value locally.
 */
export interface TemplateListProps {
  readonly templates: readonly RecurringInvoiceTemplate[];
  readonly reference: TemplateReferenceData;
  readonly loading: boolean;
  /** Shown instead of the table when there are no templates and nothing is loading. */
  readonly empty: ReactNode;
  /**
   * Templates the user stopped in this session. The API has one `isActive` flag for both
   * paused and stopped (OB-293), so this is the only place a stop is told apart from a
   * pause — and the only reason Resume is withheld from one.
   */
  readonly stoppedIds: ReadonlySet<string>;
  readonly togglePendingId: string | null;
  readonly onEdit: (template: RecurringInvoiceTemplate) => void;
  readonly onToggleActive: (template: RecurringInvoiceTemplate) => void;
  readonly onDeactivate: (template: RecurringInvoiceTemplate) => void;
}

export function TemplateList({
  templates,
  reference,
  loading,
  empty,
  stoppedIds,
  togglePendingId,
  onEdit,
  onToggleActive,
  onDeactivate,
}: TemplateListProps): ReactElement {
  if (templates.length === 0 && !loading) return <>{empty}</>;

  return (
    <ResponsiveTable>
      <table className={TABLE_CLASSES}>
        <caption className="sr-only">Recurring invoices</caption>
        <thead>
          <tr>
            <th scope="col" className={TH_CLASSES}>
              Name
            </th>
            <th scope="col" className={TH_CLASSES}>
              Customer
            </th>
            <th scope="col" className={TH_CLASSES}>
              Cadence
            </th>
            <th scope="col" className={TH_CLASSES}>
              Next run
            </th>
            <th scope="col" className={TH_CLASSES}>
              Last run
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
          {templates.length === 0 && <EmptyRow columns={7}>Loading…</EmptyRow>}
          {templates.map((template) => {
            const stopped = stoppedIds.has(template.id);
            return (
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
                  {reference.contactsById.get(template.contactId)?.displayName ?? 'Unknown contact'}
                </td>
                <td className={TD_CLASSES}>
                  {cadenceLabel(template.frequency, template.intervalCount)}
                </td>
                <td className={cx(TD_CLASSES, 'tabular-nums')}>
                  {template.isActive ? formatDate(template.nextRunDate) : '—'}
                </td>
                <td className={cx(TD_CLASSES, 'tabular-nums')}>
                  {formatDate(template.lastRunDate, 'Not yet')}
                </td>
                <td className={TD_CLASSES}>
                  <Pill tone={template.isActive && !stopped ? 'positive' : 'muted'}>
                    {stopped ? 'Stopped' : template.isActive ? 'Active' : 'Paused'}
                  </Pill>
                </td>
                <td className={cx(TD_CLASSES, 'text-right')}>
                  <div className="relative z-10 flex justify-end gap-1">
                    {!stopped && (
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
                    )}
                    {/* Stopping for good is a menu item that opens a confirmation, not a
                        red button in every row (DS-A3). */}
                    {!stopped && (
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
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </ResponsiveTable>
  );
}
