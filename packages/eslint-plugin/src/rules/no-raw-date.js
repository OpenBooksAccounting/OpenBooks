import { ESLintUtils } from '@typescript-eslint/utils';
import ts from 'typescript';

/**
 * Property or variable names that carry a wire date: `dueDate`, `issuedOn`, `createdAt`,
 * `entryDate`, a bare `date`, and `asOf`. Lowercase `date` only counts as a whole name,
 * because as a suffix it matches `update`, `candidate` and `validate`.
 *
 * Name-based on purpose: wire dates are plain `string` (`CalendarDate` is an alias, not a
 * brand), so the type alone cannot tell `dueDate` from `memo`. DS-D1 records the better
 * fix, a branded type in the API layer, after which this rule would key off the type.
 */
const DATE_NAME = /^(?:date|asOf)$|[a-z0-9](?:Date|At|On)$/;

/**
 * @param {import('typescript').Type} type
 * @returns {boolean}
 */
function isStringLike(type) {
  if (type.isUnion()) {
    const parts = type.types.filter(
      (t) => !(t.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined | ts.TypeFlags.Void)),
    );
    return parts.length > 0 && parts.every(isStringLike);
  }
  return (type.flags & ts.TypeFlags.StringLike) !== 0;
}

/**
 * The trailing name of an expression, looking through `!`, `?.` and parentheses.
 *
 * @param {any} node
 * @returns {string | null}
 */
function nameOf(node) {
  switch (node.type) {
    case 'Identifier':
      return node.name;
    case 'MemberExpression':
      return !node.computed && node.property.type === 'Identifier' ? node.property.name : null;
    case 'ChainExpression':
    case 'TSNonNullExpression':
      return nameOf(node.expression);
    default:
      return null;
  }
}

/**
 * Bans rendering a wire date string as-is (DS-D1).
 *
 * The API sends dates as `YYYY-MM-DD`. Rendered raw, a person reads `2026-10-05`, which
 * is neither how they write dates nor consistent with the screen next door that formats
 * it. The formatters in `lib/dates.ts` (`formatDate`, `formatDateRange`,
 * `formatTimestamp`) parse the parts by hand and so also avoid the `new Date('YYYY-MM-DD')`
 * UTC shift that renders yesterday's date west of Greenwich.
 *
 * Reported: a JSX expression child (looking through `?:`, `??`, `||` and `&&` arms) whose
 * type is string and whose final identifier or property name looks like a date. A call
 * such as `formatDate(x.dueDate)` is a CallExpression, not a name, so wrapped values are
 * exempt without special-casing, and so are attributes (`key`, `value`, `min`, `max`,
 * `dateTime`) because only children are inspected.
 *
 * @type {import('@typescript-eslint/utils').TSESLint.RuleModule<'rawDate', []>}
 */
export const noRawDate = {
  meta: {
    type: 'suggestion',
    docs: {
      description: 'Disallow rendering a wire date string without formatDate/formatTimestamp',
    },
    schema: [],
    messages: {
      rawDate:
        "'{{name}}' is a wire date and would render as YYYY-MM-DD. Wrap it in formatDate, " +
        'formatDateRange or formatTimestamp from lib/dates (DS-D1).',
    },
  },
  create(context) {
    const services = ESLintUtils.getParserServices(context);

    /**
     * @param {any} expr
     * @returns {any[]}
     */
    function leaves(expr) {
      switch (expr.type) {
        case 'ConditionalExpression':
          return [...leaves(expr.consequent), ...leaves(expr.alternate)];
        case 'LogicalExpression':
          return expr.operator === '&&'
            ? leaves(expr.right)
            : [...leaves(expr.left), ...leaves(expr.right)];
        default:
          return [expr];
      }
    }

    return {
      JSXExpressionContainer(node) {
        const parentType = /** @type {any} */ (node).parent.type;
        if (parentType !== 'JSXElement' && parentType !== 'JSXFragment') return;
        if (node.expression.type === 'JSXEmptyExpression') return;
        for (const leaf of leaves(node.expression)) {
          const name = nameOf(leaf);
          if (name === null || !DATE_NAME.test(name)) continue;
          if (!isStringLike(services.getTypeAtLocation(leaf))) continue;
          context.report({ node: leaf, messageId: 'rawDate', data: { name } });
        }
      },
    };
  },
};
