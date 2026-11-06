import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tsParser from '@typescript-eslint/parser';
import { RuleTester } from 'eslint';
import { describe, it } from 'vitest';
import { noDeadClass } from '../src/rules/no-dead-class.js';

const tokensPath = path.resolve(
  fileURLToPath(new URL('.', import.meta.url)),
  '../../web/src/styles/tokens.css',
);
const OPTIONS = [{ tokensPath }];

const ruleTester = new RuleTester({
  languageOptions: {
    parser: tsParser,
    parserOptions: { ecmaFeatures: { jsx: true } },
  },
});

const ok = (code: string) => ({ code, options: OPTIONS });
const bad = (code: string, count = 1) => ({
  code,
  options: OPTIONS,
  errors: Array.from({ length: count }, () => ({ messageId: 'deadClass' as const })),
});

describe('no-dead-class', () => {
  it('flags utilities whose token is not declared and allows everything else', () => {
    ruleTester.run('no-dead-class', noDeadClass, {
      valid: [
        // Declared containers, plus the numeric/keyword escape hatches.
        ok('<div className="max-w-form max-w-dialog max-w-prose max-w-content" />'),
        ok('<div className="max-w-full max-w-none max-w-px max-w-screen w-1/2 w-64 min-w-0" />'),
        ok('<div className="max-w-[40rem] w-[3px] w-(--sidebar)" />'),
        ok('<div className="max-w-screen-md" />'),
        // Colours: declared roles, with opacity and across prefixes.
        ok('<div className="bg-surface text-text-muted border-control ring-focus fill-accent" />'),
        ok('<div className="bg-accent/50 divide-border outline-focus stroke-current" />'),
        ok('<div className="bg-transparent border-transparent text-current" />'),
        // Type scale vs. text keywords.
        ok('<p className="text-sm text-2xl text-center text-balance text-ellipsis" />'),
        // Borders: sides, widths, styles, side-qualified colours.
        ok('<div className="border border-0 border-2 border-t border-b-2 border-dashed" />'),
        ok('<div className="border-t-accent border-collapse border-x border-y-border" />'),
        ok('<div className="ring ring-1 ring-inset ring-offset-2 divide-y divide-x-2" />'),
        // Radius, shadow, font.
        ok('<div className="rounded rounded-md rounded-t-lg rounded-full rounded-none" />'),
        ok('<div className="shadow-raised shadow-overlay shadow-none font-mono font-semibold" />'),
        // Backgrounds that are not colours.
        ok('<div className="bg-clip-padding bg-no-repeat bg-cover bg-center" />'),
        // Variants are stripped before the check.
        ok('<div className="md:max-w-form hover:bg-surface-hover aria-invalid:border-danger" />'),
        ok('<div className="data-[state=open]:bg-accent-soft [&:has(input)]:bg-surface" />'),
        ok('<div className="group-hover:text-accent-text dark:bg-surface-sunken" />'),
        // Negative and important modifiers.
        ok('<div className="-mt-2 !bg-surface" />'),
        // Not a class context: a route fragment must never read as a `to-*` utility.
        ok("const route = 'to-match'; const id = `to-match-${id}`;"),
        // Template chunks that abut an expression are partial words, not classes.
        ok('<div className={`bg-${tone} p-2`} />'),
        ok('<div className={cx("p-2", open && "max-w-form")} />'),
        // Arbitrary properties are ignored.
        ok('<div className="[mask-type:alpha]" />'),
        // A class list assigned to a constant is checked; a valid one passes.
        ok("const CONTROL = 'rounded-md border border-control bg-surface px-3';"),
      ],
      invalid: [
        // The thirty-odd sites DS-L6 exists for.
        bad('<div className="max-w-md" />'),
        bad('<div className="max-w-xs mx-auto max-w-4xl" />', 2),
        bad('<div className="max-w-sm" />'),
        bad('<div className="max-w-2xl" />'),
        bad('<div className="min-w-md" />'),
        bad('<div className="w-sm" />'),
        // Through variants.
        bad('<div className="md:max-w-xl" />'),
        bad('<div className="hover:data-[state=open]:max-w-3xl" />'),
        // Colours with no token.
        bad('<div className="bg-red-500" />'),
        bad('<div className="text-gray-700" />'),
        bad('<div className="border-gray-300" />'),
        bad('<div className="ring-blue-500" />'),
        bad('<div className="divide-slate-200" />'),
        bad('<div className="fill-black" />'),
        bad('<div className="bg-accent-600" />'),
        // Radius, shadow, weight and family names that were never declared.
        bad('<div className="rounded-2xl" />'),
        bad('<div className="rounded-t-3xl" />'),
        bad('<div className="shadow-md" />'),
        bad('<div className="font-bold" />'),
        bad('<div className="font-serif" />'),
        // Text size that does not exist in this scale.
        bad('<p className="text-3xl" />'),
        // Inside cx(), conditionals, and template chunks.
        bad('<div className={cx("p-2", open && "max-w-md")} />'),
        bad('<div className={open ? "max-w-lg" : "max-w-form"} />'),
        bad('<div className={`p-2 max-w-xl ${extra}`} />'),
        // A constant that is wholly a class list.
        bad("const WRAP = 'mx-auto w-full max-w-3xl p-4';"),
      ],
    });
  });
});
