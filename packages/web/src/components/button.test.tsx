import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { Button } from './button';

describe('Button', () => {
  it('defaults to type="button" so a form button never submits by accident', () => {
    render(<Button>Add line</Button>);
    expect(screen.getByRole('button', { name: 'Add line' })).toHaveAttribute('type', 'button');
  });

  it('while loading is disabled, aria-busy, and ignores clicks', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <Button loading onClick={onClick}>
        Post
      </Button>,
    );

    const button = screen.getByRole('button', { name: 'Post' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');

    await user.click(button);
    button.click();
    expect(onClick).not.toHaveBeenCalled();
  });

  it('is not busy and still clickable when not loading', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Post</Button>);

    const button = screen.getByRole('button', { name: 'Post' });
    expect(button).not.toHaveAttribute('aria-busy');
    await user.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
