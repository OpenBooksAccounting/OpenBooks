import type { ReactElement } from 'react';

import { Button, EmptyState, Pill, ResponsiveTable } from '../../components';
import { cx } from '../../lib/cx';
import { formatTimestamp } from '../../lib/dates';
import { TABLE_CLASSES, TD_CLASSES, TH_CLASSES } from '../settings/section';
import type { ApiKey, AssignableRole } from './queries';

/**
 * One page of the org's API keys, revoked ones included (`ApiKeyPage`'s own words) — a
 * management view, not a live-credential list. Never the secret itself: `ApiKey` has no
 * `key` field at all, only `keyPrefix` — the full opaque value exists on the wire exactly
 * once, at creation, and this table is not that moment.
 */
export interface ApiKeyListProps {
  readonly keys: readonly ApiKey[];
  readonly rolesById: ReadonlyMap<string, AssignableRole>;
  readonly loading: boolean;
  readonly onRevoke: (key: ApiKey) => void;
  readonly onIssue: () => void;
  readonly canIssue: boolean;
}

export function ApiKeyList({
  keys,
  rolesById,
  loading,
  onRevoke,
  onIssue,
  canIssue,
}: ApiKeyListProps): ReactElement {
  if (keys.length === 0) {
    if (loading) return <p className="text-text-subtle">Loading…</p>;
    return (
      <EmptyState
        title="No API keys yet"
        body={
          canIssue
            ? 'Issue a key to let a script or integration read and write your books.'
            : 'Keys act with one of your roles, and there are no roles to choose from yet.'
        }
        action={
          canIssue ? (
            <Button variant="primary" onClick={onIssue}>
              Issue a key
            </Button>
          ) : undefined
        }
      />
    );
  }

  return (
    <ResponsiveTable>
      <table className={TABLE_CLASSES}>
        <caption className="sr-only">API keys</caption>
        <thead>
          <tr>
            <th scope="col" className={TH_CLASSES}>
              Name
            </th>
            <th scope="col" className={TH_CLASSES}>
              Key
            </th>
            <th scope="col" className={TH_CLASSES}>
              Role
            </th>
            <th scope="col" className={TH_CLASSES}>
              Last used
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
          {keys.map((key) => (
            <tr key={key.id}>
              <td className={TD_CLASSES}>{key.name}</td>
              <td className={cx(TD_CLASSES, 'font-mono text-sm text-text-muted')}>
                {key.keyPrefix}…
              </td>
              <td className={TD_CLASSES}>{rolesById.get(key.roleId)?.name ?? 'Unknown role'}</td>
              <td className={cx(TD_CLASSES, 'text-text-muted')}>
                {key.lastUsedAt === null ? 'Never' : formatTimestamp(key.lastUsedAt)}
              </td>
              <td className={TD_CLASSES}>
                <Pill tone={key.revokedAt === null ? 'positive' : 'muted'}>
                  {key.revokedAt === null ? 'Active' : 'Revoked'}
                </Pill>
              </td>
              <td className={cx(TD_CLASSES, 'text-right')}>
                <Button
                  size="sm"
                  disabled={key.revokedAt !== null}
                  aria-label={`Revoke ${key.name}`}
                  onClick={() => {
                    onRevoke(key);
                  }}
                >
                  Revoke
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </ResponsiveTable>
  );
}
