import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { ConfirmDialog } from './confirm-dialog';

function Harness({
  onConfirm,
  tone = 'danger',
}: {
  onConfirm: () => Promise<unknown> | void;
  tone?: 'danger' | 'primary';
}): ReactElement {
  const [open, setOpen] = useState(true);
  return (
    <>
      <span>{open ? 'is-open' : 'is-closed'}</span>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Void invoice #7?"
        consequence="This reverses $1,500.00 owed by Summit Outfitters."
        confirmLabel="Void invoice"
        tone={tone}
        onConfirm={onConfirm}
      />
    </>
  );
}

describe('ConfirmDialog', () => {
  it('names the action and its consequence, and focuses Cancel for danger', () => {
    render(<Harness onConfirm={() => {}} />);
    expect(screen.getByRole('dialog', { name: 'Void invoice #7?' })).toBeInTheDocument();
    expect(screen.getByText(/reverses \$1,500\.00/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
  });

  it('focuses the confirm button for the primary tone', () => {
    render(<Harness tone="primary" onConfirm={() => {}} />);
    expect(screen.getByRole('button', { name: 'Void invoice' })).toHaveFocus();
  });

  it('ignores a second click while the first confirm is pending', async () => {
    const user = userEvent.setup();
    let resolve: () => void = () => {};
    const onConfirm = vi.fn(
      () =>
        new Promise<void>((r) => {
          resolve = r;
        }),
    );
    render(<Harness onConfirm={onConfirm} />);
    const confirm = screen.getByRole('button', { name: 'Void invoice' });
    await user.click(confirm);
    await user.click(confirm);
    await user.keyboard('{Escape}');
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(confirm).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    expect(screen.getByText('is-open')).toBeInTheDocument();

    resolve();
    expect(await screen.findByText('is-closed')).toBeInTheDocument();
  });

  it('shows a rejection inside the dialog, stays open and re-enables', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn(() => Promise.reject(new Error('nope')));
    render(<Harness onConfirm={onConfirm} />);
    await user.click(screen.getByRole('button', { name: 'Void invoice' }));
    const dialog = screen.getByRole('dialog');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(dialog).toContainElement(screen.getByRole('alert'));
    expect(screen.getByText('is-open')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Void invoice' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled();
  });

  it('closes when onConfirm resolves, and Cancel closes without confirming', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn(() => Promise.resolve());
    const { unmount } = render(<Harness onConfirm={onConfirm} />);
    await user.click(screen.getByRole('button', { name: 'Void invoice' }));
    expect(await screen.findByText('is-closed')).toBeInTheDocument();
    unmount();

    const onConfirm2 = vi.fn();
    render(<Harness onConfirm={onConfirm2} />);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByText('is-closed')).toBeInTheDocument();
    expect(onConfirm2).not.toHaveBeenCalled();
  });
});
