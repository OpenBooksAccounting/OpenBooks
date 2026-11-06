import { useQuery } from '@tanstack/react-query';
import { useCallback } from 'react';

import { api, unwrap } from '../../api';

/**
 * Resolves a user id to the name people know them by (B-7), so a history line reads "Maria
 * Chen" rather than a UUID. Local to reconciliation for now; it is the same lookup
 * `reports/audit.tsx` makes for its actor picker and is a candidate for promotion to `lib`.
 *
 * `GET /v1/members` needs `members.read`, which not every role holding `banking.read` has.
 * A refusal is expected, not an error to show: the name then falls back to a neutral phrase
 * rather than leaving the history unreadable. `retry: false` keeps that 403 from spending
 * three attempts finding out.
 */
export function useMemberName(): (userId: string) => string {
  const query = useQuery({
    queryKey: ['reconciliation', 'members'] as const,
    queryFn: async () => unwrap(await api.GET('/v1/members')),
    retry: false,
  });
  const members = query.data?.members;

  return useCallback(
    (userId: string): string => {
      if (members === undefined) return 'A team member';
      return members.find((member) => member.userId === userId)?.displayName ?? 'Removed user';
    },
    [members],
  );
}
