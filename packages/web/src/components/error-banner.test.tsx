import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';

import { ApiError } from '../api/errors';
import { ErrorBanner } from './error-banner';

const validation = new ApiError(422, 'validation_failed', '', {
  error: { details: { issues: [{ path: 'name', message: 'Required.' }] } },
});

function renderBanner(error: unknown, fieldsHighlighted?: boolean) {
  return render(
    <MemoryRouter>
      <ErrorBanner
        error={error}
        {...(fieldsHighlighted === undefined ? {} : { fieldsHighlighted })}
      />
    </MemoryRouter>,
  );
}

describe('ErrorBanner', () => {
  it('is neutral and lists field messages unless fields are highlighted', () => {
    renderBanner(validation);
    expect(screen.getByText("This couldn't be saved")).toBeInTheDocument();
    expect(screen.queryByText('Check the highlighted fields')).not.toBeInTheDocument();
    expect(screen.getByText('Required.')).toBeInTheDocument();
  });

  it('claims highlighted fields only when the caller asserts it, without duplicating messages', () => {
    renderBanner(validation, true);
    expect(screen.getByText('Check the highlighted fields')).toBeInTheDocument();
    expect(screen.queryByText('Required.')).not.toBeInTheDocument();
  });

  it('renders the period fix as a link', () => {
    renderBanner(
      new ApiError(412, 'precondition_failed', 'x', {
        error: { details: { precondition: 'period_missing' } },
      }),
    );
    const link = screen.getByRole('link', { name: 'Create the fiscal year' });
    expect(link).toHaveAttribute('href', '/settings#fiscal-periods');
    expect(screen.getByText('No fiscal period covers this date.')).toBeInTheDocument();
  });
});
