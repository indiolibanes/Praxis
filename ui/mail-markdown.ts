import { escapeMailHtml } from '../src/domain/mail-html';

// A small Markdown subset for outgoing mail. Input is escaped before any markup is added,
// and the result still goes through the mail HTML allowlist.
const link = (url: string, text: string) => '<a href="' + url + '">' + text + '</a>';
function emphasis(value: string) {
  return value
    .replace(/\*\*(?=\S)([^\n]*?\S)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?![*\w])/g, '$1<em>$2</em>');
}
function inline(source: string) {
  const held: string[] = [];
  const hold = (html: string) => '\u0001' + (held.push(html) - 1) + '\u0001';
  const text = escapeMailHtml(source)
    .replace(/`([^`\n]+)`/g, (_, code: string) => hold('<code>' + code + '</code>'))
    .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, label: string, url: string) =>
      hold(link(url, emphasis(label))),
    )
    .replace(/https?:\/\/(?:(?!&(?:lt|gt|quot|#39);)[^\s\u0001])+/g, (match: string) => {
      const url = match.replace(/[.,;:!?)\]]+$/, '');
      return hold(link(url, url)) + match.slice(url.length);
    });
  let result = emphasis(text);
  // Held parts can contain earlier ones, such as code inside a link label.
  while (/\u0001\d+\u0001/.test(result)) result = result.replace(/\u0001(\d+)\u0001/g, (_, i) => held[Number(i)]!);
  return result;
}

const block = /^(?:```|#{1,4}\s|>|\s*[-*+]\s|\s*\d{1,9}[.)]\s|\s*(?:-{3,}|\*{3,})\s*$)/;
export function markdownToHtml(source: string): string {
  const lines = source.replace(/\r\n?/g, '\n').replace(/\u0001/g, '').split('\n');
  const out: string[] = [];
  let i = 0;
  const take = (pattern: RegExp) => {
    const taken: string[] = [];
    while (i < lines.length && pattern.test(lines[i]!)) taken.push(lines[i++]!);
    return taken;
  };
  while (i < lines.length) {
    const line = lines[i]!;
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (!line.trim()) i++;
    else if (line.startsWith('```')) {
      const code: string[] = [];
      for (i++; i < lines.length && !lines[i]!.startsWith('```'); i++) code.push(lines[i]!);
      i++;
      out.push('<pre><code>' + escapeMailHtml(code.join('\n')) + '</code></pre>');
    } else if (heading) {
      i++;
      const level = heading[1]!.length;
      out.push('<h' + level + '>' + inline(heading[2]!) + '</h' + level + '>');
    } else if (/^\s*(?:-{3,}|\*{3,})\s*$/.test(line)) {
      i++;
      out.push('<hr>');
    } else if (line.startsWith('>')) {
      const quoted = take(/^>/).map((value) => value.replace(/^> ?/, ''));
      out.push('<blockquote>' + quoted.map(inline).join('<br>') + '</blockquote>');
    } else if (/^\s*[-*+]\s/.test(line)) {
      const items = take(/^\s*[-*+]\s/).map((value) => inline(value.replace(/^\s*[-*+]\s+/, '')));
      out.push('<ul><li>' + items.join('</li><li>') + '</li></ul>');
    } else if (/^\s*\d{1,9}[.)]\s/.test(line)) {
      const items = take(/^\s*\d{1,9}[.)]\s/).map((value) => inline(value.replace(/^\s*\d+[.)]\s+/, '')));
      out.push('<ol><li>' + items.join('</li><li>') + '</li></ol>');
    } else {
      const paragraph = [lines[i++]!];
      while (i < lines.length && lines[i]!.trim() && !block.test(lines[i]!)) paragraph.push(lines[i++]!);
      out.push('<p>' + paragraph.map(inline).join('<br>') + '</p>');
    }
  }
  return out.join('\n');
}
