import { useMemo } from 'react';

import { permissionSet, useIdentity } from './identity';

/**
 * Whether the signed-in user holds a permission, for choosing what to *offer* (D-25).
 *
 * Advisory: the service refuses what it refuses. So while the identity is still loading,
 * or could not be read, the answer is yes — a control that turns out to be refused explains
 * itself, and one that is missing for no visible reason does not.
 */
export function useCan(): (permission: string) => boolean {
  const identity = useIdentity().data ?? null;
  return useMemo(() => {
    if (identity === null) return () => true;
    const held = permissionSet(identity);
    return (permission) => held.has(permission);
  }, [identity]);
}
