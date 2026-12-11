import { mailNodes } from '../../src/mail-html.mjs';

// Construct elements without handing message markup to the browser parser.
export function renderMailContent(parent, html, { inline = () => null, external = false } = {}) {
  const nodes = mailNodes(html);
  let blocked = false;
  let images = 0;
  function append(target, entries) {
    for (const node of entries) {
      if ('text' in node) {
        target.append(document.createTextNode(node.text));
        continue;
      }
      const element = document.createElement(node.tag);
      for (const [key, value] of Object.entries(node.attrs)) {
        if (key !== 'src') element.setAttribute(key, value);
      }
      if (node.tag === 'a' && node.attrs.href) {
        element.target = '_blank';
        element.rel = 'noopener noreferrer';
        element.referrerPolicy = 'no-referrer';
      }
      if (node.tag === 'img') {
        if (++images > 16) continue;
        const source = node.attrs.src;
        const embedded = source.startsWith('cid:');
        if (!embedded && !external) blocked = true;
        const src = embedded ? inline(source.slice(4))
          : external && new URL(source).origin !== location.origin ? source : null;
        if (!src) {
          if (node.attrs.alt) target.append(document.createTextNode(node.attrs.alt));
          continue;
        }
        element.referrerPolicy = 'no-referrer';
        element.loading = 'lazy';
        element.decoding = 'async';
        element.src = src;
      }
      for (const [key, value] of Object.entries(node.styling)) element.style.setProperty(key, value);
      append(element, node.children);
      target.append(element);
    }
  }
  const fragment = document.createDocumentFragment();
  append(fragment, nodes);
  parent.replaceChildren(fragment);
  return { blocked, rendered:parent.hasChildNodes() };
}
