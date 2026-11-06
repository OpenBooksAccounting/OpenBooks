import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { useUnsavedChangesGuard } from './use-unsaved-changes-guard';

function fire(): Event {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event;
}

describe('useUnsavedChangesGuard', () => {
  it('prevents unload while dirty', () => {
    renderHook(() => {
      useUnsavedChangesGuard(true);
    });
    expect(fire().defaultPrevented).toBe(true);
  });

  it('does nothing when clean', () => {
    renderHook(() => {
      useUnsavedChangesGuard(false);
    });
    expect(fire().defaultPrevented).toBe(false);
  });

  it('stops guarding when the form becomes clean or unmounts', () => {
    const { rerender, unmount } = renderHook(
      ({ dirty }: { dirty: boolean }) => {
        useUnsavedChangesGuard(dirty);
      },
      { initialProps: { dirty: true } },
    );
    rerender({ dirty: false });
    expect(fire().defaultPrevented).toBe(false);
    rerender({ dirty: true });
    unmount();
    expect(fire().defaultPrevented).toBe(false);
  });
});
