// Compare compiled scripts, including inline shader strings, across a formatting change.
import { parse } from 'acorn';
import fs from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import assert from 'node:assert/strict';
import helpers from '../web/tests/scripts.cjs';

const [before, after] = process.argv.slice(2);
assert.ok(before && after, 'Supply two compiled HTML files');
function scripts(name) {
  const html = fs.readFileSync(name, 'utf8');
  const extract = (s) =>
    [...s.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
      .filter((m) => !m[1].includes('__viewer64'))
      .map((m) => m[2]);
  return [...extract(html), ...extract(helpers.viewerHTML(html))];
}
function ast(source) {
  const tree = parse(source, { ecmaVersion: 'latest' });
  return JSON.parse(
    JSON.stringify(tree, (k, v) => {
      // Prettier removes redundant statements, simplifies quoted keys and
      // reassociates identical short-circuit operators without reordering operands.
      if (Array.isArray(v) && k === 'body') return v.filter((node) => node.type !== 'EmptyStatement');
      if (v?.type === 'Property' && !v.computed && v.key.type === 'Identifier')
        return { ...v, key: { type: 'Literal', value: v.key.name } };
      if (
        v?.type === 'LogicalExpression' &&
        v.right.type === 'LogicalExpression' &&
        v.right.operator === v.operator
      ) {
        let n = v;
        while (n.right.type === 'LogicalExpression' && n.right.operator === n.operator)
          n = { ...n, left: { ...n, left: n.left, right: n.right.left }, right: n.right.right };
        return n;
      }
      if (k === 'start' || k === 'end' || k === 'raw') return undefined;
      return typeof v === 'bigint' ? String(v) : v;
    }),
  );
}
const a = scripts(before),
  b = scripts(after);
assert.equal(a.length, b.length);
for (const [i, source] of a.entries()) {
  if (source === b[i]) continue;
  if (!isDeepStrictEqual(ast(source), ast(b[i]))) throw Error('Different syntax tree in script ' + i);
}
console.log(a.length + ' script blocks equivalent');
