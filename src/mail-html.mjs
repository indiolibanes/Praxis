// Generated from src/domain/mail-html.ts by scripts/domain-runtime.mjs.
import { parseFragment } from "parse5";
import { validMailHostname } from "./mail-providers.mjs";
export const maxMailHtml = 64 * 1024;
const tags = new Set("a b blockquote br code div em h1 h2 h3 h4 hr i img li ol p pre s small span strong sub sup table tbody td th thead tr u ul".split(" "));
const discard = /* @__PURE__ */ new Set(["applet", "audio", "button", "embed", "form", "iframe", "input", "math", "object", "script", "select", "style", "svg", "template", "textarea", "video"]);
const voidTags = /* @__PURE__ */ new Set(["br", "hr", "img"]);
const styles = {
  color: /^(?:#[\da-f]{3}(?:[\da-f]{3})?|rgb\(\d{1,3}, ?\d{1,3}, ?\d{1,3}\)|black|white|gray|red|blue|green|purple|navy|teal|maroon|orange)$/i,
  "background-color": /^(?:#[\da-f]{3}(?:[\da-f]{3})?|rgb\(\d{1,3}, ?\d{1,3}, ?\d{1,3}\)|black|white|gray|red|blue|green|purple|navy|teal|maroon|orange|transparent)$/i,
  "font-size": /^(?:1[2-9]|[23]\d)px$/,
  "font-weight": /^(?:normal|bold|[1-9]00)$/,
  "font-style": /^(?:normal|italic)$/,
  "text-align": /^(?:left|right|center|justify)$/,
  "text-decoration": /^(?:none|underline|line-through)$/
};
export const escapeMailHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
export const contentId = (value) => {
  if (typeof value !== "string") return null;
  const id = value.trim().replace(/^<|>$/g, "").toLowerCase();
  return /^[a-z0-9_.+@-]{1,200}$/.test(id) ? id : null;
};
function url(value, image) {
  if (typeof value !== "string" || value.length > 2048 || /[\u0000-\u0020\u007f]/.test(value)) return null;
  try {
    if (image && /^cid:/i.test(value)) {
      const id = contentId(decodeURIComponent(value.slice(4)));
      return id ? "cid:" + id : null;
    }
    const parsed = new URL(value);
    if (parsed.username || parsed.password) return null;
    if (image) return parsed.protocol === "https:" && validMailHostname(parsed.hostname) && !parsed.port ? parsed.href : null;
    return ["https:", "http:"].includes(parsed.protocol) ? parsed.href : null;
  } catch {
    return null;
  }
}
function safeStyles(value = "") {
  const result = {};
  for (const declaration of value.split(";").slice(0, 32)) {
    const [key, val, extra] = declaration.split(":").map((part) => part.trim().toLowerCase());
    if (extra === void 0 && Object.hasOwn(styles, key) && styles[key].test(val)) result[key] = val;
  }
  return result;
}
export function mailNodes(html, { outgoingCids } = {}) {
  if (typeof html !== "string" || html.length > maxMailHtml) return [];
  let remaining = 4e3;
  function visit(nodes, depth) {
    const result = [];
    for (const node of nodes) {
      if (--remaining < 0) break;
      if (node.nodeName === "#text") {
        result.push({ text: node.value });
        continue;
      }
      const tag = node.tagName;
      if (!tag || depth >= 32 || discard.has(tag) || node.namespaceURI !== "http://www.w3.org/1999/xhtml") continue;
      if (!tags.has(tag)) {
        result.push(...visit(node.childNodes ?? [], depth + 1));
        continue;
      }
      const attrs = Object.fromEntries(node.attrs.filter((attr) => !attr.namespace).map((attr) => [attr.name, attr.value]));
      const clean = {};
      if (tag === "img") {
        const src = url(attrs.src, true);
        if (!src || outgoingCids && (!src.startsWith("cid:") || !outgoingCids.has(src.slice(4)))) continue;
        clean.src = src;
        clean.alt = attrs.alt?.slice(0, 300) ?? "";
        if (/^(?:[1-9]\d{0,2}|1[01]\d\d|1200)$/.test(attrs.width ?? "")) clean.width = attrs.width;
      } else if (tag === "a") {
        const href = url(attrs.href, false);
        if (href) clean.href = href;
      }
      if (tag === "td" || tag === "th") {
        for (const key of ["colspan", "rowspan"]) {
          if (/^[1-9]$/.test(attrs[key] ?? "")) clean[key] = attrs[key];
        }
      }
      if (["ltr", "rtl", "auto"].includes(attrs.dir)) clean.dir = attrs.dir;
      const styling = safeStyles(attrs.style);
      if (!styling["background-color"] && styles["background-color"].test(attrs.bgcolor ?? "")) styling["background-color"] = attrs.bgcolor.toLowerCase();
      if (!styling["text-align"] && /^(?:left|right|center|justify)$/.test(attrs.align ?? "")) styling["text-align"] = attrs.align;
      result.push({ tag, attrs: clean, styling, children: visit(node.childNodes ?? [], depth + 1) });
    }
    return result;
  }
  return visit(parseFragment(html).childNodes, 0);
}
export function serializeMail(nodes) {
  return nodes.map((node) => {
    if ("text" in node) return escapeMailHtml(node.text);
    const attrs = Object.entries(node.attrs).map(([key, value]) => ` ${key}="${escapeMailHtml(value)}"`);
    const styling = Object.entries(node.styling).map(([key, value]) => `${key}:${value}`).join(";");
    if (styling) attrs.push(` style="${styling}"`);
    const open = `<${node.tag}${attrs.join("")}>`;
    return voidTags.has(node.tag) ? open : open + serializeMail(node.children) + `</${node.tag}>`;
  }).join("");
}
export function mailPlainText(nodes) {
  const block = /* @__PURE__ */ new Set(["blockquote", "br", "div", "h1", "h2", "h3", "h4", "hr", "li", "p", "pre", "tr", "ul", "ol", "table"]);
  function text(entries) {
    return entries.map((node) => "text" in node ? node.text : node.tag === "img" ? node.attrs.alt : text(node.children) + (block.has(node.tag) ? "\n" : ["td", "th"].includes(node.tag) ? " " : "")).join("");
  }
  return text(nodes).replace(/\n{3,}/g, "\n\n").trim();
}
