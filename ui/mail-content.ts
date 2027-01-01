import { mailNodes, themeColors } from '../src/domain/mail-html';

// Construct elements without handing message markup to the browser parser.
type Part =
  | { text: string }
  | { tag: string; attrs: Record<string, string>; styling: Record<string, string>; children: Part[] };
export function renderMailContent(
  parent: HTMLElement,
  html: string,
  { inline, external = false, original = false }: { inline: (cid: string) => string | null | undefined; external?: boolean; original?: boolean },
) {
  const nodes = mailNodes(html, { received: true });
  let blocked = false;
  let embeddedImages = 0;
  let remoteImages = 0;
  function append(target: HTMLElement | DocumentFragment, entries: Part[], ground: string | null) {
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
        (element as HTMLAnchorElement).target = '_blank';
        (element as HTMLAnchorElement).rel = 'noopener noreferrer';
        (element as HTMLAnchorElement).referrerPolicy = 'no-referrer';
      }
      if (node.tag === 'img') {
        const source = node.attrs.src!;
        const embedded = source.startsWith('cid:');
        // Embedded images are fetched through the gateway, so their limit stays lower.
        if (embedded ? ++embeddedImages > 16 : ++remoteImages > 64) continue;
        if (!embedded && !external) blocked = true;
        const src = embedded
          ? inline(source.slice(4))
          : external && new URL(source).origin !== location.origin
            ? source
            : null;
        if (!src) {
          if (node.attrs.alt) target.append(document.createTextNode(node.attrs.alt));
          continue;
        }
        const image = element as HTMLImageElement;
        image.referrerPolicy = 'no-referrer';
        image.loading = 'lazy';
        image.decoding = 'async';
        // A dark logo drawn for a white page disappears on the dark theme, so logo-sized
        // images that sit directly on it get a light plate.
        if (!original && !ground) image.addEventListener('load', () => {
          if (image.naturalWidth >= 80 && image.naturalHeight >= 16 && image.height <= 140) image.classList.add('mail-image-plate');
        });
        image.src = src;
      }
      const fitted = original ? { styling: node.styling, ground } : themeColors(node.tag, node.styling, ground);
      for (const [key, value] of Object.entries(fitted.styling)) element.style.setProperty(key, value);
      append(element, node.children, fitted.ground);
      target.append(element);
    }
  }
  const fragment = document.createDocumentFragment();
  append(fragment, nodes, null);
  parent.replaceChildren(fragment);
  return { blocked, rendered: parent.hasChildNodes() };
}
