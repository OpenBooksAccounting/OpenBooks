import { monthlyProfitAndLossSchema } from '@openbooks/shared-types';
import { beforeEach, describe, expect, it } from 'vitest';

import type { RequestContext } from '../../src/context';
import { PermissionDeniedError } from '../../src/errors';
import { getMonthlyProfitAndLoss, getProfitAndLoss } from '../../src/modules/reports';
import { systemDb } from '../../src/db';
import { bufferToUuid, newUuid, uuidToBuffer } from '../db';

import type { Scene, SceneAccount } from './support';
import { contextFor, createChart, createScene, post, useReportDatabase } from './support';

const db = useReportDatabase();

interface Fixture {
  readonly scene: Scene;
  readonly accounts: ReadonlyMap<string, SceneAccount>;
}

/** The scene opens 2026; the year-boundary and leap cases need the years around it. */
async function fixture(): Promise<Fixture> {
  const scene = await createScene(db);
  for (const year of ['2025', '2028']) {
    await db.factories.fiscalPeriod({
      orgId: scene.orgId,
      startDate: `${year}-01-01`,
      endDate: `${year}-12-31`,
    });
  }

  const accounts = await createChart(scene, [
    { code: '1000', type: 'asset', normalBalance: 'debit' },
    { code: '4000', type: 'revenue', normalBalance: 'credit' },
    { code: '5000', type: 'expense', normalBalance: 'debit' },
  ]);

  return { scene, accounts };
}

function id(f: Fixture, code: string): string {
  const account = f.accounts.get(code);
  if (account === undefined) throw new Error(`Fixture has no account ${code}.`);
  return account.id;
}

async function sale(f: Fixture, date: string, amount: bigint): Promise<void> {
  await post(f.scene, date, [
    { accountId: id(f, '1000'), side: 'debit', amount },
    { accountId: id(f, '4000'), side: 'credit', amount },
  ]);
}

async function spend(f: Fixture, date: string, amount: bigint): Promise<void> {
  await post(f.scene, date, [
    { accountId: id(f, '5000'), side: 'debit', amount },
    { accountId: id(f, '1000'), side: 'credit', amount },
  ]);
}

/** No seeded role lacks `reports.read`, so the refusal needs one of its own. */
async function contextWithOnly(scene: Scene, permission: 'invoices.read'): Promise<RequestContext> {
  const roleUuid = newUuid();
  const roleId = uuidToBuffer(roleUuid);

  await systemDb()
    .insertInto('roles')
    .values({
      id: roleId,
      org_id: scene.orgId,
      code: `monthly-${roleUuid.slice(0, 8)}`,
      name: 'Test role',
      description: 'Created by the monthly profit and loss suite.',
      is_system: 0,
    })
    .execute();
  await systemDb()
    .insertInto('role_permissions')
    .values({ role_id: roleId, permission_code: permission })
    .execute();

  return contextFor(scene.orgUuid, roleUuid, bufferToUuid(scene.userId));
}

const ZERO = { revenue: '0', expenses: '0', netIncome: '0' };

describe('the profit and loss by month', () => {
  let f: Fixture;

  beforeEach(async () => {
    f = await fixture();
  });

  it('gives each month the totals the profit and loss gives for the same range', async () => {
    await sale(f, '2026-01-15', 100_000n);
    await spend(f, '2026-02-10', 30_000n);
    await sale(f, '2026-03-05', 7_000n);
    await spend(f, '2026-03-20', 9_000n);
    await sale(f, '2026-06-01', 1_234n);

    const report = await getMonthlyProfitAndLoss({ asOf: '2026-06-30' }, f.scene.ctx);

    expect(monthlyProfitAndLossSchema.safeParse(report)).toMatchObject({ success: true });
    expect(report.asOf).toBe('2026-06-30');
    expect(report.basis).toBe('accrual');
    expect(report.months.map((month) => [month.from, month.to])).toEqual([
      ['2026-01-01', '2026-01-31'],
      ['2026-02-01', '2026-02-28'],
      ['2026-03-01', '2026-03-31'],
      ['2026-04-01', '2026-04-30'],
      ['2026-05-01', '2026-05-31'],
      ['2026-06-01', '2026-06-30'],
    ]);
    for (const { from, to, ...totals } of report.months) {
      expect(totals).toEqual((await getProfitAndLoss({ from, to }, f.scene.ctx)).totals);
    }
    expect(report.months[2]).toMatchObject({
      revenue: '7000',
      expenses: '9000',
      netIncome: '-2000',
    });
    expect(report.months[3]).toMatchObject(ZERO);
  });

  it('splits a month’s last day from the next month’s first', async () => {
    await sale(f, '2026-03-31', 500n);
    await sale(f, '2026-04-01', 900n);

    const { months } = await getMonthlyProfitAndLoss(
      { asOf: '2026-04-30', months: 2 },
      f.scene.ctx,
    );

    expect(months.map((month) => month.revenue)).toEqual(['500', '900']);
  });

  it('runs back across a year boundary', async () => {
    await sale(f, '2025-08-31', 1n);
    await sale(f, '2025-09-01', 2n);
    await sale(f, '2025-12-31', 3n);
    await sale(f, '2026-01-01', 4n);

    const { months } = await getMonthlyProfitAndLoss(
      { asOf: '2026-02-14', months: 6 },
      f.scene.ctx,
    );
    const january = await getMonthlyProfitAndLoss({ asOf: '2026-01-10' }, f.scene.ctx);

    expect(months.map((month) => month.from)).toEqual([
      '2025-09-01',
      '2025-10-01',
      '2025-11-01',
      '2025-12-01',
      '2026-01-01',
      '2026-02-01',
    ]);
    expect(months.map((month) => month.revenue)).toEqual(['2', '0', '0', '3', '4', '0']);
    expect(january.months.map((month) => month.from)[0]).toBe('2025-08-01');
    expect(january.months.map((month) => month.revenue)).toEqual(['1', '2', '0', '0', '3', '4']);
  });

  it('ends a leap February on the 29th', async () => {
    await sale(f, '2028-02-29', 29n);

    const { months } = await getMonthlyProfitAndLoss(
      { asOf: '2028-03-01', months: 2 },
      f.scene.ctx,
    );

    expect(months[0]).toMatchObject({ from: '2028-02-01', to: '2028-02-29', revenue: '29' });
    expect(months[1]).toMatchObject({ from: '2028-03-01', to: '2028-03-01' });
  });

  it('stops the final month at asOf', async () => {
    await sale(f, '2026-05-10', 10n);
    await sale(f, '2026-05-11', 1_000n);

    const { months } = await getMonthlyProfitAndLoss(
      { asOf: '2026-05-10', months: 1 },
      f.scene.ctx,
    );

    expect(months).toEqual([
      { from: '2026-05-01', to: '2026-05-10', revenue: '10', expenses: '0', netIncome: '10' },
    ]);
  });

  it('returns twelve zero months for an empty ledger', async () => {
    const { months } = await getMonthlyProfitAndLoss(
      { asOf: '2026-12-31', months: 12 },
      f.scene.ctx,
    );

    expect(months).toHaveLength(12);
    for (const month of months) expect(month).toMatchObject(ZERO);
  });

  it('reports the org’s default basis', async () => {
    await db.app
      .insertInto('org_accounting_settings')
      .values({ org_id: f.scene.orgId, default_reporting_basis: 'cash' })
      .execute();

    const report = await getMonthlyProfitAndLoss({ asOf: '2026-03-31' }, f.scene.ctx);

    expect(report.basis).toBe('cash');
  });

  it('requires reports.read', async () => {
    const ctx = await contextWithOnly(f.scene, 'invoices.read');

    const error = await getMonthlyProfitAndLoss({ asOf: '2026-03-31' }, ctx).catch(
      (thrown: unknown) => thrown,
    );

    expect(error).toBeInstanceOf(PermissionDeniedError);
    expect((error as PermissionDeniedError).details).toEqual({ permission: 'reports.read' });
  });
});
