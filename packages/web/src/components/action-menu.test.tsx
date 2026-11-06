import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { ActionMenu } from './action-menu';
import { Dialog, DialogContent } from './dialog';

describe('ActionMenu', () => {
  it('opens from the keyboard and selects an item', async () => {
    const user = userEvent.setup();
    const onCopy = vi.fn();
    render(
      <ActionMenu
        items={[
          { label: 'Duplicate', onSelect: onCopy },
          { label: 'Void', onSelect: () => {}, tone: 'danger' },
        ]}
      />,
    );
    await user.tab();
    expect(screen.getByRole('button', { name: /More/ })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('menu')).toBeInTheDocument();
    await user.keyboard('{Enter}');
    expect(onCopy).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('styles danger items with the danger text token and keeps a 44px compact target', async () => {
    const user = userEvent.setup();
    render(
      <ActionMenu
        label="Actions"
        items={[
          { label: 'Duplicate', onSelect: () => {} },
          { label: 'Void', onSelect: () => {}, tone: 'danger' },
        ]}
      />,
    );
    await user.click(screen.getByRole('button', { name: /Actions/ }));
    const danger = await screen.findByRole('menuitem', { name: 'Void' });
    expect(danger.className).toContain('text-danger-text');
    expect(danger.className).toContain('min-h-11');
    expect(screen.getByRole('menuitem', { name: 'Duplicate' }).className).not.toContain(
      'text-danger-text',
    );
  });

  it('does not fire a disabled item', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(<ActionMenu items={[{ label: 'Void', onSelect, disabled: true }]} />);
    await user.click(screen.getByRole('button', { name: /More/ }));
    const item = await screen.findByRole('menuitem', { name: 'Void' });
    expect(item).toHaveAttribute('aria-disabled', 'true');
    await user.click(item);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('works inside a Dialog', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <Dialog open>
        <DialogContent title="Doc">
          <ActionMenu items={[{ label: 'Duplicate', onSelect }]} />
        </DialogContent>
      </Dialog>,
    );
    await user.click(screen.getByRole('button', { name: /More/ }));
    await user.click(await screen.findByRole('menuitem', { name: 'Duplicate' }));
    expect(onSelect).toHaveBeenCalledTimes(1);
  });
});
