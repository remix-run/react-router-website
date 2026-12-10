import type * as Hast from "hast";
import { fromHtml } from "hast-util-from-html";
import { toHtml } from "hast-util-to-html";

const ALLOWED_TAGS = new Set([
  "a",
  "abbr",
  "b",
  "blockquote",
  "br",
  "code",
  "dd",
  "del",
  "details",
  "div",
  "dl",
  "dt",
  "em",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "i",
  "img",
  "input",
  "ins",
  "kbd",
  "li",
  "mark",
  "ol",
  "p",
  "picture",
  "pre",
  "q",
  "s",
  "samp",
  "section",
  "small",
  "source",
  "span",
  "strong",
  "sub",
  "summary",
  "sup",
  "svg",
  "table",
  "tbody",
  "td",
  "tfoot",
  "th",
  "thead",
  "tr",
  "u",
  "ul",
  "use",
  "var",
  "wbr",
  // Custom React Router docs elements styled in app/styles/docs.css
  "docs-info",
  "docs-success",
  "docs-warning",
  "docs-error",
  "docs-cards",
  "docs-card",
]);

const DROP_SUBTREE_TAGS = new Set([
  "animate",
  "applet",
  "base",
  "button",
  "embed",
  "foreignobject",
  "form",
  "frame",
  "frameset",
  "iframe",
  "link",
  "math",
  "meta",
  "noscript",
  "object",
  "option",
  "script",
  "select",
  "set",
  "style",
  "template",
  "textarea",
  "title",
]);

const GLOBAL_ALLOWED_PROPS = new Set([
  "id",
  "className",
  "title",
  "dir",
  "lang",
  "role",
  "tabIndex",
]);

const TAG_ALLOWED_PROPS: Record<string, Set<string>> = {
  a: new Set(["href", "target", "rel"]),
  details: new Set(["open"]),
  img: new Set(["src", "alt", "width", "height", "loading", "decoding"]),
  input: new Set(["type", "checked", "disabled"]),
  ol: new Set(["start", "type", "reversed"]),
  source: new Set(["src", "srcSet", "media", "type"]),
  svg: new Set(["viewBox", "width", "height", "fill", "xmlns", "ariaHidden"]),
  td: new Set(["colSpan", "rowSpan", "align", "scope"]),
  th: new Set(["colSpan", "rowSpan", "align", "scope"]),
  use: new Set(["href"]),
};

const SAFE_SHIKI_STYLE_RE = /^color:\s*var\(--base[0-9a-fA-F]{2}\)\s*;?$/;
const SAFE_MODE_ICON_HREF_RE = /^\/_docs\/mode-icons\.svg#[a-z0-9-]+$/i;
const SAFE_URL_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);

function stripControlAndWhitespace(value: string): string {
  let out = "";
  for (let i = 0; i < value.length; i++) {
    let code = value.charCodeAt(i);
    if (code <= 0x20 || code === 0x7f) continue;
    out += value[i];
  }
  return out;
}

function isSafeUrl(value: string): boolean {
  let normalized = stripControlAndWhitespace(value);
  if (!normalized) return false;

  // Block protocol-relative URLs
  if (normalized.startsWith("//")) return false;

  // Allow relative paths and fragment identifiers
  if (
    normalized.startsWith("/") ||
    normalized.startsWith("./") ||
    normalized.startsWith("../") ||
    normalized.startsWith("#")
  ) {
    return true;
  }

  // If there is no scheme before the first path/query/hash delimiter, it's relative
  let schemeMatch = normalized.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/);
  if (!schemeMatch) {
    return true;
  }

  return SAFE_URL_PROTOCOLS.has(`${schemeMatch[1].toLowerCase()}:`);
}

function sanitizeProperties(
  tagName: string,
  properties: Hast.Properties | undefined,
): Hast.Properties {
  if (!properties) return {};

  let allowedForTag = TAG_ALLOWED_PROPS[tagName];
  let clean: Hast.Properties = {};

  for (let [key, value] of Object.entries(properties)) {
    if (value == null) continue;

    // Never allow inline event handlers
    if (/^on/i.test(key)) continue;

    // Preserve `className` when parsed from raw HTML containing `classname`
    let normalizedKey = key === "classname" ? "className" : key;

    // Allow Shiki inline color variables on <pre> and <span>
    if (normalizedKey === "style") {
      if (
        (tagName === "pre" || tagName === "span") &&
        typeof value === "string" &&
        SAFE_SHIKI_STYLE_RE.test(value.trim())
      ) {
        clean.style = value.trim();
      }
      continue;
    }

    let isDataProp =
      /^data[A-Z]/.test(normalizedKey) || normalizedKey.startsWith("data-");
    let isAriaProp =
      /^aria[A-Z]/.test(normalizedKey) || normalizedKey.startsWith("aria-");

    if (
      !GLOBAL_ALLOWED_PROPS.has(normalizedKey) &&
      !allowedForTag?.has(normalizedKey) &&
      !isDataProp &&
      !isAriaProp
    ) {
      continue;
    }

    if (normalizedKey === "href" || normalizedKey === "src") {
      if (typeof value !== "string") continue;
      if (tagName === "use") {
        if (!SAFE_MODE_ICON_HREF_RE.test(value)) continue;
      } else if (!isSafeUrl(value)) {
        continue;
      }
    }

    if (tagName === "input") {
      if (normalizedKey === "type" && value !== "checkbox") {
        return {};
      }
    }

    clean[normalizedKey] = value;
  }

  if (tagName === "a" && clean.target === "_blank") {
    let relValues = new Set(
      String(clean.rel ?? "")
        .split(/\s+/)
        .filter(Boolean),
    );
    relValues.add("noopener");
    relValues.add("noreferrer");
    clean.rel = [...relValues].join(" ");
  }

  return clean;
}

function sanitizeNode(node: Hast.RootContent): Hast.RootContent[] {
  if (node.type === "text") {
    return [node];
  }

  if (node.type === "comment" || node.type === "doctype") {
    return [];
  }

  if ((node as { type: string }).type === "raw") {
    let rawValue = (node as unknown as { value?: string }).value;
    if (!rawValue) return [];
    let fragment = fromHtml(rawValue, { fragment: true });
    return fragment.children.flatMap(sanitizeNode);
  }

  if (node.type !== "element") {
    return [];
  }

  let tagName = node.tagName.toLowerCase();

  if (DROP_SUBTREE_TAGS.has(tagName)) {
    return [];
  }

  if (!ALLOWED_TAGS.has(tagName)) {
    return node.children.flatMap(sanitizeNode);
  }

  let cleanProps = sanitizeProperties(tagName, node.properties);

  // Only permit disabled checkboxes for GFM task lists
  if (tagName === "input" && cleanProps.type !== "checkbox") {
    return [];
  }

  return [
    {
      ...node,
      tagName,
      properties: cleanProps,
      children: node.children.flatMap(sanitizeNode) as Hast.ElementContent[],
    },
  ];
}

export function sanitizeDocHtml(html: string): string {
  let tree = fromHtml(html, { fragment: true });
  let sanitizedTree: Hast.Root = {
    type: "root",
    children: tree.children.flatMap(sanitizeNode),
  };
  return toHtml(sanitizedTree, { allowDangerousHtml: false });
}
