import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { describe, expect, it } from 'vitest';

import { useUrlFilters } from './use-url-filters';

const DEFAULTS = { status: 'all', q: '' };

function Probe() {
  const [values, set, clear] = useUrlFilters(DEFAULTS);
  const loc = useLocation();
  return (
    <div>
      <p data-testid="values">{JSON.stringify(values)}</p>
      <p data-testid="search">{loc.search}</p>
      <button type="button" onClick={() => set({ status: 'paid' })}>
        paid
      </button>
      <button type="button" onClick={() => set({ q: 'acme' })}>
        q
      </button>
      <button type="button" onClick={() => set({ status: 'all' })}>
        default
      </button>
      <button type="button" onClick={clear}>
        clear
      </button>
    </div>
  );
}

const renderAt = (url: string) =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Probe />
    </MemoryRouter>,
  );

describe('useUrlFilters', () => {
  it('returns defaults for an empty URL', () => {
    renderAt('/');
    expect(screen.getByTestId('values').textContent).toBe('{"status":"all","q":""}');
    expect(screen.getByTestId('search').textContent).toBe('');
  });

  it('reads values from the URL', () => {
    renderAt('/?status=paid&q=x');
    expect(screen.getByTestId('values').textContent).toBe('{"status":"paid","q":"x"}');
  });

  it('set merges into existing params and round-trips', () => {
    renderAt('/');
    fireEvent.click(screen.getByText('paid'));
    fireEvent.click(screen.getByText('q'));
    expect(screen.getByTestId('search').textContent).toBe('?status=paid&q=acme');
    expect(screen.getByTestId('values').textContent).toBe('{"status":"paid","q":"acme"}');
  });

  it('omits a param set back to its default', () => {
    renderAt('/?status=paid&q=acme');
    fireEvent.click(screen.getByText('default'));
    expect(screen.getByTestId('search').textContent).toBe('?q=acme');
  });

  it('clear resets every filter', () => {
    renderAt('/?status=paid&q=acme');
    fireEvent.click(screen.getByText('clear'));
    expect(screen.getByTestId('search').textContent).toBe('');
    expect(screen.getByTestId('values').textContent).toBe('{"status":"all","q":""}');
  });

  it('uses replace so history does not grow', () => {
    function Back() {
      const [, set] = useUrlFilters(DEFAULTS);
      const loc = useLocation();
      const navigate = useNavigate();
      return (
        <div>
          <p data-testid="where">{loc.pathname + loc.search}</p>
          <button type="button" onClick={() => set({ status: 'paid' })}>
            go
          </button>
          <button type="button" onClick={() => void navigate(-1)}>
            back
          </button>
        </div>
      );
    }
    render(
      <MemoryRouter initialEntries={['/prev', '/list']} initialIndex={1}>
        <Back />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText('go'));
    expect(screen.getByTestId('where').textContent).toBe('/list?status=paid');
    fireEvent.click(screen.getByText('back'));
    expect(screen.getByTestId('where').textContent).toBe('/prev');
  });
});
