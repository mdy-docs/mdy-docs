import assert from 'node:assert/strict';
import test from 'node:test';

import { markdownToHast } from '../src/markdown.js';

const fences = [
  ['a blank first line', '```\n\nabc\n```', '\nabc\n'],
  ['two blank first lines', '```\n\n\nabc\n```', '\n\nabc\n'],
  ['only blank lines', '```\n\n  \n```', '\n  \n'],
  ['no blank line', '```\nabc\n```', 'abc\n'],
];

for (const [what, source, value] of fences) {
  test(`a fenced block keeps its lines: ${what}`, () => {
    const code = markdownToHast(source).children[0].children[0];
    assert.equal(code.children.map((node) => node.value).join(''), value);
  });
}

test("a table's line endings stay inside the table", () => {
  const table = markdownToHast('| a |\n| - |\n| b |\n').children[0];
  assert.equal(table.tagName, 'table');
  assert.equal(table.children[0].value, '\n');
});
