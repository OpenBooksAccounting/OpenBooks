import type { ReactElement } from 'react';
import { useState } from 'react';

import { newIdempotencyKey } from '../../api';
import { Button, ConfirmDialog, Pill, ResponsiveTable, useToast } from '../../components';
import { cx } from '../../lib/cx';
import { EmptyRow, TABLE_CLASSES, TD_CLASSES, TH_CLASSES } from '../settings/section';
import type { AssignableRole } from './queries';
import { useDeleteRole } from './queries';

/**
 * Every role this org may grant — seeded system roles and this org's custom ones,
 * together (`GET /v1/roles`'s own shape draws no distinction). `isSystem` is the only
 * thing that changes what a row offers: a system role's permissions ship with the
 * product, so it gets a view-only editor and no delete at all, never a disabled button
 * with no explanation.
 */
export interface RoleListProps {
  readonly roles: readonly AssignableRole[];
  readonly loading: boolean;
  readonly onEdit: (role: AssignableRole) => void;
}

export function RoleList({ roles, loading, onEdit }: RoleListProps): ReactElement {
  const [pendingDelete, setPendingDelete] = useState<AssignableRole | null>(null);
  const remove = useDeleteRole();
  const toast = useToast();

  return (
    <>
      <ResponsiveTable>
        <table className={TABLE_CLASSES}>
          <caption className="sr-only">Roles</caption>
          <thead>
            <tr>
              <th scope="col" className={TH_CLASSES}>
                Name
              </th>
              <th scope="col" className={TH_CLASSES}>
                Description
              </th>
              <th scope="col" className={TH_CLASSES}>
                Type
              </th>
              <th scope="col" className={cx(TH_CLASSES, 'text-right')}>
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {roles.length === 0 && (
              <EmptyRow columns={4}>{loading ? 'Loading…' : 'No roles yet.'}</EmptyRow>
            )}
            {roles.map((role) => (
              <tr key={role.id}>
                <td className={TD_CLASSES}>{role.name}</td>
                <td className={cx(TD_CLASSES, 'text-text-muted')}>{role.description}</td>
                <td className={TD_CLASSES}>
                  <Pill tone={role.isSystem ? 'neutral' : 'accent'}>
                    {role.isSystem ? 'System' : 'Custom'}
                  </Pill>
                </td>
                <td className={cx(TD_CLASSES, 'text-right')}>
                  <div className="flex justify-end gap-2">
                    <Button
                      size="sm"
                      aria-label={`${role.isSystem ? 'View' : 'Edit'} ${role.name}`}
                      onClick={() => {
                        onEdit(role);
                      }}
                    >
                      {role.isSystem ? 'View' : 'Edit'}
                    </Button>
                    {!role.isSystem && (
                      <Button
                        size="sm"
                        aria-label={`Delete ${role.name}`}
                        onClick={() => {
                          setPendingDelete(role);
                        }}
                      >
                        Delete
                      </Button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ResponsiveTable>

      {/* DS-A3 / DS-F3: delete is a secondary row button that confirms; the danger styling
          lives only in the dialog. */}
      <ConfirmDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null);
        }}
        title="Delete role"
        tone="danger"
        confirmLabel="Delete role"
        consequence={`Delete the role “${pendingDelete?.name ?? 'this role'}”? It can’t be deleted while anyone still holds it.`}
        onConfirm={async () => {
          if (pendingDelete === null) return;
          await remove.mutateAsync({
            roleId: pendingDelete.id,
            idempotencyKey: newIdempotencyKey(),
          });
          toast.success('Role deleted');
        }}
      />
    </>
  );
}
