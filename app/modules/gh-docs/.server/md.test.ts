import { load } from "cheerio";
import { describe, expect, it } from "vitest";

import { processMarkdown } from "./md";

describe("processMarkdown", () => {
  it("supports diff markers on syntax-highlighted code blocks", async () => {
    let { html } = await processMarkdown(`
\`\`\`tsx diff
-import { OldLink } from "react-router";
+import { NewLink } from "react-router";

export default function App() {
- let oldPath = "/old";
+ let newPath = "/new";

  return (
    <div>
-     <OldLink to={oldPath} />
+     <NewLink to={newPath} />
    </div>
    );
}
\`\`\`
`);
    let $ = load(html);
    let lines = $(".codeblock-line").toArray();

    expect($("pre").attr("data-lang")).toBe("tsx");
    expect($("pre").attr("data-diff")).toBe("");
    expect(lines).toHaveLength(14);
    expect($(lines[0]).attr("data-remove")).toBe("");
    expect($(lines[0]).text()).toMatch(/^import .*OldLink/);
    expect($(lines[1]).attr("data-add")).toBe("");
    expect($(lines[1]).text()).toMatch(/^import .*NewLink/);
    expect($(lines[3]).attr("data-add")).toBeUndefined();
    expect($(lines[3]).text()).toMatch(/^export default/);
    expect($(lines[4]).attr("data-remove")).toBe("");
    expect($(lines[4]).text()).toMatch(/^  let oldPath/);
    expect($(lines[5]).attr("data-add")).toBe("");
    expect($(lines[5]).text()).toMatch(/^  let newPath/);
    expect($(lines[9]).attr("data-remove")).toBe("");
    expect($(lines[9]).text()).toMatch(/^      <OldLink/);
    expect($(lines[10]).attr("data-add")).toBe("");
    expect($(lines[10]).text()).toMatch(/^      <NewLink/);
  });

  it("strips unsafe HTML elements, event handlers, and script URLs", async () => {
    let { html } = await processMarkdown(`
# Heading

<script>window.__ran = true;</script>
<iframe src="https://example.com"></iframe>
<img src="https://example.com/a.png" onerror="alert(1)" alt="safe" />
<a href="javascript:alert(1)">bad link</a>
<a href="https://reactrouter.com" onclick="alert(1)">good link</a>
<svg onload="alert(1)"><use href="https://example.com/evil.svg#x"></use></svg>
<style>body { display: none; }</style>
<div style="background:url(javascript:alert(1))">text</div>
`);
    let $ = load(html);

    expect($("script")).toHaveLength(0);
    expect($("iframe")).toHaveLength(0);
    expect($("style")).toHaveLength(0);
    expect($("img").attr("src")).toBe("https://example.com/a.png");
    expect($("img").attr("onerror")).toBeUndefined();
    let links = $("a").toArray();
    let badLink = links.find((el) => $(el).text() === "bad link");
    let goodLink = links.find((el) => $(el).text() === "good link");
    expect(badLink).toBeDefined();
    expect($(badLink!).attr("href")).toBeUndefined();
    expect(goodLink).toBeDefined();
    expect($(goodLink!).attr("href")).toBe("https://reactrouter.com");
    expect($(goodLink!).attr("onclick")).toBeUndefined();
    expect($("svg").attr("onload")).toBeUndefined();
    expect($("use").attr("href")).toBeUndefined();
    expect($("div").attr("style")).toBeUndefined();
  });

  it("preserves custom docs callout blocks and mode compatibility icons", async () => {
    let { html } = await processMarkdown(`
[MODES: framework, data]

<docs-info>

This is **important** info.

</docs-info>
`);
    let $ = load(html);

    expect($("ul.availability-main")).toHaveLength(1);
    expect($("ul.availability-main use").first().attr("href")).toBe(
      "/_docs/mode-icons.svg#framework",
    );
    expect($("docs-info")).toHaveLength(1);
    expect($("docs-info strong").text()).toBe("important");
  });

  it("renders a pill for each mode the docs use", async () => {
    let docsModes = ["rsc", "declarative", "data", "framework"];
    let { html } = await processMarkdown(
      "[MODES: framework, rsc]\n\n[modes: data]",
      { docsModes },
    );
    let $ = load(html);

    let main = $("ul.availability-main a");
    expect(main.toArray().map((el) => $(el).text().trim())).toEqual([
      "Framework",
      "Data",
      "Declarative",
      "RSC",
    ]);
    expect(main.eq(3).attr()).toEqual({
      href: "../../start/modes#rsc-framework-unstable",
      class: "yes",
      title: "Available with RSC",
    });
    expect(main.eq(3).find("use").attr("href")).toBe(
      "/_docs/mode-icons.svg#rsc",
    );

    let small = $("ul.availability-small a");
    expect(small).toHaveLength(4);
    expect(small.eq(3).attr("class")).toBe("no");
    expect(small.eq(3).attr("title")).toBe("Not available with RSC");
  });

  it("falls back to the three original pills when the docs' modes are unknown", async () => {
    for (let docsModes of [undefined, []]) {
      let { html } = await processMarkdown("[MODES: framework, rsc]", {
        docsModes,
      });
      let $ = load(html);
      let labels = $("ul.availability-main a")
        .toArray()
        .map((el) => $(el).text().trim());
      expect(labels).toEqual(["Framework", "Data", "Declarative"]);
    }
  });
});
