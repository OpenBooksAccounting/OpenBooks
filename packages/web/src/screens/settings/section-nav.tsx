import type { ReactElement } from 'react';
import { useEffect } from 'react';

import { Select } from '../../components';
import { useIsCompact } from '../../lib/use-viewport';

/**
 * In-page navigation for Settings (DS-P4, G-14): a sticky list of anchors beside the
 * sections on desktop, a "Jump to" select on compact where there is no room for a rail.
 *
 * Local to `settings/` rather than a `components/` primitive: only this page is long enough
 * to need it. Promote it if Inventory settings or Dunning grow the same shape.
 */
export interface SectionNavItem {
  /** The element id the anchor targets; also the URL hash (`/settings#fiscal-periods`). */
  readonly id: string;
  readonly label: string;
  /** Items sharing a group render under one heading, in the order given. */
  readonly group: string;
}

export interface SectionNavProps {
  readonly sections: readonly SectionNavItem[];
}

/** Move the viewport and keyboard position to a section, as following its anchor would. */
export function goToSection(id: string): void {
  const target = document.getElementById(id);
  if (target === null) return;
  target.scrollIntoView?.({ block: 'start' });
  target.focus({ preventScroll: true });
}

export function SectionNav({ sections }: SectionNavProps): ReactElement {
  const compact = useIsCompact();

  const jump = (id: string): void => {
    // Keep the URL shareable and the Back button honest; the browser's own hash scroll is
    // not relied on because the target may sit under a scrolling shell container.
    window.history.replaceState(null, '', `#${id}`);
    goToSection(id);
  };

  if (compact) {
    return (
      <div className="flex flex-col gap-1">
        <span className="text-sm font-medium text-text-muted">Jump to</span>
        <Select
          aria-label="Jump to section"
          value={null}
          placeholder="Choose a section"
          options={sections.map((section) => ({ value: section.id, label: section.label }))}
          onValueChange={jump}
        />
      </div>
    );
  }

  const groups = [...new Set(sections.map((section) => section.group))];

  return (
    <nav aria-label="Settings sections" className="flex flex-col gap-4 text-sm">
      {groups.map((group) => (
        <div key={group} className="flex flex-col gap-1">
          <p className="px-2 font-medium text-text-muted">{group}</p>
          <ul className="flex flex-col">
            {sections
              .filter((section) => section.group === group)
              .map((section) => (
                <li key={section.id}>
                  <a
                    href={`#${section.id}`}
                    onClick={(event) => {
                      event.preventDefault();
                      jump(section.id);
                    }}
                    className="block rounded-md px-2 py-1.5 text-text hover:bg-surface-hover"
                  >
                    {section.label}
                  </a>
                </li>
              ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

/**
 * Scroll to `#hash` once the page has rendered. A document opened at `/settings#fiscal-periods`
 * (the error presenter's fix link) loads before React has produced the target, so the
 * browser's native hash scroll finds nothing; and a client-side navigation to the same page
 * with a new hash never triggers it at all.
 */
export function useScrollToHash(hash: string): void {
  useEffect(() => {
    if (hash.length > 1) goToSection(decodeURIComponent(hash.slice(1)));
  }, [hash]);
}
