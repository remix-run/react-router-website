import type { Plugin } from "unified";
import type { Root } from "mdast";
import type { Element } from "hast";
import { visit } from "unist-util-visit";
import { fromHtml } from "hast-util-from-html";
import { toHtml } from "hast-util-to-html";

interface CompatOptions {
  baseUrl?: string;
}

interface ModeDefinition {
  id: string;
  label: string;
  hash: string;
  icon: string;
}

const MODES: readonly ModeDefinition[] = [
  { id: "framework", label: "Framework", hash: "framework", icon: "framework" },
  { id: "data", label: "Data", hash: "data", icon: "data" },
  {
    id: "declarative",
    label: "Declarative",
    hash: "declarative",
    icon: "declarative",
  },
  { id: "rsc", label: "RSC", hash: "rsc-framework-unstable", icon: "rsc" },
];

// Used when we don't know which modes a version's docs use
const DEFAULT_MODES = ["framework", "data", "declarative"];

const MODES_REGEX = /^\[MODES:\s*([^\]]+)\]$/;
const MODES_SMALL_REGEX = /^\[modes:\s*([^\]]+)\]$/;

function parseModes(list: string): string[] {
  return list
    .split(",")
    .map((mode) => mode.trim())
    .filter(Boolean);
}

/**
 * Finds every mode used in the `[MODES: ...]` and `[modes: ...]` lines of a
 * markdown file.
 */
export function extractModes(md: string): string[] {
  let modes = [MODES_REGEX, MODES_SMALL_REGEX].flatMap((regex) =>
    [...md.matchAll(new RegExp(regex, "gm"))].flatMap((match) =>
      parseModes(match[1]),
    ),
  );
  return [...new Set(modes)];
}

function renderModeItems(
  availableItems: string[],
  baseUrl: string,
  docsModes: string[],
  showLabel: boolean,
): string {
  return MODES.filter((mode) => docsModes.includes(mode.id))
    .map((mode) => {
      const available = availableItems.includes(mode.id);
      const className = available ? "yes" : "no";
      const title = available
        ? `Available with ${mode.label}`
        : `Not available with ${mode.label}`;
      const label = showLabel ? ` ${mode.label}` : "";
      return `<li><a href="${baseUrl}#${mode.hash}" class="${className}" title="${title}"><svg><use href="/_docs/mode-icons.svg#${mode.icon}"/></svg>${label}</a></li>`;
    })
    .join("");
}

function createCompatList(
  availableItems: string[],
  baseUrl: string,
  docsModes: string[],
): Element {
  const html = `<ul class="availability-main">${renderModeItems(availableItems, baseUrl, docsModes, true)}</ul>`;
  return fromHtml(html, { fragment: true }).children[0] as Element;
}

function createSmallCompatList(
  availableItems: string[],
  baseUrl: string,
  docsModes: string[],
): Element {
  const html = `<ul class="availability-small">${renderModeItems(availableItems, baseUrl, docsModes, false)}</ul>`;
  return fromHtml(html, { fragment: true }).children[0] as Element;
}

const remarkCompatLists: Plugin<[CompatOptions?], Root> = () => {
  const baseUrl = "../../start/modes";

  return (tree, file) => {
    const fileModes = file.data.docsModes as string[] | undefined;
    const docsModes = fileModes?.length ? fileModes : DEFAULT_MODES;

    visit(tree, "paragraph", (node, index, parent) => {
      if (!parent || typeof index === "undefined" || node.children.length !== 1)
        return;

      const child = node.children[0];
      if (child.type !== "text") return;

      const text = child.value.trim();
      const matchBig = text.match(MODES_REGEX);
      const matchSmall = text.match(MODES_SMALL_REGEX);

      if (matchBig || matchSmall) {
        const modes = parseModes((matchBig || matchSmall)![1]);

        const compatList = matchBig
          ? createCompatList(modes, baseUrl, docsModes)
          : createSmallCompatList(modes, baseUrl, docsModes);

        // Replace the paragraph node with our HTML node
        parent.children.splice(index, 1, {
          type: "html",
          value: toHtml(compatList),
        });
        return index + 1;
      }
    });
  };
};

export default remarkCompatLists;
