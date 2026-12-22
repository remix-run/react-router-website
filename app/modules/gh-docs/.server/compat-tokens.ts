import type { Plugin } from "unified";
import type { Root } from "mdast";
import type { Element } from "hast";
import semver from "semver";
import { visit } from "unist-util-visit";
import { fromHtml } from "hast-util-from-html";
import { toHtml } from "hast-util-to-html";

// Placeholder until the RSC docs release version is finalized
export const RSC_MODE_MIN_VERSION = "8.6.0";

export function shouldShowRscMode(ref: string | undefined): boolean {
  if (!ref) return false;
  if (ref === "main" || ref === "local") return true;
  let version = semver.parse(ref.replace(/^react-router@/, ""));
  return version !== null && semver.gte(version, RSC_MODE_MIN_VERSION);
}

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

function renderModeItems(
  availableItems: string[],
  baseUrl: string,
  showRscMode: boolean,
  showLabel: boolean,
): string {
  const visibleModes = showRscMode
    ? MODES
    : MODES.filter((mode) => mode.id !== "rsc");

  return visibleModes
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
  baseUrl: string = "../../start/modes",
  showRscMode: boolean = false,
): Element {
  const html = `<ul class="availability-main">${renderModeItems(availableItems, baseUrl, showRscMode, true)}</ul>`;
  return fromHtml(html, { fragment: true }).children[0] as Element;
}

function createSmallCompatList(
  availableItems: string[],
  baseUrl: string = "../../start/modes",
  showRscMode: boolean = false,
): Element {
  const html = `<ul class="availability-small">${renderModeItems(availableItems, baseUrl, showRscMode, false)}</ul>`;
  return fromHtml(html, { fragment: true }).children[0] as Element;
}

const MODES_REGEX = /^\[MODES:\s*([^\]]+)\]$/;
const MODES_SMALL_REGEX = /^\[modes:\s*([^\]]+)\]$/;

const remarkCompatLists: Plugin<[CompatOptions?], Root> = () => {
  const baseUrl = "../../start/modes";

  return (tree, file) => {
    const showRscMode = Boolean(file.data.showRscMode);

    visit(tree, "paragraph", (node, index, parent) => {
      if (!parent || typeof index === "undefined" || node.children.length !== 1)
        return;

      const child = node.children[0];
      if (child.type !== "text") return;

      const text = child.value.trim();
      const matchBig = text.match(MODES_REGEX);
      const matchSmall = text.match(MODES_SMALL_REGEX);

      if (matchBig || matchSmall) {
        const modes = (matchBig || matchSmall)![1]
          .split(",")
          .map((mode) => mode.trim())
          .filter(Boolean);

        const compatList = matchBig
          ? createCompatList(modes, baseUrl, showRscMode)
          : createSmallCompatList(modes, baseUrl, showRscMode);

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
