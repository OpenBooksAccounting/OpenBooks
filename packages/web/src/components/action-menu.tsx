import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import type { ReactElement } from 'react';

import { cx } from '../lib/cx';
import { Button } from './button';

/**
 * The overflow menu for a document's secondary actions (DS-A1, DS-A2).
 *
 * A `tone: 'danger'` item only *colours* the entry. It must not perform the destruction
 * itself: the caller's `onSelect` opens a `ConfirmDialog` (DS-A3 / DS-F3), which is what
 * owns the consequence sentence and the pending/error states. Selecting a menu item closes
 * the menu, so the dialog is opened from a clean focus state.
 *
 * Built on Radix for the parts that are hard to get right — arrow-key roving, typeahead,
 * Escape, focus return to the trigger. The content is portalled, and `z-[60]` sits above
 * the Dialog's `z-50`, so the menu also works when rendered inside a dialog.
 */
export interface ActionMenuItem {
  readonly label: string;
  readonly onSelect: () => void;
  readonly tone?: 'default' | 'danger';
  readonly disabled?: boolean;
}

export interface ActionMenuProps {
  readonly label?: string;
  readonly items: readonly ActionMenuItem[];
  readonly 'aria-label'?: string;
  readonly size?: 'sm' | 'md';
}

export function ActionMenu({
  label = 'More',
  items,
  'aria-label': ariaLabel,
  size = 'md',
}: ActionMenuProps): ReactElement {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button variant="secondary" size={size} aria-label={ariaLabel}>
          {label}
          <span aria-hidden="true">▾</span>
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          className={cx(
            'z-[60] min-w-44 rounded-lg border border-border bg-surface-overlay p-1',
            'shadow-overlay',
          )}
        >
          {items.map((item) => (
            <DropdownMenu.Item
              key={item.label}
              disabled={item.disabled === true}
              onSelect={item.onSelect}
              className={cx(
                // 44px touch target on compact (DS-K), tighter from md.
                'flex min-h-11 cursor-pointer items-center rounded-md px-3 text-base outline-none',
                'md:min-h-8',
                'data-[highlighted]:bg-surface-hover data-[disabled]:pointer-events-none',
                'data-[disabled]:opacity-50',
                item.tone === 'danger' ? 'text-danger-text' : 'text-text',
              )}
            >
              {item.label}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
