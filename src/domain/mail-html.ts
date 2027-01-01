import type { DefaultTreeAdapterMap } from 'parse5';
// parse5 also returns comments. A missing tag skips them before attribute access.
type ParsedNode = Partial<DefaultTreeAdapterMap['element']> & {nodeName: string; value?: string};
type Part = {text: string; tag?: never; children?: never} | {tag: string; attrs: Record<string,string>; styling: Record<string,string>; children: Part[]};
import { parseFragment } from 'parse5';
import { validMailHostname } from './mail-providers';

export const maxMailHtml = 64 * 1024;
// Received mail is often far heavier than anything composed here: nested layout tables,
// inline styles and long tracking addresses. It is read within wider, still bounded, limits.
export const maxReceivedHtml = 1024 * 1024;
export const maxRenderedHtml = 256 * 1024;
const tags = new Set('a b blockquote br code div em h1 h2 h3 h4 hr i img li ol p pre s small span strong sub sup table tbody td th thead tr u ul'.split(' '));
const discard = new Set(['applet', 'audio', 'embed', 'form', 'iframe', 'input', 'math', 'object', 'script', 'select', 'style', 'svg', 'template', 'textarea', 'video']);
const voidTags = new Set(['br', 'hr', 'img']);
const styles: Record<string,RegExp> = {
  color: /^(?:#[\da-f]{3}(?:[\da-f]{3})?|rgb\(\d{1,3}, ?\d{1,3}, ?\d{1,3}\)|black|white|gray|red|blue|green|purple|navy|teal|maroon|orange)$/i,
  'background-color': /^(?:#[\da-f]{3}(?:[\da-f]{3})?|rgb\(\d{1,3}, ?\d{1,3}, ?\d{1,3}\)|black|white|gray|red|blue|green|purple|navy|teal|maroon|orange|transparent)$/i,
  'font-size': /^(?:1[2-9]|[23]\d)px$/,
  'font-weight': /^(?:normal|bold|[1-9]00)$/,
  'font-style': /^(?:normal|italic)$/,
  'text-align': /^(?:left|right|center|justify)$/,
  'text-decoration': /^(?:none|underline|line-through)$/,
};

export const escapeMailHtml = (value: unknown) => String(value).replace(/[&<>"']/g, char =>
  ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]!);
export const contentId = (value: unknown) => {
  if (typeof value !== 'string') return null;
  const id = value.trim().replace(/^<|>$/g, '').toLowerCase();
  return /^[a-z0-9_.+@-]{1,200}$/.test(id) ? id : null;
};

function url(value: unknown, image: boolean) {
  if (typeof value !== 'string' || value.length > 2048 || /[\u0000-\u0020\u007f]/.test(value)) return null;
  try {
    if (image && /^cid:/i.test(value)) {
      const id = contentId(decodeURIComponent(value.slice(4)));
      return id ? 'cid:' + id : null;
    }
    const parsed = new URL(value);
    if (parsed.username || parsed.password) return null;
    if (image) return parsed.protocol === 'https:' && validMailHostname(parsed.hostname) && !parsed.port ? parsed.href : null;
    return ['https:', 'http:'].includes(parsed.protocol) ? parsed.href : null;
  } catch {
    return null;
  }
}

// Preview lines and other text the sender hid. Styles are rebuilt here, so without this
// they would become visible at the top of the message.
function concealed(value = '') {
  const style = value.toLowerCase().replace(/\s*!important/g, '');
  const has = (pattern: string) => new RegExp('(^|;)\\s*' + pattern + '\\s*(;|$)').test(style);
  return has('display\\s*:\\s*none') || has('visibility\\s*:\\s*hidden') ||
    (has('max-height\\s*:\\s*0(px)?') && has('overflow\\s*:\\s*hidden'));
}

function safeStyles(value = '') {
  const result: Record<string,string> = {};
  for (const declaration of value.split(';').slice(0, 32)) {
    const [key, val, extra] = declaration.split(':').map(part => part.trim().toLowerCase()) as [string,string,string?];
    if (extra === undefined && Object.hasOwn(styles, key) && styles[key]!.test(val)) result[key] = val;
    // Buttons are usually painted with the shorthand; only a plain colour is taken from it.
    else if (extra === undefined && key === 'background' && styles['background-color']!.test(val)) result['background-color'] ??= val;
  }
  return result;
}

// Use the HTML parser without creating a browser document. Only the typed
// nodes below can reach the renderer or be serialized into outgoing mail.
export function mailNodes(html: string, { outgoingCids, received = false }: {outgoingCids?: ReadonlySet<string | undefined>; received?: boolean} = {}) {
  if (typeof html !== 'string' || html.length > (received ? maxReceivedHtml : maxMailHtml)) return [];
  let remaining = received ? 20000 : 4000;
  const maxDepth = received ? 100 : 32;
  function visit(nodes: ParsedNode[], depth: number): Part[] {
    const result = [];
    for (const node of nodes) {
      if (--remaining < 0) break;
      if (node.nodeName === '#text') {
        result.push({ text: node.value! });
        continue;
      }
      const tag = node.tagName;
      if (!tag || depth >= maxDepth || discard.has(tag) || node.namespaceURI !== 'http://www.w3.org/1999/xhtml') continue;
      if (received && concealed(node.attrs?.find(attr => attr.name === 'style')?.value)) continue;
      if (!tags.has(tag)) {
        result.push(...visit(node.childNodes ?? [], depth + 1));
        continue;
      }
      const attrs = Object.fromEntries(node.attrs!.filter(attr => !attr.namespace).map(attr => [attr.name, attr.value]));
      const clean: Record<string,string> = {};
      if (tag === 'img') {
        const src = url(attrs.src, true);
        if (!src || (outgoingCids && (!src.startsWith('cid:') || !outgoingCids.has(src.slice(4))))) continue;
        clean.src = src;
        clean.alt = attrs.alt?.slice(0, 300) ?? '';
        if (/^(?:[1-9]\d{0,2}|1[01]\d\d|1200)$/.test(attrs.width ?? '')) clean.width = attrs.width!;
      } else if (tag === 'a') {
        const href = url(attrs.href, false);
        if (href) clean.href = href;
      }
      if (tag === 'td' || tag === 'th') {
        for (const key of ['colspan', 'rowspan']) {
          if (/^[1-9]$/.test(attrs[key] ?? '')) clean[key] = attrs[key]!;
        }
      }
      if (['ltr', 'rtl', 'auto'].includes(attrs.dir!)) clean.dir = attrs.dir!;
      const styling = safeStyles(attrs.style);
      // Senders often color cells with the old attribute; light text depends on it.
      if (!styling['background-color'] && styles['background-color']!.test(attrs.bgcolor ?? '')) styling['background-color'] = attrs.bgcolor!.toLowerCase();
      if (!styling['text-align'] && /^(?:left|right|center|justify)$/.test(attrs.align ?? '')) styling['text-align'] = attrs.align!;
      result.push({ tag, attrs: clean, styling, children: visit(node.childNodes ?? [], depth + 1) });
    }
    return result;
  }
  return visit(parseFragment(html).childNodes, 0);
}

export function serializeMail(nodes: Part[]): string {
  return nodes.map(node => {
    if ('text' in node) return escapeMailHtml(node.text);
    const attrs = Object.entries(node.attrs).map(([key, value]) => ` ${key}="${escapeMailHtml(value)}"`);
    const styling = Object.entries(node.styling).map(([key, value]) => `${key}:${value}`).join(';');
    if (styling) attrs.push(` style="${styling}"`);
    const open = `<${node.tag}${attrs.join('')}>`;
    return voidTags.has(node.tag) ? open : open + serializeMail(node.children) + `</${node.tag}>`;
  }).join('');
}

export function mailPlainText(nodes: Part[]) {
  const block = new Set(['blockquote', 'br', 'div', 'h1', 'h2', 'h3', 'h4', 'hr', 'li', 'p', 'pre', 'tr', 'ul', 'ol', 'table']);
  function text(entries: Part[]): string {
    return entries.map(node => 'text' in node ? node.text : node.tag === 'img' ? node.attrs.alt :
      text(node.children) + (block.has(node.tag) ? '\n' : ['td', 'th'].includes(node.tag) ? ' ' : '')).join('');
  }
  return text(nodes).replace(/\n{3,}/g, '\n\n').trim();
}

const namedColors: Record<string, string> = {
  black: '#000000', white: '#ffffff', gray: '#808080', red: '#ff0000', blue: '#0000ff', green: '#008000',
  purple: '#800080', navy: '#000080', teal: '#008080', maroon: '#800000', orange: '#ffa500',
};
// The reader's dark surface, used to judge whether a sender's text color stays legible on it.
export const mailSurface = '#241c38';

function channels(value: string): number[] | null {
  const color = namedColors[value] ?? value;
  const hex = /^#([\da-f]{3}|[\da-f]{6})$/.exec(color)?.[1];
  if (hex) {
    const full = hex.length === 3 ? [...hex].map(digit => digit + digit).join('') : hex;
    return [0, 2, 4].map(at => parseInt(full.slice(at, at + 2), 16));
  }
  return /^rgb\(/.test(color) ? (color.match(/\d+/g) ?? []).map(Number) : null;
}
const luminance = (rgb: number[]) => {
  const [r, g, b] = rgb.map(channel => {
    const c = Math.min(channel, 255) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export function contrast(a: string, b: string) {
  const [x, y] = [a, b].map(value => luminance(channels(value) ?? [0, 0, 0])) as [number, number];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
const chroma = (rgb: number[]) => Math.max(...rgb) - Math.min(...rgb);

// Refit one element's colors to the dark theme. Pale backgrounds and dull text give way
// to the theme; buttons and highlights keep their color, with text that can be read on it.
export function themeColors(tag: string, styling: Record<string, string>, ground: string | null) {
  const { color, 'background-color': background, ...result } = styling;
  const fill = background ? channels(background) : null;
  const kept = fill && (luminance(fill) <= 0.4 || (chroma(fill) >= 80 && luminance(fill) < 0.75)) ? background! : null;
  const under = kept ?? ground;
  if (kept) result['background-color'] = kept;
  if (under) {
    const readable = contrast('#ffffff', under) >= contrast('#111111', under) ? '#ffffff' : '#111111';
    if (color && contrast(color, under) >= 4.5) result.color = color;
    else if (color || kept || tag === 'a') result.color = readable;
  } else if (color && chroma(channels(color) ?? [0, 0, 0]) >= 60 && contrast(color, mailSurface) >= 4.5) result.color = color;
  return { styling: result, ground: under };
}
