import { describe, expect, it } from 'vitest';

import { fractionFromTop, moneyScale } from './scale';

describe('moneyScale', () => {
  it('rounds to clean steps that hold every value', () => {
    expect(moneyScale([1_189_000n, 250_000n])?.ticks).toEqual([
      0n,
      500_000n,
      1_000_000n,
      1_500_000n,
    ]);
  });

  it('always includes zero, even when every value is far above it', () => {
    expect(moneyScale([3_451_100n, 4_010_935n])?.ticks[0]).toBe(0n);
  });

  it('extends below zero for an overdrawn balance, and still has a zero tick', () => {
    const scale = moneyScale([500_000n, -120_000n]);
    expect(scale?.min).toBeLessThanOrEqual(-120_000n);
    expect(scale?.max).toBeGreaterThanOrEqual(500_000n);
    expect(scale?.ticks).toContain(0n);
  });

  it('works when every value is negative', () => {
    const scale = moneyScale([-10_000n, -45_000n]);
    expect(scale?.max).toBe(0n);
    expect(scale?.min).toBeLessThanOrEqual(-45_000n);
  });

  it('has nothing to draw when every value is zero or there are none', () => {
    expect(moneyScale([0n, 0n])).toBeNull();
    expect(moneyScale([])).toBeNull();
  });

  it('never steps finer than a dollar', () => {
    expect(moneyScale([7n])?.ticks).toEqual([0n, 100n]);
  });

  it('places values by their share of the axis', () => {
    const scale = { min: -100n, max: 300n, ticks: [] };
    expect(fractionFromTop(scale, 300n)).toBe(0);
    expect(fractionFromTop(scale, 0n)).toBe(0.75);
    expect(fractionFromTop(scale, -100n)).toBe(1);
  });
});
