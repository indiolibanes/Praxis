import assert from 'node:assert/strict';

// Text of one DOM text node as CSS renders it (S8-R02 to S8-R04). Runs in the page, so it uses no outer bindings.
// Only spaces, tabs and line breaks collapse (CSS Text); form feed, NBSP and other Unicode spaces are content.
// Preserved modes return the raw text; pre-line keeps line breaks. In collapsing modes a horizontal edge run is
// kept as written, and an edge run that is only line breaks and indentation counts as one space exactly when
// layout gives it width or removing it moves the content after it (a separator at a soft wrap), and as nothing
// otherwise (indentation between blocks, after a forced break, in flex and grid containers). A lone CR renders as a
// space; in pre-line only LF and CRLF break lines.
export function renderedText(node) {
  const text = node.data;
  const style = getComputedStyle(node.parentElement);
  const collapse = style.whiteSpaceCollapse || { pre: 'preserve', 'pre-wrap': 'preserve', 'break-spaces': 'break-spaces',
    'pre-line': 'preserve-breaks' }[style.whiteSpace] || 'collapse';
  if (collapse === 'preserve-breaks') return text.replace(/\r\n/gu, '\n').replace(/\r/gu, ' ').replace(/[\t ]*\n[\t ]*/gu, '\n').replace(/[\t ]+/gu, ' ');
  if (collapse !== 'collapse') return text;
  const edge = (run, start) => {
    const horizontal = run.split(/[\n\r]/u)[0];
    if (horizontal || !run) return horizontal;
    const range = document.createRange();
    range.setStart(node, start);
    range.setEnd(node, start + run.length);
    if ([...range.getClientRects()].some(rect => rect.width > 0)) return ' ';
    // A separator at a soft wrap has no width but still decides where the line breaks: remove it, see whether the
    // content after it moves, and restore it before returning (no task boundary, so nothing repaints in between).
    const after = [];
    for (let next = node.nextSibling; next; next = next.nextSibling) after.push(next);
    const where = () => after.flatMap(next => {
      const box = document.createRange();
      box.selectNode(next);
      return [...box.getClientRects()].map(rect => rect.x + ',' + rect.y);
    }).join(' ');
    const before = where();
    node.data = text.slice(0, start) + text.slice(start + run.length);
    try { return where() !== before ? ' ' : ''; }
    finally { node.data = text; }
  };
  const lead = text.match(/^[\t\n\r ]*/u)[0];
  if (lead.length === text.length) return edge(text, 0);
  const tail = text.match(/[\t\n\r ]*$/u)[0];
  const end = text.length - tail.length;
  return edge(lead, 0) + text.slice(lead.length, end).replace(/[\t\n\r ]+/gu, ' ') + edge(tail, end);
}
export const renderedTextScript = { content: 'window.__praxisRenderedText = ' + renderedText + ';' };

// Fixed DOM cases for renderedText, run before any scenario so CI exercises the normaliser itself.
export async function selfTest(browser) {
  const page = await browser.newPage();
  try {
    await page.setContent('<!doctype html><body></body>');
    await page.evaluate(renderedTextScript.content);
    const results = await page.evaluate(cases => cases.map(([input, mode, layout]) => {
      const holder = document.createElement(layout === 'block' ? 'div' : 'p');
      holder.style.whiteSpace = mode;
      if (layout === 'hidden') holder.hidden = true;
      if (layout === 'wrapped' || layout === 'broken') holder.style.cssText += ';width: 2ch; font: 20px monospace';
      if (layout === 'flex') holder.style.display = 'flex';
      const tag = layout === 'block' ? 'div' : 'span';
      const before = document.createElement(tag), after = document.createElement(tag);
      before.textContent = 'A'; after.textContent = 'B';
      if (layout === 'broken') before.append(document.createElement('br'));
      const node = document.createTextNode(input);
      holder.append(before, node, after);
      document.body.replaceChildren(holder);
      const result = window.__praxisRenderedText(node);
      if (node.data !== input) throw new Error('text was not restored');
      return result;
    }), textCases.map(([input, mode, layout]) => [input, mode, layout]));
    const failures = textCases.map(([input, mode, layout, expected], i) => ({ input, mode, layout, expected, got: results[i] }))
      .filter(result => result.got !== result.expected);
    assert.deepEqual(failures, [], 'renderedText self-test');
    console.log(textCases.length, 'text normalisation cases passed');
  } finally { await page.close(); }
}
const textCases = [
  ['Dear A,\n\n  B\t', 'pre-wrap', 'inline', 'Dear A,\n\n  B\t'],
  ['\u202eabc\u00a0', 'normal', 'inline', '\u202eabc\u00a0'],
  // input, white-space, layout (inline | block | hidden | wrapped | broken | flex), expected
  ['a\rb', 'pre-line', 'inline', 'a b'], ['a\r\nb', 'pre-line', 'inline', 'a\nb'], ['a\n\nb', 'pre-line', 'inline', 'a\n\nb'],
  ['\n', 'normal', 'wrapped', ' '], ['\n    ', 'normal', 'wrapped', ' '], ['\n', 'normal', 'broken', ''], ['\n', 'normal', 'flex', ''],
  ['a b', 'normal', 'inline', 'a b'], ['a  b', 'normal', 'inline', 'a b'], ['a\t\n b', 'normal', 'inline', 'a b'],
  ['a\fb', 'normal', 'inline', 'a\fb'], ['a\u00a0b', 'normal', 'inline', 'a\u00a0b'], ['\u202f', 'normal', 'inline', '\u202f'],
  ['\u2009', 'normal', 'inline', '\u2009'], ['\u3000', 'normal', 'inline', '\u3000'],
  ['\n', 'normal', 'inline', ' '], ['\r', 'normal', 'inline', ' '], ['\n    ', 'normal', 'inline', ' '],
  ['\n    ', 'normal', 'block', ''], ['\n    ', 'normal', 'hidden', ''],
  [' a', 'normal', 'inline', ' a'], ['a ', 'normal', 'inline', 'a '], ['a\t', 'normal', 'inline', 'a\t'],
  ['a\n    ', 'normal', 'inline', 'a '], ['a\n    ', 'normal', 'block', 'a'], ['  a b  ', 'nowrap', 'inline', '  a b  '],
  ['a\nb', 'pre-wrap', 'inline', 'a\nb'], ['a  b', 'pre-wrap', 'inline', 'a  b'], ['a\tb', 'pre', 'inline', 'a\tb'],
  ['a  b', 'break-spaces', 'inline', 'a  b'],
  ['a  \n  b', 'pre-line', 'inline', 'a\nb'], ['a\t b', 'pre-line', 'inline', 'a b'], ['a\nb', 'pre-line', 'inline', 'a\nb'],
];

