import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const built = await build({ entryPoints: ['ui/mail-markdown.ts'], bundle: true, write: false, format: 'esm' });
const { markdownToHtml } = await import('data:text/javascript;base64,' + Buffer.from(built.outputFiles[0].text).toString('base64'));

test('Markdown produces the mail HTML subset', () => {
  assert.equal(markdownToHtml('## Title\n\n**Bold** and *soft*\nnext'), '<h2>Title</h2>\n<p><strong>Bold</strong> and <em>soft</em><br>next</p>');
  assert.equal(markdownToHtml('- one\n- two\n\n1. first\n> quoted\n---'),
    '<ul><li>one</li><li>two</li></ul>\n<ol><li>first</li></ol>\n<blockquote>quoted</blockquote>\n<hr>');
  assert.equal(markdownToHtml('```\n<b> **x**\n```'), '<pre><code>&lt;b&gt; **x**</code></pre>');
});

test('Markdown links only web addresses and keeps their punctuation', () => {
  assert.equal(markdownToHtml('See https://example.org/a_*b*?x=1&y=2.'),
    '<p>See <a href="https://example.org/a_*b*?x=1&amp;y=2">https://example.org/a_*b*?x=1&amp;y=2</a>.</p>');
  assert.equal(markdownToHtml('[`code` site](https://example.org)'), '<p><a href="https://example.org"><code>code</code> site</a></p>');
  assert.equal(markdownToHtml('<https://example.org>'), '<p>&lt;<a href="https://example.org">https://example.org</a>&gt;</p>');
});

test('Markdown never turns input into active markup', () => {
  const html = markdownToHtml('<script>alert(1)</script> [x](javascript:alert(1)) "quote" \u00010\u0001');
  assert.doesNotMatch(html, /<script|href=|\u0001/);
});
