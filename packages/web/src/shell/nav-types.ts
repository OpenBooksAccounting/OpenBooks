/**
 * The nav tree's shape, on its own so `app-shell.tsx` (which renders it) and `nav.ts` (which
 * builds it and answers which item is active) can both depend on it without depending on each
 * other — the pair formed a cycle that `yarn lint:deps` refuses (tsPreCompilationDeps counts
 * type-only edges).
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
