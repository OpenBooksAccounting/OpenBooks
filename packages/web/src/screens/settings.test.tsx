import { screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import { installApiStub, renderWithQueryClient } from './settings/test-support';

/** After `./settings/test-support`, for the reason `periods.test.tsx` gives. */
const { SettingsScreen } = await import('./settings');

describe('SettingsScreen', () => {
  it('gives every section a stable id and lists each in the section nav', async () => {
    installApiStub([]);
    renderWithQueryClient(
      <MemoryRouter>
        <SettingsScreen />
      </MemoryRouter>,
    );

    const nav = await screen.findByRole('navigation', { name: 'Settings sections' });
    for (const id of ['fiscal-periods', 'dimensions', 'discount-accounts', 'payment-terms']) {
      expect(document.getElementById(id)).not.toBeNull();
      expect(nav.querySelector(`a[href="#${id}"]`)).not.toBeNull();
    }
    expect(document.getElementById('branding')).not.toBeNull();
    expect(document.getElementById('people')).not.toBeNull();
  });

  it('scrolls to and focuses #fiscal-periods on load', async () => {
    const scroll = vi.fn();
    window.HTMLElement.prototype.scrollIntoView = scroll;
    installApiStub([]);
    renderWithQueryClient(
      <MemoryRouter initialEntries={['/settings#fiscal-periods']}>
        <SettingsScreen />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(document.getElementById('fiscal-periods')).toHaveFocus();
    });
    expect(scroll).toHaveBeenCalled();
  });
});
