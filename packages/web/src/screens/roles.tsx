import type { ReactElement } from 'react';
import { useState } from 'react';

import { Button, ErrorBanner, PageHeader } from '../components';
import { RoleList } from './roles/list';
import { RoleEditorDialog } from './roles/role-editor';
import { useRoleList } from './roles/queries';
import type { AssignableRole } from './roles/queries';

/**
 * Custom, per-org role builder (OB-226).
 *
 * The seeded system roles (`isSystem: true`) exist so an org never starts with nothing to
 * assign; a custom role composes any set of permission-catalog keys this org wants to
 * grant together, under one name. Both live in the same list — `GET /v1/roles` draws no
 * distinction — because they are the same kind of thing to a member picker or an invite
 * form: a role to hold, not two separate concepts.
 */
export interface RolesEditorState {
  readonly open: boolean;
  /** The role being edited, or `null` for "New role". */
  readonly roleId: string | null;
}

export function RolesScreen(): ReactElement {
  const [editor, setEditor] = useState<RolesEditorState>({ open: false, roleId: null });

  const list = useRoleList();
  const roles = list.data?.roles ?? [];

  function openEditor(role: AssignableRole | null): void {
    setEditor({ open: true, roleId: role?.id ?? null });
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Roles"
        subtitle="Roles decide what each person can do. Built-in roles are fixed; create your own to fit your team."
        actions={
          <Button
            variant="primary"
            onClick={() => {
              openEditor(null);
            }}
          >
            New role
          </Button>
        }
      />

      {list.error != null && (
        <ErrorBanner
          error={list.error}
          onRetry={() => {
            void list.refetch();
          }}
        />
      )}

      <RoleList roles={roles} loading={list.isPending} onEdit={openEditor} />

      <RoleEditorDialog
        open={editor.open}
        roleId={editor.roleId}
        onOpenChange={(open) => {
          setEditor((previous) => ({ ...previous, open }));
        }}
      />
    </div>
  );
}
