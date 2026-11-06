import { useQuery } from '@tanstack/react-query';

import { api, unwrap } from '../../api';

/**
 * Permission keys as words (G-9). `GET /v1/permissions` carries a plain-English description
 * per key, but it needs `roles.read`; the person approving an app on the consent screen may
 * not hold it, so a refusal falls back to a phrase built from the key itself rather than
 * showing `journals.write`.
 */
const VERBS: Readonly<Record<string, string>> = {
  read: 'View',
  write: 'Create and change',
  post: 'Post',
  void: 'Void',
  send: 'Send',
  approve: 'Approve',
  reverse: 'Reverse',
  issue: 'Issue',
  review: 'Review',
  manage: 'Manage',
};

export function fallbackPermissionWords(code: string): string {
  const [noun = code, action = ''] = code.split('.');
  const subject = noun.replace(/_/g, ' ');
  const verb = VERBS[action];
  return verb === undefined
    ? `${action.replace(/_/g, ' ')} ${subject}`.trim()
    : `${verb} ${subject}`;
}

/** Strips trailing build tags like "(M3)" or "(INV)" that the catalog keeps for engineers. */
function cleanDescription(description: string): string {
  return description.replace(/\s*\([A-Z0-9-]{1,8}\)\s*$/, '').trim();
}

export function usePermissionWords(): (code: string) => string {
  const catalog = useQuery({
    queryKey: ['connected-apps', 'permission-words'],
    queryFn: async () => unwrap(await api.GET('/v1/permissions')),
    retry: false,
    staleTime: 5 * 60_000,
  });

  const byCode = new Map(
    (catalog.data?.permissions ?? []).map((entry) => [
      entry.code,
      cleanDescription(entry.description),
    ]),
  );
  return (code) => byCode.get(code) ?? fallbackPermissionWords(code);
}
