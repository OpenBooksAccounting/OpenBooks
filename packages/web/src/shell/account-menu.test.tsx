import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { CallerIdentity } from '../auth/identity';
import { createQueryClient } from '../query/client';
import { ThemeProvider } from '../theme/theme';
import { AccountMenu } from './account-menu';
import { QueryScopeBoundary } from './query-scope';

vi.mock('../env', () => ({ API_BASE_URL: 'http://localhost' }));

const fetchMock = vi.hoisted(() => {
  const mock = vi.fn<typeof fetch>();
  globalThis.fetch = mock;
  return mock;
});

window.matchMedia = (media: string): MediaQueryList =>
  ({
    media,
    matches: false,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }) as MediaQueryList;

const ORG = '00000000-0000-4000-8000-0000000000a1';

const IDENTITY: CallerIdentity = {
  user: { id: 'u-1', email: 'ian@example.test', displayName: 'Ian Berryman' },
  activeOrgId: ORG,
  permissions: [],
  memberships: [
    {
      org: { id: ORG, name: 'Northwind Books', slug: 'northwind', fiscalYearStartMonth: 1 },
      roleId: '00000000-0000-4000-8000-0000000000b1',
      roleCode: 'bookkeeper',
    },
  ],
};

afterEach(() => {
  fetchMock.mockReset();
});

function renderMenu(onNewOrganization = vi.fn()): ReturnType<typeof vi.fn> {
  render(
    <QueryClientProvider client={createQueryClient()}>
      <ThemeProvider>
        <MemoryRouter>
          <QueryScopeBoundary>
            <AccountMenu identity={IDENTITY} onNewOrganization={onNewOrganization} />
          </QueryScopeBoundary>
        </MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>,
  );
  return onNewOrganization;
}

describe('AccountMenu', () => {
  it('shows who is signed in, their role and organization', async () => {
    const user = userEvent.setup();
    renderMenu();

    expect(screen.queryByText('ian@example.test')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Account menu' }));

    expect(screen.getByText('Ian Berryman')).toBeInTheDocument();
    expect(screen.getByText('ian@example.test')).toBeInTheDocument();
    expect(screen.getByText('Bookkeeper at Northwind Books')).toBeInTheDocument();
  });

  it('switches the theme', async () => {
    const user = userEvent.setup();
    renderMenu();
    await user.click(screen.getByRole('button', { name: 'Account menu' }));

    await user.click(screen.getByRole('button', { name: 'Dark theme' }));
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(screen.getByRole('button', { name: 'Light theme' })).toBeInTheDocument();
  });

  it('keeps New organization reachable and closes the menu when it is chosen', async () => {
    const user = userEvent.setup();
    const onNew = renderMenu();
    await user.click(screen.getByRole('button', { name: 'Account menu' }));
    await user.click(screen.getByRole('button', { name: 'New organization' }));

    expect(onNew).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('ian@example.test')).not.toBeInTheDocument();
  });

  it('signs out through the logout endpoint', async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation(() => Promise.resolve(new Response(null, { status: 204 })));
    renderMenu();
    await user.click(screen.getByRole('button', { name: 'Account menu' }));
    await user.click(screen.getByRole('button', { name: 'Sign out' }));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const request = fetchMock.mock.calls[0]?.[0];
    expect(request instanceof Request ? request.url : String(request)).toContain('/v1/auth/logout');
  });
});
