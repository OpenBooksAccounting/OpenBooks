import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { SectionNav, goToSection } from './section-nav';
import type { SectionNavItem } from './section-nav';

const SECTIONS: readonly SectionNavItem[] = [
  { id: 'fiscal-periods', label: 'Fiscal periods', group: 'Accounting' },
  { id: 'dimensions', label: 'Dimensions', group: 'Accounting' },
  { id: 'people', label: 'People', group: 'Team' },
];

describe('SectionNav', () => {
  it('renders an anchor for every section, grouped', () => {
    render(<SectionNav sections={SECTIONS} />);

    const nav = screen.getByRole('navigation', { name: 'Settings sections' });
    expect(nav).toBeInTheDocument();
    for (const section of SECTIONS) {
      expect(screen.getByRole('link', { name: section.label })).toHaveAttribute(
        'href',
        `#${section.id}`,
      );
    }
    expect(screen.getByText('Accounting')).toBeInTheDocument();
    expect(screen.getByText('Team')).toBeInTheDocument();
  });

  it('scrolls to and focuses the section when its link is followed', async () => {
    const scroll = vi.fn();
    window.HTMLElement.prototype.scrollIntoView = scroll;
    render(
      <>
        <SectionNav sections={SECTIONS} />
        <section id="dimensions" tabIndex={-1}>
          Dimensions body
        </section>
      </>,
    );

    await userEvent.setup().click(screen.getByRole('link', { name: 'Dimensions' }));

    expect(scroll).toHaveBeenCalled();
    expect(document.getElementById('dimensions')).toHaveFocus();
    expect(window.location.hash).toBe('#dimensions');
  });
});

describe('goToSection', () => {
  it('does nothing for an id that is not on the page', () => {
    expect(() => {
      goToSection('nope');
    }).not.toThrow();
  });
});
