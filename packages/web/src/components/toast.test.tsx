import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Toaster, ToastProvider, useToast, type ToastOptions } from './toast';

function Harness({
  kind,
  message,
  options,
}: {
  kind: 'success' | 'error';
  message: string;
  options?: ToastOptions;
}): ReactElement {
  const toast = useToast();
  return (
    <button
      onClick={() => {
        if (kind === 'success') toast.success(message, options);
        else toast.error(message);
      }}
    >
      fire {message}
    </button>
  );
}

function mount(ui: ReactElement) {
  return render(
    <ToastProvider>
      {ui}
      <Toaster />
    </ToastProvider>,
  );
}

afterEach(() => {
  vi.useRealTimers();
});

describe('Toast', () => {
  it('announces success politely (status) and errors assertively (alert)', async () => {
    const user = userEvent.setup();
    mount(
      <>
        <Harness kind="success" message="Saved" />
        <Harness kind="error" message="Boom" />
      </>,
    );
    await user.click(screen.getByRole('button', { name: 'fire Saved' }));
    await user.click(screen.getByRole('button', { name: 'fire Boom' }));
    expect(screen.getByRole('status')).toHaveTextContent('Saved');
    expect(screen.getByRole('alert')).toHaveTextContent('Boom');
  });

  it('runs the undo callback and dismisses the toast', async () => {
    const user = userEvent.setup();
    const run = vi.fn();
    mount(<Harness kind="success" message="Voided" options={{ undo: { run } }} />);
    await user.click(screen.getByRole('button', { name: 'fire Voided' }));
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(run).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('has a dismiss button with an accessible name', async () => {
    const user = userEvent.setup();
    mount(<Harness kind="error" message="Boom" />);
    await user.click(screen.getByRole('button', { name: 'fire Boom' }));
    await user.click(screen.getByRole('button', { name: 'Dismiss notification' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('auto-dismisses success after the default duration but keeps errors', () => {
    vi.useFakeTimers();
    mount(
      <>
        <Harness kind="success" message="Saved" />
        <Harness kind="error" message="Boom" />
      </>,
    );
    act(() => {
      screen.getByRole('button', { name: 'fire Saved' }).click();
      screen.getByRole('button', { name: 'fire Boom' }).click();
    });
    expect(screen.getByRole('status')).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(4900);
    });
    expect(screen.getByRole('status')).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(screen.queryByRole('status')).toBeNull();
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('pauses auto-dismiss while hovered', () => {
    vi.useFakeTimers();
    mount(<Harness kind="success" message="Saved" />);
    act(() => {
      screen.getByRole('button').click();
    });
    const toast = screen.getByRole('status');
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    act(() => {
      toast.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    act(() => {
      vi.advanceTimersByTime(20_000);
    });
    expect(screen.getByRole('status')).toBeInTheDocument();
    act(() => {
      toast.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
    });
    act(() => {
      vi.advanceTimersByTime(2100);
    });
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('shows at most three toasts, newest last', async () => {
    const user = userEvent.setup();
    mount(
      <>
        <Harness kind="error" message="one" />
        <Harness kind="error" message="two" />
        <Harness kind="error" message="three" />
        <Harness kind="error" message="four" />
      </>,
    );
    for (const m of ['one', 'two', 'three', 'four']) {
      await user.click(screen.getByRole('button', { name: `fire ${m}` }));
    }
    const alerts = screen.getAllByRole('alert');
    expect(alerts.map((a) => a.textContent)).toEqual([
      expect.stringContaining('two'),
      expect.stringContaining('three'),
      expect.stringContaining('four'),
    ]);
  });

  it('is a no-op outside a provider', async () => {
    const user = userEvent.setup();
    render(<Harness kind="success" message="Saved" />);
    await user.click(screen.getByRole('button'));
    expect(screen.queryByRole('status')).toBeNull();
  });
});
