/**
 * A chart axis over money, worked out in `bigint` minor units (D-13) so a tick is an exact
 * amount rather than a float that prints as one. Only a pixel position is ever a `number`,
 * and a pixel is not money.
 */
export interface MoneyScale {
  readonly min: bigint;
  readonly max: bigint;
  /** Ascending, evenly spaced, always including zero (DS-G4). */
  readonly ticks: readonly bigint[];
}

/** One dollar in minor units: an axis never needs a finer step than this. */
const SMALLEST_STEP = 100n;

/** The gaps to aim for; the actual count falls out of rounding the step to 1, 2 or 5 × 10ⁿ. */
const TARGET_GAPS = 4n;

function roundStepUp(raw: bigint): bigint {
  let magnitude = SMALLEST_STEP;
  for (;;) {
    for (const multiple of [1n, 2n, 5n]) {
      if (raw <= multiple * magnitude) return multiple * magnitude;
    }
    magnitude *= 10n;
  }
}

/** The axis that holds every value and zero, or `null` when there is nothing but zeros. */
export function moneyScale(values: readonly bigint[]): MoneyScale | null {
  let low = 0n;
  let high = 0n;
  for (const value of values) {
    if (value < low) low = value;
    if (value > high) high = value;
  }
  if (low === high) return null;

  const step = roundStepUp((high - low + TARGET_GAPS - 1n) / TARGET_GAPS);
  // BigInt division truncates toward zero, so each side is rounded outward from it explicitly.
  const max = ((high + step - 1n) / step) * step;
  const min = -((-low + step - 1n) / step) * step;

  const ticks: bigint[] = [];
  for (let tick = min; tick <= max; tick += step) ticks.push(tick);
  return { min, max, ticks };
}

/** Where `value` falls between the top (0) and bottom (1) of the plot. */
export function fractionFromTop(scale: MoneyScale, value: bigint): number {
  return Number(scale.max - value) / Number(scale.max - scale.min);
}
