import { useEffect, useRef, useState } from 'react';

/**
 * A search box that types instantly and searches after a pause, for a list the server
 * filters. `value` stays the truth: when it changes from outside — Clear filters, the Back
 * button — the box follows it.
 */
export function useDebouncedText(
  value: string,
  onSettled: (next: string) => void,
  delayMs = 250,
): readonly [text: string, setText: (next: string) => void] {
  const [draft, setDraft] = useState<string | null>(null);
  const settle = useRef(onSettled);
  useEffect(() => {
    settle.current = onSettled;
  });

  useEffect(() => {
    if (draft === null) return;
    const timer = setTimeout(() => {
      settle.current(draft);
      setDraft(null);
    }, delayMs);
    return () => {
      clearTimeout(timer);
    };
  }, [draft, delayMs]);

  return [draft ?? value, setDraft];
}
