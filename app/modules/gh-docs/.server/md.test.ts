import { load } from "cheerio";
import { describe, expect, it } from "vitest";

import { RSC_MODE_MIN_VERSION } from "./compat-tokens";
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

  it("renders the RSC mode pill with yes/no state on eligible refs", async () => {
    for (let ref of [
      "main",
      "local",
      `react-router@${RSC_MODE_MIN_VERSION}`,
      RSC_MODE_MIN_VERSION,
    ]) {
      let withRsc = await processMarkdown(
        `
[MODES: framework, data, rsc]

[modes: framework, rsc]
`,
        { ref },
      );
      let $withRsc = load(withRsc.html);

      let mainLinks = $withRsc("ul.availability-main li a");
      expect(mainLinks).toHaveLength(4);
      let mainRsc = mainLinks.eq(3);
      expect(mainRsc.attr("href")).toBe(
        "../../start/modes#rsc-framework-unstable",
      );
      expect(mainRsc.attr("class")).toBe("yes");
      expect(mainRsc.attr("title")).toBe("Available with RSC");
      expect(mainRsc.text().trim()).toBe("RSC");
      expect(mainRsc.find("use").attr("href")).toBe(
        "/_docs/mode-icons.svg#rsc",
      );

      let smallLinks = $withRsc("ul.availability-small li a");
      expect(smallLinks).toHaveLength(4);
      let smallRsc = smallLinks.eq(3);
      expect(smallRsc.attr("href")).toBe(
        "../../start/modes#rsc-framework-unstable",
      );
      expect(smallRsc.attr("class")).toBe("yes");
      expect(smallRsc.attr("title")).toBe("Available with RSC");
      expect(smallRsc.text().trim()).toBe("");
      expect(smallRsc.find("use").attr("href")).toBe(
        "/_docs/mode-icons.svg#rsc",
      );

      let withoutRsc = await processMarkdown(
        `
[MODES: declarative]

[modes: data]
`,
        { ref },
      );
      let $withoutRsc = load(withoutRsc.html);

      let mainNoRsc = $withoutRsc("ul.availability-main li a").eq(3);
      expect(mainNoRsc.attr("class")).toBe("no");
      expect(mainNoRsc.attr("title")).toBe("Not available with RSC");

      let smallNoRsc = $withoutRsc("ul.availability-small li a").eq(3);
      expect(smallNoRsc.attr("class")).toBe("no");
      expect(smallNoRsc.attr("title")).toBe("Not available with RSC");
    }
  });

  it("omits the RSC mode pill on older refs without leaking across cached processor calls", async () => {
    // Prime the cached processor with an RSC-enabled ref first
    let newer = await processMarkdown("[MODES: framework, data, rsc]", {
      ref: "main",
    });
    expect(load(newer.html)("ul.availability-main li a")).toHaveLength(4);

    for (let ref of ["react-router@8.5.5", "8.5.5", "v6.2.0", undefined]) {
      let older = await processMarkdown(
        `
[MODES: framework, data, rsc]

[modes: framework, rsc]
`,
        ref ? { ref } : undefined,
      );
      let $older = load(older.html);

      expect($older("ul.availability-main li a")).toHaveLength(3);
      expect($older("ul.availability-small li a")).toHaveLength(3);
      expect($older('use[href="/_docs/mode-icons.svg#rsc"]')).toHaveLength(0);
    }
  });
});
