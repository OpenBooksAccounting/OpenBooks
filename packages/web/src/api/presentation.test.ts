import { describe, expect, it } from 'vitest';

import { ApiError } from './errors';
import { presentApiError } from './presentation';

describe('presentApiError', () => {
  it('maps period_missing to a message and a fix link', () => {
    const body = {
      error: {
        code: 'precondition_failed',
        message: 'No fiscal period covers 2031-01-01. Generate the fiscal year ...',
        details: { precondition: 'period_missing' },
      },
    };
    const p = presentApiError(
      new ApiError(412, 'precondition_failed', 'No fiscal period covers 2031-01-01.', body),
    );
    expect(p.message).toBe('No fiscal period covers this date.');
    expect(p.fixLink).toEqual({ label: 'Create the fiscal year', to: '/settings#fiscal-periods' });
  });

  it('leaves other preconditions alone', () => {
    const body = {
      error: {
        code: 'precondition_failed',
        message: 'closed',
        details: { precondition: 'period_closed' },
      },
    };
    const p = presentApiError(new ApiError(412, 'precondition_failed', 'Period is closed.', body));
    expect(p.message).toBe('Period is closed.');
    expect(p.fixLink).toBeNull();
  });

  it('has a neutral validation title and no fixLink offline', () => {
    expect(presentApiError(new TypeError('x')).fixLink).toBeNull();
    const p = presentApiError(new ApiError(422, 'validation_failed', '', null));
    expect(p.title).toBe("This couldn't be saved");
  });
});
