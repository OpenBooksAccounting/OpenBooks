/**
 * A roadmap decision id (`D-38`, `D-237-12`) or a namespaced one (`D-UX-2`, `D-M2`), and
 * the parenthesised acceptance ids (`(B7)`, `(E12)`) the roadmap uses.
 *
 * The lookbehind (no letter, digit or hyphen before the `D`) keeps `ID-4` and `PO-D-12` style identifiers from matching, and the
 * acceptance form requires the parentheses on purpose: a bare `B7` is a seat number or a
 * part code often enough that matching it would make copy unwritable.
 */
const INTERNAL_ID =
  /(?<![A-Za-z0-9-])(?:D-[A-Z]+-\d+|D-[A-Z]\d+|D-\d+(?:-\d+)?)(?![A-Za-z0-9])|\((?:B|E)\d{1,3}\)/;

/**
 * JSX props whose string value is shown to a person. Any other attribute (`className`,
 * `data-testid`, `to`, `id`) is plumbing, and a decision id in one is not copy.
 */
const COPY_PROPS = new Set([
  'hint',
  'title',
  'description',
  'label',
  'aria-label',
  'placeholder',
  'consequence',
  'subtitle',
  'body',
  'message',
  'confirmLabel',
  'emptyMessage',
]);

/**
 * Is this expression the direct value of a JSX attribute that is not a copy prop
 * (`className={'…'}`, `data-testid={`…`}`)?
 *
 * @param {any} node
 * @returns {boolean}
 */
function isPlumbingAttribute(node) {
  const container = node.parent;
  if (container?.type !== 'JSXExpressionContainer') return false;
  const attribute = container.parent;
  return attribute?.type === 'JSXAttribute' && !COPY_PROPS.has(attribute.name.name);
}

/**
 * Keeps internal bookkeeping ids out of user-visible text (DS-X1).
 *
 * `D-38` is a pointer into ROADMAP.md. It means something to the people who wrote the
 * roadmap and nothing to the person reading an error, so copy that cites one reads as
 * though the product is footnoting itself. The reference belongs in a code comment, where
 * it already does its job; the on-screen sentence should say what the decision *means*.
 *
 * Scope is chosen to keep the false-positive rate near zero rather than to be exhaustive:
 * JSX text; string and template values of copy props; string literals that are JSX
 * expression children; and, because copy is often assigned to a constant before it is
 * rendered (`const msg = 'Approved documents cannot be edited (D-38).'`), every other
 * string literal in the files the config points the rule at. Comments are never nodes,
 * import specifiers are skipped, and test files are skipped by name because a test
 * legitimately names the id it is removing.
 *
 * The config applies it to `screens/**` and `components/**` only.
 *
 * @type {import('eslint').Rule.RuleModule}
 */
export const noInternalIdsInCopy = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow roadmap decision and acceptance ids in user-visible copy',
    },
    schema: [],
    messages: {
      internalId:
        "'{{id}}' is an internal roadmap reference and means nothing to the reader. Say what " +
        'the rule is instead, and leave the id in a code comment (DS-X1).',
    },
  },
  create(context) {
    const filename = context.filename.replaceAll('\\', '/');
    if (/\.(?:test|spec)\.[jt]sx?$/.test(filename)) return {};

    /**
     * @param {import('estree').Node} node
     * @param {string} text
     */
    function check(node, text) {
      const match = INTERNAL_ID.exec(text);
      if (match === null) return;
      context.report({ node, messageId: 'internalId', data: { id: match[0] } });
    }

    return {
      /** @param {any} node */
      JSXText(node) {
        check(node, node.value);
      },
      Literal(node) {
        if (typeof node.value !== 'string') return;
        const parent = /** @type {any} */ (node).parent;
        switch (parent.type) {
          case 'ImportDeclaration':
          case 'ExportNamedDeclaration':
          case 'ExportAllDeclaration':
            return;
          case 'JSXAttribute':
            if (!COPY_PROPS.has(parent.name.name)) return;
            break;
          case 'JSXExpressionContainer':
            if (isPlumbingAttribute(node)) return;
            break;
          case 'Property':
            // An object key is an identifier-ish token, not a sentence.
            if (parent.key === node && !parent.computed) return;
            break;
          case 'MemberExpression':
            if (parent.property === node) return;
            break;
          default:
            break;
        }
        check(node, node.value);
      },
      TemplateElement(node) {
        const template = /** @type {any} */ (node).parent;
        if (template.parent?.type === 'TaggedTemplateExpression') return;
        if (isPlumbingAttribute(template)) return;
        check(node, node.value.cooked ?? node.value.raw);
      },
    };
  },
};
