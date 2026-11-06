import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';

/**
 * List filters that live in the URL, so a filtered view survives reload and can be linked.
 * Params equal to their default are omitted to keep URLs short and make "default" have one
 * spelling. `set` uses replace so each keystroke or toggle does not add a history entry.
 */
export function useUrlFilters<T extends Record<string, string>>(
  defaults: T,
): readonly [values: T, set: (patch: Partial<T>) => void, clear: () => void] {
  const [params, setParams] = useSearchParams();

  const values = useMemo(() => {
    const out: Record<string, string> = {};
    for (const key of Object.keys(defaults)) {
      out[key] = params.get(key) ?? defaults[key] ?? '';
    }
    return out as T;
  }, [params, defaults]);

  const set = useCallback(
    (patch: Partial<T>) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [key, value] of Object.entries(patch)) {
            if (typeof value !== 'string') continue;
            if (value === defaults[key]) next.delete(key);
            else next.set(key, value);
          }
          return next;
        },
        { replace: true },
      );
    },
    [setParams, defaults],
  );

  const clear = useCallback(() => {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const key of Object.keys(defaults)) next.delete(key);
        return next;
      },
      { replace: true },
    );
  }, [setParams, defaults]);

  return [values, set, clear] as const;
}
