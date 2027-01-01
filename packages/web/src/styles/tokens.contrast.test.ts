import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// `import.meta.dirname`, not `new URL(…, import.meta.url)`: the web project runs under jsdom,
// whose URL class `fileURLToPath` rejects, and `?raw` yields an empty string because the
// CSS pipeline is stubbed in tests.
const css = readFileSync(join(import.meta.dirname, 'tokens.css'), 'utf8');

/**
 * Contrast floors for the token layer (docs/design-system.md §2, DS-C1, DS-K1).
 *
 * D-24 said "tokens only" and nothing enforced the values behind the tokens, so two roles
 * shipped below their own floors before anyone measured. This test is the measurement,
 * kept: it reads `tokens.css` as plain text (no CSS pipeline, no Tailwind), resolves every role to a
 * palette triple separately for each theme, and asserts a declared table of pairs.
 *
 * The dark block re-binds only some roles and inherits the rest from `:root`, exactly as
 * the cascade does, so the resolver layers dark over light rather than parsing it alone.
 * `color-mix()` roles (scrim, shadows) are not resolvable to a single colour and are not
 * text/control colours, so they are skipped.
 *
 * Gamut-clipped colours land on a floor boundary, hence the epsilon (0.01).
 */

type Rgb = readonly [number, number, number];

/** Declarations of the form `--name: value;` inside the first block opened by `selector`. */
function declarationsOf(selectorPattern: RegExp): Map<string, string> {
  const out = new Map<string, string>();
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const blockPattern = new RegExp(`${selectorPattern.source}\\s*\\{([^}]*)\\}`, 'g');
  for (const block of stripped.matchAll(blockPattern)) {
    for (const decl of (block[1] ?? '').matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
      out.set(decl[1] as string, (decl[2] as string).trim());
    }
  }
  return out;
}

const light = declarationsOf(/:root(?!\[)/);
const darkOverrides = declarationsOf(/:root\[data-theme='dark'\]/);
const dark = new Map([...light, ...darkOverrides]);

function themeBlock(): Map<string, string> {
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const start = stripped.indexOf('@theme');
  const body = stripped.slice(stripped.indexOf('{', start) + 1);
  const out = new Map<string, string>();
  for (const decl of body.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    out.set(decl[1] as string, (decl[2] as string).trim());
  }
  return out;
}

function oklchToRgb(value: string): Rgb | null {
  const m = /^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\)$/.exec(value);
  if (m === null) return null;
  const L = Number(m[1]);
  const C = Number(m[2]);
  const h = (Number(m[3]) * Math.PI) / 180;
  const a = C * Math.cos(h);
  const b = C * Math.sin(h);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const mm = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const clip = (x: number) => Math.min(1, Math.max(0, x));
  return [
    clip(4.0767416621 * l - 3.3077115913 * mm + 0.2309699292 * s),
    clip(-1.2684380046 * l + 2.6097574011 * mm - 0.3413193965 * s),
    clip(-0.0041960863 * l - 0.7034186147 * mm + 1.707614701 * s),
  ];
}

/** Follows `var(--x)` chains; null for anything that is not a plain palette colour. */
function resolve(theme: Map<string, string>, name: string, depth = 0): Rgb | null {
  if (depth > 8) return null;
  const value = theme.get(name);
  if (value === undefined) return null;
  const ref = /^var\((--[a-z0-9-]+)\)$/.exec(value);
  if (ref !== null) return resolve(theme, ref[1] as string, depth + 1);
  return oklchToRgb(value);
}

function luminance([r, g, b]: Rgb): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const SURFACES = [
  'surface',
  'canvas',
  'surface-sunken',
  'surface-selected',
  'surface-hover',
  'surface-overlay',
];

/** [foreground role, background roles, floor] — roles are `--ob-color-*` suffixes. */
const PAIRS: ReadonlyArray<readonly [string, readonly string[], number]> = [
  ['text', SURFACES, 7],
  ['text-muted', SURFACES, 7],
  ['text-subtle', SURFACES, 4.5],
  ['accent-text', ['surface', 'accent-soft', 'surface-selected'], 4.5],
  ['danger-text', ['surface', 'danger-soft'], 4.5],
  ['success-text', ['surface', 'success-soft'], 4.5],
  ['warning-text', ['surface', 'warning-soft'], 4.5],
  ['accent-on', ['accent', 'accent-hover'], 4.5],
  ['danger-on', ['danger', 'danger-hover'], 4.5],
  ['border-control', ['surface', 'canvas', 'surface-sunken', 'surface-overlay'], 3],
  ['focus', ['surface', 'canvas'], 3],
  // Chart marks are graphics, not text: WCAG 1.4.11's 3:1 (DS-G2).
  ['chart-1', ['surface', 'canvas'], 3],
  ['chart-2', ['surface', 'canvas'], 3],
  ['chart-late', ['surface', 'canvas'], 3],
];

const EPSILON = 0.01;

describe('token contrast floors (DS-C1)', () => {
  for (const [themeName, theme] of [
    ['light', light],
    ['dark', dark],
  ] as const) {
    describe(themeName, () => {
      for (const [fg, backgrounds, floor] of PAIRS) {
        for (const bg of backgrounds) {
          it(`${fg} on ${bg} is at least ${floor}:1`, () => {
            const f = resolve(theme, `--ob-color-${fg}`);
            const b = resolve(theme, `--ob-color-${bg}`);
            expect(f, `--ob-color-${fg} did not resolve to a palette colour`).not.toBeNull();
            expect(b, `--ob-color-${bg} did not resolve to a palette colour`).not.toBeNull();
            const got = ratio(f as Rgb, b as Rgb);
            expect(
              got,
              `${themeName}: ${fg} on ${bg} is ${got.toFixed(2)}:1, floor ${floor}:1`,
            ).toBeGreaterThanOrEqual(floor - EPSILON);
          });
        }
      }
    });
  }

  it('every --color-* in @theme resolves to a declared role', () => {
    const theme = themeBlock();
    const dangling: string[] = [];
    for (const [name, value] of theme) {
      if (!name.startsWith('--color-')) continue;
      const ref = /^var\((--[a-z0-9-]+)\)$/.exec(value);
      if (ref === null) continue; // transparent / currentColor literals
      if (!light.has(ref[1] as string)) dangling.push(`${name} -> ${ref[1]}`);
    }
    expect(dangling).toEqual([]);
  });

  it('dark re-binds only roles that exist in light', () => {
    const extra = [...darkOverrides.keys()].filter((k) => !light.has(k));
    expect(extra).toEqual([]);
  });
});
