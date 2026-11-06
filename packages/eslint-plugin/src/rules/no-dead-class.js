import { readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Where the token layer lives, relative to this file. A rule option can override it so a
 * workspace that relocates `tokens.css` does not have to fork the rule.
 */
const DEFAULT_TOKENS_PATH = path.resolve(import.meta.dirname, '../../../web/src/styles/tokens.css');

/** @type {Map<string, Namespaces>} */
const cache = new Map();

/**
 * @typedef {{ color: Set<string>, text: Set<string>, container: Set<string>, radius: Set<string>,
 *   shadow: Set<string>, font: Set<string>, weight: Set<string>, breakpoint: Set<string> }} Namespaces
 */

/**
 * The names declared in the `@theme` block of `tokens.css`, grouped by Tailwind namespace.
 *
 * Parsed once per process per path: ESLint calls `create` per file, and re-reading a
 * 400-line CSS file for every one of ~700 source files is the kind of cost that makes a
 * lint rule get switched off. Only the `@theme` block is read because it is the single
 * place D-24 allows Tailwind to learn a name from (`--*: initial` clears the rest).
 *
 * @param {string} file
 * @returns {Namespaces}
 */
function loadNamespaces(file) {
  const hit = cache.get(file);
  if (hit !== undefined) return hit;

  const css = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const start = css.indexOf('@theme');
  const open = css.indexOf('{', start);
  const body = open === -1 || start === -1 ? '' : css.slice(open + 1);

  /** @type {Namespaces} */
  const ns = {
    color: new Set(),
    text: new Set(),
    container: new Set(),
    radius: new Set(),
    shadow: new Set(),
    font: new Set(),
    weight: new Set(),
    breakpoint: new Set(),
  };
  for (const decl of body.matchAll(/--([a-z0-9-]+)\s*:/g)) {
    const name = /** @type {string} */ (decl[1]);
    if (name.startsWith('color-')) ns.color.add(name.slice('color-'.length));
    else if (name.startsWith('font-weight-')) ns.weight.add(name.slice('font-weight-'.length));
    else if (name.startsWith('font-')) ns.font.add(name.slice('font-'.length));
    else if (name.startsWith('text-') && !name.includes('--')) ns.text.add(name.slice(5));
    else if (name.startsWith('container-')) ns.container.add(name.slice('container-'.length));
    else if (name.startsWith('radius-')) ns.radius.add(name.slice('radius-'.length));
    else if (name.startsWith('shadow-')) ns.shadow.add(name.slice('shadow-'.length));
    else if (name.startsWith('breakpoint-')) ns.breakpoint.add(name.slice('breakpoint-'.length));
  }
  cache.set(file, ns);
  return ns;
}

/**
 * Split on `sep` only outside `[...]` and `(...)`, so `data-[state=open]:p-2` and
 * `[&:has(input)]:bg-surface` keep their variant intact.
 *
 * @param {string} text
 * @param {string} sep
 * @returns {string[]}
 */
function splitTopLevel(text, sep) {
  const parts = [];
  let depth = 0;
  let current = '';
  for (const ch of text) {
    if (ch === '[' || ch === '(') depth += 1;
    else if (ch === ']' || ch === ')') depth -= 1;
    if (ch === sep && depth === 0) {
      parts.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  parts.push(current);
  return parts;
}

const NUMERIC = /^\d+(?:\.\d+)?$/;
const FRACTION = /^\d+\/\d+$/;

/** Width keywords Tailwind provides without a theme entry. */
const SIZE_KEYWORDS = new Set([
  'full',
  'none',
  'px',
  'auto',
  'screen',
  'min',
  'max',
  'fit',
  'svw',
  'lvw',
  'dvw',
  'svh',
  'lvh',
  'dvh',
  'lh',
  'stretch',
]);

const TEXT_KEYWORDS = new Set([
  'left',
  'center',
  'right',
  'justify',
  'start',
  'end',
  'wrap',
  'nowrap',
  'balance',
  'pretty',
  'ellipsis',
  'clip',
  'inherit',
]);

const BORDER_STYLE = new Set(['solid', 'dashed', 'dotted', 'double', 'hidden', 'none']);

/**
 * Classify one bare utility (variants, `!`, negative sign and `/opacity` already removed).
 * Returns the offending key and the namespace it was looked up in, or null if it is fine —
 * including when it is not a utility this rule knows about, because a lint rule that
 * guesses is one that gets disabled.
 *
 * @param {string} utility
 * @param {Namespaces} ns
 * @returns {{ prefix: string, key: string, hint: string } | null}
 */
function deadReason(utility, ns) {
  if (utility.startsWith('[') || utility.includes('[') || utility.includes('(')) return null;

  const colorOk = (/** @type {string} */ key) => ns.color.has(key);
  const dead = (
    /** @type {string} */ prefix,
    /** @type {string} */ key,
    /** @type {string} */ hint,
  ) => ({
    prefix,
    key,
    hint,
  });
  const colorHint = 'a --color-* token in tokens.css';

  // Widths: numeric/fraction use the spacing multiplier; a *name* is a --container-* token.
  const width = /^(max-w|min-w|w)-(.+)$/.exec(utility);
  if (width !== null) {
    const prefix = /** @type {string} */ (width[1]);
    const key = /** @type {string} */ (width[2]);
    if (NUMERIC.test(key) || FRACTION.test(key) || SIZE_KEYWORDS.has(key)) return null;
    if (ns.container.has(key)) return null;
    if (key.startsWith('screen-') && ns.breakpoint.has(key.slice('screen-'.length))) return null;
    return dead(prefix, key, `a --container-* token (declared: ${[...ns.container].join(', ')})`);
  }

  const rounded = /^rounded(?:-(?:t|r|b|l|tl|tr|br|bl|s|e|ss|se|es|ee))?-(.+)$/.exec(utility);
  if (rounded !== null) {
    const key = /** @type {string} */ (rounded[1]);
    if (key === 'none' || ns.radius.has(key)) return null;
    return dead('rounded', key, `a --radius-* token (declared: ${[...ns.radius].join(', ')})`);
  }

  const shadow = /^shadow-(.+)$/.exec(utility);
  if (shadow !== null) {
    const key = /** @type {string} */ (shadow[1]);
    if (key === 'none' || key === 'inner' || ns.shadow.has(key) || colorOk(key)) return null;
    return dead('shadow', key, `a --shadow-* token (declared: ${[...ns.shadow].join(', ')})`);
  }

  const font = /^font-(.+)$/.exec(utility);
  if (font !== null) {
    const key = /** @type {string} */ (font[1]);
    if (ns.font.has(key) || ns.weight.has(key)) return null;
    return dead(
      'font',
      key,
      `a --font-* or --font-weight-* token (declared: ${[...ns.font, ...ns.weight].join(', ')})`,
    );
  }

  const text = /^text-(.+)$/.exec(utility);
  if (text !== null) {
    const key = /** @type {string} */ (text[1]);
    if (ns.text.has(key) || colorOk(key) || TEXT_KEYWORDS.has(key)) return null;
    return dead('text', key, `a --text-* size or ${colorHint}`);
  }

  const border = /^border-(.+)$/.exec(utility);
  if (border !== null) {
    let key = /** @type {string} */ (border[1]);
    key = key.replace(/^(?:t|r|b|l|x|y|s|e)-/, '');
    if (/^(?:t|r|b|l|x|y|s|e)$/.test(key)) return null;
    if (NUMERIC.test(key) || BORDER_STYLE.has(key) || colorOk(key)) return null;
    if (key === 'collapse' || key === 'separate' || key.startsWith('spacing-')) return null;
    return dead('border', key, colorHint);
  }

  const bg = /^bg-(.+)$/.exec(utility);
  if (bg !== null) {
    const key = /** @type {string} */ (bg[1]);
    if (colorOk(key)) return null;
    if (
      /^(?:clip|origin|blend|linear|radial|conic|gradient|position|size|repeat|no-repeat)(?:-|$)/.test(
        key,
      ) ||
      /^(?:fixed|local|scroll|cover|contain|auto|none|center|top|bottom|left|right|top-|bottom-|left-|right-|repeat)/.test(
        key,
      )
    ) {
      return null;
    }
    return dead('bg', key, colorHint);
  }

  const ring = /^ring-(.+)$/.exec(utility);
  if (ring !== null) {
    let key = /** @type {string} */ (ring[1]);
    key = key.replace(/^offset-/, '');
    if (NUMERIC.test(key) || key === 'inset' || colorOk(key)) return null;
    return dead('ring', key, colorHint);
  }

  const outline = /^outline-(.+)$/.exec(utility);
  if (outline !== null) {
    let key = /** @type {string} */ (outline[1]);
    key = key.replace(/^offset-/, '');
    if (NUMERIC.test(key) || BORDER_STYLE.has(key) || colorOk(key)) return null;
    return dead('outline', key, colorHint);
  }

  const divide = /^divide-(.+)$/.exec(utility);
  if (divide !== null) {
    let key = /** @type {string} */ (divide[1]);
    key = key.replace(/^(?:x|y)(?:-|$)/, '');
    if (key === '' || key === 'reverse' || NUMERIC.test(key) || BORDER_STYLE.has(key)) return null;
    if (colorOk(key)) return null;
    return dead('divide', key, colorHint);
  }

  const paint = /^(fill|stroke|decoration|placeholder|caret)-(.+)$/.exec(utility);
  if (paint !== null) {
    const prefix = /** @type {string} */ (paint[1]);
    const key = /** @type {string} */ (paint[2]);
    if (NUMERIC.test(key) || colorOk(key)) return null;
    if (key === 'none' || key === 'auto' || key === 'from-font' || BORDER_STYLE.has(key)) {
      return null;
    }
    if (key === 'wavy') return null;
    return dead(prefix, key, colorHint);
  }

  return null;
}

/**
 * A word that looks like a Tailwind utility, used only to decide whether a string that is
 * NOT in a `className`/`cx` position is a class list (`const CONTROL = 'rounded-md …'`).
 */
const UTILITY_SHAPE =
  /^(?:[a-z-]+:|\[[^\]]+\]:)*!?-?(?:flex|grid|block|inline|hidden|p[xytrbl]?|m[xytrbl]?|gap|space|w|h|min|max|size|items|justify|self|text|font|bg|border|rounded|shadow|ring|divide|outline|opacity|overflow|absolute|relative|fixed|sticky|top|left|right|bottom|inset|z|cursor|transition|duration|ease|animate|truncate|underline|uppercase|tabular|leading|tracking|whitespace|break|object|aspect|col|row|order|shrink|grow|basis|sr-only|select|pointer|resize|stroke|fill)(?:-|$|\/)/;

/**
 * @param {string} text
 * @returns {boolean}
 */
function looksLikeClassList(text) {
  const words = text.split(/\s+/).filter(Boolean);
  return words.length >= 2 && words.every((word) => UTILITY_SHAPE.test(word));
}

/**
 * Flags Tailwind utilities that name a token which `tokens.css` does not declare (DS-L6).
 *
 * Why this is a lint rule and not a compiler error: D-24 clears Tailwind's built-in theme
 * (`--*: initial`), so `max-w-md` or `rounded-2xl` is not an error — it compiles to **no
 * CSS**, and the element silently loses its constraint. Thirty-four `max-w-{sm,md,xl,…}`
 * sites shipped that way: the screens looked unconstrained and nobody could say why. A
 * class with no token behind it is the same kind of defect as a raw colour, and needs the
 * same kind of gate.
 *
 * Scanned: string literals and template chunks inside a `className`/`class` attribute or a
 * `cx(...)` call, plus any other string that is wholly made of utility-shaped words (the
 * `const CONTROL_CLASSES = '…'` idiom). Deliberately not scanned: arbitrary strings, so a
 * route fragment like `to-match-${id}` is never mistaken for a `to-*` gradient stop.
 * Variants (`md:`, `hover:`, `data-[…]:`, `[&…]:`) are stripped, arbitrary values
 * (`w-[3px]`) and numeric spacing are allowed, and a utility whose prefix this rule does
 * not model is left alone.
 *
 * @type {import('eslint').Rule.RuleModule}
 */
export const noDeadClass = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow Tailwind utilities that name a token not declared in tokens.css',
    },
    schema: [
      {
        type: 'object',
        properties: {
          tokensPath: {
            type: 'string',
            description: 'Absolute path to tokens.css. Defaults to packages/web/src/styles.',
          },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      deadClass:
        "'{{token}}' has no token behind it: '{{key}}' is not declared for '{{prefix}}-*' in " +
        'src/styles/tokens.css, so Tailwind emits no CSS for it (D-24 clears the stock ' +
        'theme). Use {{hint}}, or declare the token (DS-L6).',
    },
  },
  create(context) {
    const options = /** @type {{ tokensPath?: string } | undefined} */ (context.options[0]);
    const ns = loadNamespaces(options?.tokensPath ?? DEFAULT_TOKENS_PATH);
    /** @type {WeakSet<object>} */
    const seen = new WeakSet();

    /**
     * @param {import('estree').Node} node
     * @param {string} text
     * @param {{ skipFirst?: boolean, skipLast?: boolean }} [edges]
     */
    function scan(node, text, edges = {}) {
      if (seen.has(node)) return;
      seen.add(node);
      const words = text.split(/\s+/).filter(Boolean);
      // A template chunk abutting `${…}` ends or starts mid-word (`bg-${tone}`), and a
      // partial word is not a class.
      if (edges.skipFirst && !/^\s/.test(text)) words.shift();
      if (edges.skipLast && !/\s$/.test(text)) words.pop();
      for (const word of words) {
        const segments = splitTopLevel(word, ':');
        let utility = /** @type {string} */ (segments[segments.length - 1]);
        utility = utility.replace(/^!/, '').replace(/!$/, '').replace(/^-/, '');
        const slash = splitTopLevel(utility, '/');
        if (slash.length > 1) utility = slash.slice(0, -1).join('/');
        // `w-1/2` is a fraction, not an opacity: put it back if the tail is numeric.
        if (
          slash.length > 1 &&
          /^\d+$/.test(/** @type {string} */ (slash[slash.length - 1])) &&
          /^(?:max-w|min-w|w)-\d+$/.test(utility)
        ) {
          utility = slash.join('/');
        }
        const reason = deadReason(utility, ns);
        if (reason === null) continue;
        context.report({
          node,
          messageId: 'deadClass',
          data: { token: word, key: reason.key, prefix: reason.prefix, hint: reason.hint },
        });
      }
    }

    /**
     * @param {import('estree').Node & { parent?: import('estree').Node }} node
     * @returns {boolean}
     */
    function inClassContext(node) {
      for (
        let cur = /** @type {any} */ (node).parent;
        cur !== undefined && cur !== null;
        cur = cur.parent
      ) {
        if (
          cur.type === 'JSXAttribute' &&
          (cur.name.name === 'className' || cur.name.name === 'class')
        ) {
          return true;
        }
        if (cur.type === 'CallExpression' && cur.callee.type === 'Identifier') {
          if (cur.callee.name === 'cx' || cur.callee.name === 'clsx') return true;
        }
        if (
          cur.type === 'JSXElement' ||
          cur.type === 'FunctionDeclaration' ||
          cur.type === 'ArrowFunctionExpression' ||
          cur.type === 'Program'
        ) {
          return false;
        }
      }
      return false;
    }

    return {
      Literal(node) {
        if (typeof node.value !== 'string') return;
        const parent = /** @type {any} */ (node).parent;
        if (parent.type === 'MemberExpression' && parent.property === node) return;
        if (parent.type === 'ImportDeclaration' || parent.type === 'ExportNamedDeclaration') return;
        if (parent.type === 'Property' && parent.key === node) return;
        if (inClassContext(node) || looksLikeClassList(node.value)) scan(node, node.value);
      },
      TemplateElement(node) {
        const text = node.value.cooked ?? node.value.raw;
        const template = /** @type {any} */ (node).parent;
        const index = template.quasis.indexOf(node);
        const edges = { skipFirst: index > 0, skipLast: index < template.quasis.length - 1 };
        if (template.parent?.type === 'TaggedTemplateExpression') return;
        if (inClassContext(node) || looksLikeClassList(text)) scan(node, text, edges);
      },
    };
  },
};
