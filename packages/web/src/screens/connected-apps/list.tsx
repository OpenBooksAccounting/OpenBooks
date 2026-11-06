import type { ReactElement } from 'react';

import {
  Button,
  EmptyState,
  Popover,
  PopoverContent,
  PopoverTrigger,
  ResponsiveTable,
} from '../../components';
import { cx } from '../../lib/cx';
import { formatTimestamp } from '../../lib/dates';
import { TABLE_CLASSES, TD_CLASSES, TH_CLASSES } from '../settings/section';
import { usePermissionWords } from './permission-words';
import type { ConnectedApp } from './queries';

/**
 * One page of the apps the caller has personally authorized. No status pill: unlike
 * `api-keys/list.tsx` and `oauth-clients/list.tsx`, a revoked consent is not a state this
 * list ever shows — `revokeConnectedApp` invalidates this same query on success, so a
 * revoked row simply stops appearing rather than being relabelled.
 */
export interface ConnectedAppListProps {
  readonly apps: readonly ConnectedApp[];
  readonly loading: boolean;
  readonly onRevoke: (app: ConnectedApp) => void;
}

export function ConnectedAppList({ apps, loading, onRevoke }: ConnectedAppListProps): ReactElement {
  const words = usePermissionWords();

  if (apps.length === 0) {
    if (loading) return <p className="text-text-subtle">Loading…</p>;
    return (
      <EmptyState
        title="No connected apps"
        body="When an app asks to use your books and you approve it, it shows up here."
      />
    );
  }

  return (
    <ResponsiveTable>
      <table className={TABLE_CLASSES}>
        <caption className="sr-only">Connected apps</caption>
        <thead>
          <tr>
            <th scope="col" className={TH_CLASSES}>
              App
            </th>
            <th scope="col" className={TH_CLASSES}>
              Access granted
            </th>
            <th scope="col" className={TH_CLASSES}>
              Last used
            </th>
            <th scope="col" className={TH_CLASSES}>
              Authorized
            </th>
            <th scope="col" className={cx(TH_CLASSES, 'text-right')}>
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {apps.map((app) => (
            <tr key={app.clientId}>
              <td className={TD_CLASSES}>{app.name}</td>
              <td className={TD_CLASSES}>
                <AccessSummary scope={app.scope} words={words} />
              </td>
              <td className={cx(TD_CLASSES, 'text-text-muted')}>
                {app.lastUsedAt === null ? 'Never' : formatTimestamp(app.lastUsedAt)}
              </td>
              <td className={cx(TD_CLASSES, 'text-text-muted')}>
                {formatTimestamp(app.consentedAt)}
              </td>
              <td className={cx(TD_CLASSES, 'text-right')}>
                <Button
                  size="sm"
                  aria-label={`Revoke access for ${app.name}`}
                  onClick={() => {
                    onRevoke(app);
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

/** The first two grants in words, the rest behind a popover (G-9). */
function AccessSummary({
  scope,
  words,
}: {
  readonly scope: readonly string[];
  readonly words: (code: string) => string;
}): ReactElement {
  const labels = scope.map(words);
  if (labels.length <= 2) return <span>{labels.join(', ') || 'No access'}</span>;
  const rest = labels.length - 2;
  return (
    <span>
      {labels.slice(0, 2).join(', ')} and{' '}
      <Popover>
        <PopoverTrigger asChild>
          <button type="button" className="text-accent-text underline">
            {rest} more
          </button>
        </PopoverTrigger>
        <PopoverContent className="max-w-form">
          <ul className="flex flex-col gap-1 text-sm text-text">
            {labels.map((label) => (
              <li key={label}>{label}</li>
            ))}
          </ul>
        </PopoverContent>
      </Popover>
    </span>
  );
}
