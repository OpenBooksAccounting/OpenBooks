import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import { ROW_LINK_ROW_CLASSES, RowLink } from './row-link';

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

function renderRow(onOther = vi.fn()) {
  render(
    <MemoryRouter initialEntries={['/list']}>
      <Routes>
        <Route
          path="/list"
          element={
            <table>
              <tbody>
                <tr className={ROW_LINK_ROW_CLASSES}>
                  <td>
                    <RowLink to="/invoices/7">Invoice #7</RowLink>
                  </td>
                  <td>
                    <button type="button" className="relative z-10" onClick={onOther}>
                      Menu
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          }
        />
        <Route path="/invoices/:id" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
  return onOther;
}

describe('RowLink', () => {
  it('is one real link with the stretched-overlay classes; row is relative', () => {
    renderRow();
    const link = screen.getByRole('link', { name: 'Invoice #7' });
    expect(link.getAttribute('href')).toBe('/invoices/7');
    expect(link.className).toContain('after:absolute');
    expect(link.className).toContain('after:inset-0');
    expect(screen.getAllByRole('row')[0]?.className).toContain('relative');
  });

  it('navigates on click and on keyboard Enter', async () => {
    const user = userEvent.setup();
    renderRow();
    await user.click(screen.getByRole('link', { name: 'Invoice #7' }));
    expect(screen.getByTestId('where').textContent).toBe('/invoices/7');
  });

  it('navigates via keyboard focus + Enter', async () => {
    const user = userEvent.setup();
    renderRow();
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Invoice #7' }));
    await user.keyboard('{Enter}');
    expect(screen.getByTestId('where').textContent).toBe('/invoices/7');
  });

  it('keeps other interactive elements clickable without navigating', async () => {
    const user = userEvent.setup();
    const onOther = renderRow();
    const menu = screen.getByRole('button', { name: 'Menu' });
    expect(menu.className).toContain('z-10');
    await user.click(menu);
    expect(onOther).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('where')).toBeNull();
  });

  it('forwards aria-label', () => {
    render(
      <MemoryRouter>
        <RowLink to="/x" aria-label="Open invoice 7">
          #7
        </RowLink>
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: 'Open invoice 7' })).toBeTruthy();
  });
});
