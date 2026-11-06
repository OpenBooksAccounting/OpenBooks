import tsParser from '@typescript-eslint/parser';
import { RuleTester } from 'eslint';
import { describe, it } from 'vitest';
import { noInternalIdsInCopy } from '../src/rules/no-internal-ids-in-copy.js';

const ruleTester = new RuleTester({
  languageOptions: {
    parser: tsParser,
    parserOptions: { ecmaFeatures: { jsx: true } },
  },
});

const FILE = 'packages/web/src/screens/x/screen.tsx';
const ok = (code: string, filename = FILE) => ({ code, filename });
const bad = (code: string, id: string) => ({
  code,
  filename: FILE,
  errors: [{ messageId: 'internalId' as const, data: { id } }],
});

describe('no-internal-ids-in-copy', () => {
  it('keeps roadmap ids out of user-visible text', () => {
    ruleTester.run('no-internal-ids-in-copy', noInternalIdsInCopy, {
      valid: [
        ok('<p>Approved documents cannot be edited.</p>'),
        // Comments are not nodes, in code or in JSX.
        ok('// D-38 explains this\nconst a = 1;'),
        ok('<div>{/* D-38 */}</div>'),
        // Plumbing attributes are not copy.
        ok('<div data-testid="D-38" className="D-38" id="D-38" />'),
        ok('<div data-testid={`row-D-38`} />'),
        // Bare B7 / E2 and look-alikes are not acceptance ids.
        ok('<p>Seat B7, gate E2, B2B sales, ID-4 and PO-D-12.</p>'),
        // Imports and object keys.
        ok("import x from './D-38';"),
        ok("const m = { 'D-38': 1 };"),
        // Tests name the ids they remove.
        ok('<p>Cannot edit (D-38).</p>', 'packages/web/src/screens/x/screen.test.tsx'),
      ],
      invalid: [
        bad('<p>Approved documents cannot be edited (D-38).</p>', 'D-38'),
        bad('<p>See D-237-12 for details.</p>', 'D-237-12'),
        bad('<p>Per D-UX-2 this is hidden.</p>', 'D-UX-2'),
        bad('<p>Required (B7)</p>', '(B7)'),
        bad('<p>Required (E12)</p>', '(E12)'),
        bad('<Field hint="Locked after posting (D-14)." />', 'D-14'),
        bad('<Dialog title="Void (D-38)?" />', 'D-38'),
        bad('<Input placeholder="e.g. D-5" />', 'D-5'),
        bad('<Field aria-label="Rule D-5" />', 'D-5'),
        bad("<Field description={'Locked (D-14)'} />", 'D-14'),
        bad('<p>{`Locked (D-14) ${x}`}</p>', 'D-14'),
        bad("<p>{ok ? 'Fine' : 'Cannot edit (D-38)'}</p>", 'D-38'),
        // Copy assigned to a constant before it is rendered.
        bad("const msg = 'Approved documents cannot be edited (D-38).';", 'D-38'),
      ],
    });
  });
});
