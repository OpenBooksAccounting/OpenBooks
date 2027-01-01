import { describe, expect, it } from 'vitest';

import { selectDueStage } from '../../src/modules/invoicing/dunning/engine';
import type { DueStageCandidate } from '../../src/modules/invoicing/dunning/engine';

/**
 * `selectDueStage` (OB-129): which rung of a dunning ladder fires for one
 * invoice on one date. Pure — no database, no context — exactly the property
 * CLAUDE.md asks the engine's selection logic to be, so the sweep's business
 * rule is asserted independently of the query that gathers its inputs.
 *
 * Imported from `engine.ts` directly and not from the module barrel
 * (`../../src/modules/invoicing`): the barrel re-exports `worker.ts`, whose
 * `registerDailyTask`/`runAsAutomation` (`modules/scheduling`, OB-127) did not
 * exist in this codebase at the time this suite was written, and a value
 * import of a missing module fails at load time for every consumer of the
 * barrel — see `engine.ts`'s header.
 */

interface Stage extends DueStageCandidate {
  readonly label: string;
}

function stage(
  stageNumber: number,
  offsetDays: number,
  label = `stage ${String(stageNumber)}`,
): Stage {
  return { stageNumber, offsetDays, label };
}

describe('selectDueStage', () => {
  it('returns null when no stage has come due', () => {
    const stages = [stage(1, 7), stage(2, 14)];
    expect(selectDueStage(stages, '2026-03-01', '2026-03-05', null)).toBeNull();
  });

  it('selects a stage that triggers exactly on the run date', () => {
    const stages = [stage(1, 0)];
    expect(selectDueStage(stages, '2026-03-01', '2026-03-01', null)).toEqual(stage(1, 0));
  });

  it('selects a negative-offset (pre-due-date) reminder that has come due', () => {
    const stages = [stage(1, -3)];
    // Due date 2026-03-10, offset -3 → triggers 2026-03-07.
    expect(selectDueStage(stages, '2026-03-10', '2026-03-07', null)).toEqual(stage(1, -3));
    expect(selectDueStage(stages, '2026-03-10', '2026-03-06', null)).toBeNull();
  });

  it('selects the latest stage among those due, not the first in the array', () => {
    const stages = [stage(1, 0), stage(3, 7), stage(2, 3)];
    // At 10 days overdue, all three have triggered; stage 3 is the highest.
    const due = selectDueStage(stages, '2026-03-01', '2026-03-11', null);
    expect(due).toEqual(stage(3, 7));
  });

  it('never goes back to a stage it has passed, sent or not', () => {
    const stages = [stage(1, 0), stage(2, 7), stage(3, 21)];
    expect(selectDueStage(stages, '2026-03-01', '2026-03-11', 7)).toBeNull();
    expect(selectDueStage(stages, '2026-03-01', '2026-03-11', 0)).toEqual(stage(2, 7));
  });

  it('carries on up a schedule whose days have since changed', () => {
    // Reminded at 7 under the old schedule; the new one has no 7.
    const stages = [stage(1, 5), stage(2, 10)];
    expect(selectDueStage(stages, '2026-03-01', '2026-03-08', 7)).toBeNull();
    expect(selectDueStage(stages, '2026-03-01', '2026-03-11', 7)).toEqual(stage(2, 10));
  });

  it('returns null for an empty ladder', () => {
    expect(selectDueStage([], '2026-03-01', '2026-03-11', null)).toBeNull();
  });

  it('is exact at a month boundary (UTC calendar arithmetic, not millisecond drift)', () => {
    const stages = [stage(1, 2)];
    // Due date 2026-01-30 + 2 days = 2026-02-01.
    expect(selectDueStage(stages, '2026-01-30', '2026-01-31', null)).toBeNull();
    expect(selectDueStage(stages, '2026-01-30', '2026-02-01', null)).toEqual(stage(1, 2));
  });
});
