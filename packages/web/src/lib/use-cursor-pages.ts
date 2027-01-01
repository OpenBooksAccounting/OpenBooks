import { useCallback, useState } from 'react';

/**
 * "Previous" over an API that only knows "next" (D-21).
 *
 * The server hands out a cursor to the following page and nothing to the one before, so the
 * way back is the trail of cursors already followed. `key` is everything that decides the
 * order and the contents — filters, sort, page size. When it changes the trail is for a
 * different list, so the page is the first one again; comparing during render rather than in
 * an effect means the old cursor is never sent with the new filters.
 */
export function useCursorPages(key: string): {
  readonly cursor: string | undefined;
  /** Zero-based. */
  readonly page: number;
  readonly next: (nextCursor: string) => void;
  readonly previous: () => void;
} {
  const [trail, setTrail] = useState<{ readonly key: string; readonly cursors: string[] }>({
    key,
    cursors: [],
  });
  const cursors = trail.key === key ? trail.cursors : [];

  const next = useCallback(
    (nextCursor: string) => {
      setTrail((current) => ({
        key,
        cursors: [...(current.key === key ? current.cursors : []), nextCursor],
      }));
    },
    [key],
  );
  const previous = useCallback(() => {
    setTrail((current) => ({
      key,
      cursors: current.key === key ? current.cursors.slice(0, -1) : [],
    }));
  }, [key]);

  return { cursor: cursors.at(-1), page: cursors.length, next, previous };
}
