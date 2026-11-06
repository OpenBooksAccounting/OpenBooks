import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tsParser from '@typescript-eslint/parser';
import { RuleTester, type Rule } from 'eslint';
import { describe, it } from 'vitest';
import { noRawDate } from '../src/rules/no-raw-date.js';

const fixtures = fileURLToPath(new URL('./fixtures/', import.meta.url));
const filename = path.join(fixtures, 'component.tsx');

// Type-aware, like no-float-money: the rule needs the checker to know a name is a string.
const ruleTester = new RuleTester({
  languageOptions: {
    parser: tsParser,
    parserOptions: {
      project: './tsconfig.json',
      tsconfigRootDir: fixtures,
      ecmaFeatures: { jsx: true },
    },
  },
});

const PRELUDE = [
  'declare function formatDate(d: string | null | undefined): string;',
  'declare function formatTimestamp(d: string): string;',
  'declare const inv: { dueDate: string; issuedOn: string | null; createdAt: string; memo: string; count: number; dueAt: number };',
  'declare const asOf: string;',
  'declare const date: string;',
  'declare const update: string;',
  'declare const Row: (p: { children?: unknown; key?: string; value?: string }) => unknown;',
  '',
].join('\n');

const valid = (code: string) => ({ code: PRELUDE + code, filename });
const invalid = (code: string, name: string) => ({
  code: PRELUDE + code,
  filename,
  errors: [{ messageId: 'rawDate' as const, data: { name } }],
});

describe('no-raw-date', () => {
  it('requires wire dates to be formatted before they are rendered', () => {
    ruleTester.run('no-raw-date', noRawDate as unknown as Rule.RuleModule, {
      valid: [
        valid('const a = <p>{formatDate(inv.dueDate)}</p>;'),
        valid('const a = <p>{formatTimestamp(inv.createdAt)}</p>;'),
        valid('const a = <p>{inv.issuedOn ? formatDate(inv.issuedOn) : "-"}</p>;'),
        valid('const a = <p>{formatDate(asOf)}</p>;'),
        // Attributes are not children.
        valid('const a = <Row key={inv.dueDate} value={inv.dueDate} />;'),
        valid('const a = <input type="date" value={inv.dueDate} min={date} max={asOf} />;'),
        // Date-looking names that are not strings, or not dates.
        valid('const a = <p>{inv.dueAt}</p>;'),
        valid('const a = <p>{inv.memo}</p>;'),
        valid('const a = <p>{update}</p>;'),
        valid('const a = <p>{inv.count}</p>;'),
      ],
      invalid: [
        invalid('const a = <p>{inv.dueDate}</p>;', 'dueDate'),
        invalid('const a = <p>{inv.createdAt}</p>;', 'createdAt'),
        invalid('const a = <p>{inv.issuedOn}</p>;', 'issuedOn'),
        invalid('const a = <p>{asOf}</p>;', 'asOf'),
        invalid('const a = <p>{date}</p>;', 'date'),
        // Through conditional and nullish arms.
        invalid('const a = <p>{inv.issuedOn ?? "-"}</p>;', 'issuedOn'),
        invalid('const a = <p>{inv.issuedOn ? inv.issuedOn : "-"}</p>;', 'issuedOn'),
        invalid('const a = <p>{inv.count > 0 && inv.dueDate}</p>;', 'dueDate'),
      ],
    });
  });
});
