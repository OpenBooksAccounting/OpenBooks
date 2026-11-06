import { useEffect } from 'react';

/**
 * Asks the browser to confirm before a dirty form is lost to a reload, tab close, or
 * external navigation.
 *
 * `beforeunload` only. In-app navigation is NOT blocked: `App.tsx` mounts a plain
 * `<BrowserRouter>` (see its header on why not `createBrowserRouter`), and react-router's
 * `useBlocker` throws outside a data router. Blocking client-side navigation needs that
 * migration, which is the orchestrator's call.
 */
export function useUnsavedChangesGuard(dirty: boolean): void {
  useEffect(() => {
    if (!dirty) return undefined;
    const onBeforeUnload = (event: BeforeUnloadEvent): void => {
      event.preventDefault();
      // Legacy browsers need returnValue set to show the prompt.
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);
}
