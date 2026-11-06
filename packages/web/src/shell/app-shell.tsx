import * as DialogPrimitive from '@radix-ui/react-dialog';
import type { ReactElement, ReactNode } from 'react';
import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';

import { Button } from '../components/button';
import { Toaster } from '../components/toast';
import { cx } from '../lib/cx';
import { useTheme } from '../theme/theme';
import { activeNavItem } from './nav';

/**
 * The layout frame: a header carrying the brand, the org indicator, and primary
 * navigation; a content area below it.
 *
 * **No screen lives here.** Auth, chart of accounts, contacts, settings, the journal
 * editor, and the reports are OB-047 through OB-052. What this owns is the frame those
 * six mount into, so that none of them has to render a header and they cannot render six
 * different ones.
 *
 * Two things are *slots* rather than content, because the shell must not acquire a
 * dependency on the API to render:
 *
 * - `orgIndicator` — the active organization, and eventually the switcher. It is spec §5's
 *   most consequential control (switching clears the query cache wholesale — see
 *   `src/query/client.ts`), so it belongs to OB-047 where the session exists. A shell that
 *   fetched the org itself would need a session before it could draw a login screen.
 * - `nav` — the primary destinations. D-25 makes the visible affordances follow the
 *   caller's permission set, which is `GET /v1/me` and therefore OB-047. Passing the items
 *   in keeps that filtering in one place instead of inside this component, where every
 *   future item would have to remember it.
 */
export interface NavItem {
  readonly to: string;
  readonly label: string;
  /**
   * Other locations that belong to this item for highlighting and auto-expand only — a path
   * with an optional query (`/contacts?role=customer`). `to` is where a click goes.
   */
  readonly matches?: readonly string[];
}

/** A labelled run of items inside a section (Settings → Integrations). */
export interface NavSubgroup {
  readonly label: string;
  readonly items: readonly NavItem[];
}

/**
 * A sidebar section (D-UX-8). A section with `items` is a collapsible category whose title is
 * a toggle button, never a link; a section with `to` and no items is a standalone destination
 * (Home) and renders as a plain link. `groups` are named subgroups shown after `items`.
 */
export interface NavSection {
  readonly label: string;
  readonly to?: string;
  readonly items: readonly NavItem[];
  readonly groups?: readonly NavSubgroup[];
}

export interface AppShellProps {
  readonly nav?: readonly NavSection[];
  readonly orgIndicator?: ReactNode;
  /** The signed-in header carries the theme control in its account menu; everything else keeps this one. */
  readonly themeToggle?: boolean;
  readonly children: ReactNode;
}

/** One primary destination. `active` is decided once per render by `activeNavItem`. */
function NavRowLink({
  to,
  label,
  active,
  onNavigate,
}: {
  readonly to: string;
  readonly label: string;
  readonly active: boolean;
  readonly onNavigate?: (() => void) | undefined;
}): ReactElement {
  return (
    <Link
      to={to}
      onClick={onNavigate}
      aria-current={active ? 'page' : undefined}
      className={cx(
        // `min-h-[44px]` — the compact-viewport touch target floor (Initiative R
        // acceptance). It only raises the row on touch-sized rendering; the `py-1.5`
        // keeps the visual density on desktop where the pointer is precise.
        'flex min-h-[44px] items-center rounded-md px-3 py-1.5 text-base transition-colors md:min-h-0',
        active
          ? 'bg-surface-selected font-medium text-text'
          : 'text-text-muted hover:bg-surface-hover hover:text-text',
      )}
    >
      {label}
    </Link>
  );
}

/** Spelled once; wrapped like theme/theme.tsx because a hardened profile throws on read too. */
const COLLAPSED_KEY = 'openbooks.nav.collapsed';

function readCollapsed(): readonly string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

function writeCollapsed(labels: readonly string[]): void {
  try {
    localStorage.setItem(COLLAPSED_KEY, JSON.stringify(labels));
  } catch {
    // The sections still collapse for this session; there is just nothing to remember it with.
  }
}

/**
 * Which sections the user has collapsed. Expanded is the default so a first visit shows every
 * destination, and the section holding the current page is forced open when the location
 * moves into it — a collapsed section must never hide the page you are on.
 *
 * Lives in `AppShell`, above both presentations, so the sidebar and the drawer agree.
 */
function useCollapsedSections(activeSection: string | undefined): {
  readonly isCollapsed: (label: string) => boolean;
  readonly toggle: (label: string) => void;
} {
  const [collapsed, setCollapsed] = useState<readonly string[]>(readCollapsed);

  const update = useCallback((next: readonly string[]) => {
    setCollapsed(next);
    writeCollapsed(next);
  }, []);

  useEffect(() => {
    if (activeSection !== undefined && collapsed.includes(activeSection)) {
      update(collapsed.filter((label) => label !== activeSection));
    }
    // Only a move into a section re-opens it: toggling the active section shut afterwards
    // must stick, so `collapsed` is deliberately not a dependency.
  }, [activeSection]);

  return {
    isCollapsed: (label) => collapsed.includes(label),
    toggle: (label) => {
      update(
        collapsed.includes(label) ? collapsed.filter((l) => l !== label) : [...collapsed, label],
      );
    },
  };
}

/**
 * The primary-navigation list. Extracted (Initiative R, OB-212) so the static sidebar and
 * the compact drawer render *identical* markup from one source — the grouped sections cannot
 * drift between the two presentations. `onNavigate` lets the drawer close itself when a link
 * is followed; the static sidebar passes nothing.
 */
function NavList({
  nav,
  activeTo,
  isCollapsed,
  onToggle,
  onNavigate,
}: {
  readonly nav: readonly NavSection[];
  readonly activeTo: string | undefined;
  readonly isCollapsed: (label: string) => boolean;
  readonly onToggle: (label: string) => void;
  readonly onNavigate?: (() => void) | undefined;
}): ReactElement {
  // Two copies of this list can be mounted at once (sidebar and open drawer), so the
  // `aria-controls` ids are namespaced per instance.
  const prefix = useId();
  const row = (item: NavItem): ReactElement => (
    <li key={item.to}>
      <NavRowLink
        to={item.to}
        label={item.label}
        active={item.to === activeTo}
        onNavigate={onNavigate}
      />
    </li>
  );

  return (
    <ul className="flex flex-col gap-2">
      {nav.map((section) => {
        if (section.to !== undefined && section.items.length === 0) {
          return row({ to: section.to, label: section.label });
        }
        const open = !isCollapsed(section.label);
        const panelId = `${prefix}-${section.label}`;
        return (
          <li key={section.label}>
            <button
              type="button"
              aria-expanded={open}
              aria-controls={panelId}
              onClick={() => {
                onToggle(section.label);
              }}
              className={cx(
                'flex min-h-[44px] w-full items-center justify-between rounded-md px-3 py-1.5 md:min-h-0',
                'text-sm font-medium text-text-muted hover:bg-surface-hover hover:text-text',
              )}
            >
              {section.label}
              <span aria-hidden className="text-text-subtle">
                {open ? '▾' : '▸'}
              </span>
            </button>
            {open && (
              <div id={panelId} className="mt-0.5 pl-2">
                <ul className="flex flex-col gap-0.5">{section.items.map(row)}</ul>
                {(section.groups ?? []).map((group) => (
                  <div key={group.label} className="mt-2">
                    <p className="px-3 py-1 text-sm font-medium text-text-subtle">{group.label}</p>
                    <ul className="flex flex-col gap-0.5">{group.items.map(row)}</ul>
                  </div>
                ))}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function AppShell({
  nav = [],
  orgIndicator,
  themeToggle = true,
  children,
}: AppShellProps): ReactElement {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const hasNav = nav.length > 0;
  const location = useLocation();
  const active = useMemo(() => activeNavItem(nav, location), [nav, location]);
  const { isCollapsed, toggle } = useCollapsedSections(active?.section);
  const list = (onNavigate?: () => void): ReactElement => (
    <NavList
      nav={nav}
      activeTo={active?.to}
      isCollapsed={isCollapsed}
      onToggle={toggle}
      onNavigate={onNavigate}
    />
  );

  return (
    // `h-dvh`, not `h-screen` (`100vh`): on a mobile browser `100vh` is the *address-bar-
    // hidden* height, so a `100vh` shell is taller than the visible viewport and the
    // document itself scrolls — dragging this header (a sibling above `#main`, not inside
    // its scroll region) out of view once `#main` bottoms out. `100dvh` tracks the dynamic
    // viewport, so the shell never exceeds what is visible and there is no document scroll
    // to move the header. `#main` below owns the only scroll.
    <div className="flex h-dvh flex-col bg-canvas text-text">
      {/* Skip link: the sidebar holds every primary destination, so a keyboard user reaches
          the content past all of it on every navigation. */}
      <a
        href="#main"
        className={cx(
          'sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50',
          'focus:rounded-md focus:border focus:border-border focus:bg-surface focus:px-3 focus:py-2',
        )}
      >
        Skip to content
      </a>

      {/* The header spans the viewport; only `main` is held to `max-w-content` (D-UX-4). */}
      <header className="shrink-0 border-b border-border bg-surface">
        <div className="flex h-14 w-full items-center gap-2 px-4 md:gap-4">
          {/* The compact-viewport nav entry point (OB-212). `md:hidden` removes both the
              trigger and — because the drawer content carries it too — the whole off-canvas
              nav on desktop, where the static sidebar below is the navigation. The drawer is
              a Radix Dialog so the focus trap, Esc-to-close, scrim and scroll-lock are the
              same battle-tested primitive the app's other modals use, not a hand-rolled one. */}
          {hasNav && (
            <DialogPrimitive.Root open={drawerOpen} onOpenChange={setDrawerOpen}>
              <DialogPrimitive.Trigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label="Open navigation"
                  className="md:hidden"
                >
                  <span aria-hidden>☰</span>
                </Button>
              </DialogPrimitive.Trigger>
              <DialogPrimitive.Portal>
                <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-scrim md:hidden" />
                <DialogPrimitive.Content
                  aria-describedby={undefined}
                  className={cx(
                    'fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col overflow-y-auto',
                    'border-r border-border bg-surface px-3 py-4 shadow-overlay md:hidden',
                  )}
                >
                  <div className="mb-2 flex items-center justify-between px-3">
                    <DialogPrimitive.Title className="font-semibold tracking-tight text-text">
                      OpenBooks
                    </DialogPrimitive.Title>
                    <DialogPrimitive.Close asChild>
                      <Button variant="ghost" size="sm" aria-label="Close navigation">
                        <span aria-hidden>✕</span>
                      </Button>
                    </DialogPrimitive.Close>
                  </div>
                  <nav aria-label="Primary">{list(() => setDrawerOpen(false))}</nav>
                </DialogPrimitive.Content>
              </DialogPrimitive.Portal>
            </DialogPrimitive.Root>
          )}
          {/* The wordmark yields below `sm`: the header's session controls (org switcher,
              sign out) are fixed-width and cannot shrink, so on a phone the brand is what
              gives — the hamburger and the drawer's own title already carry the identity. */}
          <span className="hidden font-semibold tracking-tight text-text sm:inline">OpenBooks</span>
          <div className="ml-auto flex min-w-0 items-center gap-2">
            {orgIndicator}
            {themeToggle && <ThemeToggle />}
          </div>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {hasNav && (
          <nav
            aria-label="Primary"
            className="hidden w-60 shrink-0 overflow-y-auto border-r border-border bg-surface px-3 py-4 md:block"
          >
            {list()}
          </nav>
        )}

        {/* `overscroll-contain` keeps a rubber-band at the top or bottom of this region from
            chaining out to the document — the other half of keeping the header put on touch. */}
        <main
          id="main"
          className="min-w-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 md:px-6 md:py-6"
        >
          {/* D-UX-4 reverses the earlier "fill the screen" decision: measured on a 1440px
              window, full-width tables and forms left lines of 200+ characters and put a
              form's label a screen away from its control. The scroll region stays full width
              (its scrollbar belongs at the window edge); the content inside is capped and
              centred, and each screen's own `max-w-form|prose` narrows further. */}
          <div className="mx-auto w-full max-w-content">{children}</div>
        </main>
      </div>
      <Toaster />
    </div>
  );
}

/**
 * Lives in the shell rather than in a settings screen because it is the only control that
 * has to be reachable before there is a session — a login form is rendered in whichever
 * theme the user needs to read it.
 */
function ThemeToggle(): ReactElement {
  const { theme, setTheme } = useTheme();
  const next = theme === 'dark' ? 'light' : 'dark';

  return (
    <Button
      variant="ghost"
      size="sm"
      aria-label={`Switch to ${next} theme`}
      onClick={() => {
        setTheme(next);
      }}
    >
      <span aria-hidden>{theme === 'dark' ? '☾' : '☀'}</span>
    </Button>
  );
}
