import type { ReactElement } from 'react';
import { useState } from 'react';

import { newIdempotencyKey } from '../api';
import type { CallerIdentity } from '../auth/identity';
import { useSignOut } from '../auth/sign-out';
import { Button, Popover, PopoverContent, PopoverTrigger } from '../components';
import { roleLabel } from '../lib/vocab';
import { useTheme } from '../theme/theme';

/**
 * Who is signed in, and the controls that belong to *them* rather than to the books: theme,
 * adding an organization, signing out (audit G-22, D-UX-8). Replaces a bare "Sign out" and a
 * glyph-only theme button, neither of which said whose session it was — which matters most to
 * an accountant who works in several clients' books.
 *
 * A popover of plain buttons rather than a menu role: it holds identity text as well as
 * actions, and the actions open a dialog and a mutation, which a roving-focus menu handles
 * badly (focus has to return to a trigger that is closing).
 */
export interface AccountMenuProps {
  readonly identity: CallerIdentity;
  readonly onNewOrganization: () => void;
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? [parts[0], parts[parts.length - 1]] : [parts[0]];
  return letters.map((part) => part?.charAt(0).toUpperCase() ?? '').join('') || '?';
}

const ITEM_CLASSES =
  'flex min-h-[44px] w-full items-center rounded-md px-2 py-1.5 text-left text-base ' +
  'text-text hover:bg-surface-hover md:min-h-0 disabled:opacity-60';

export function AccountMenu({ identity, onNewOrganization }: AccountMenuProps): ReactElement {
  const [open, setOpen] = useState(false);
  const { theme, setTheme } = useTheme();
  const signOut = useSignOut();
  const next = theme === 'dark' ? 'light' : 'dark';

  const membership = identity.memberships.find((m) => m.org.id === identity.activeOrgId);
  const role = membership === undefined ? null : roleLabel(membership.roleCode);
  const { displayName, email } = identity.user;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" aria-label="Account menu" className="shrink-0">
          <span
            aria-hidden
            className="flex h-5 w-5 items-center justify-center rounded-full bg-surface-selected text-sm font-medium text-text"
          >
            {initials(displayName)}
          </span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64">
        <div className="border-b border-border px-2 pb-2">
          <p className="truncate font-medium text-text">{displayName}</p>
          <p className="truncate text-sm text-text-muted">{email}</p>
          {membership !== undefined && (
            <p className="truncate text-sm text-text-muted">
              {role === 'Unknown' ? membership.roleCode : role} at {membership.org.name}
            </p>
          )}
        </div>
        <div className="flex flex-col pt-1">
          <button
            type="button"
            className={ITEM_CLASSES}
            onClick={() => {
              setTheme(next);
            }}
          >
            {next === 'dark' ? 'Dark theme' : 'Light theme'}
          </button>
          <button
            type="button"
            className={ITEM_CLASSES}
            onClick={() => {
              setOpen(false);
              onNewOrganization();
            }}
          >
            New organization
          </button>
          <button
            type="button"
            className={ITEM_CLASSES}
            disabled={signOut.isPending}
            onClick={() => {
              // Minted where the intent is formed so a double click replays, not repeats.
              signOut.mutate({ idempotencyKey: newIdempotencyKey() });
            }}
          >
            Sign out
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
