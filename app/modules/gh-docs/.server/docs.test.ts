import path from "path";
import fs from "fs";
import os from "os";
import * as tar from "tar";
import { load } from "cheerio";
import { getDoc, getDocMarkdown, getMenu, getMenuFromTarball } from "./docs";
import { getRepoContent } from "./repo-content";
import { getRepoTarball } from "./repo-tarball";

vi.mock("./repo-content", () => ({ getRepoContent: vi.fn() }));
vi.mock("./repo-tarball", () => ({ getRepoTarball: vi.fn() }));

describe("getMenuFromTarball", () => {
  it("sorts the menu with children and stuff", async () => {
    let tarball = await getFixtureTarball();
    let { menu } = await getMenuFromTarball(tarball);

    // removes `index.md` so only 2, not 3
    expect(menu.length).toBe(2);
    expect(menu[0].attrs.title).toBe("Components");
    expect(menu[0].children.length).toBe(2);

    expect(menu[1].attrs.title).toBe("Pages");
    expect(menu[1].children.length).toBe(2);

    expect(menu[1].children.length).toBe(2);
    expect(menu[1].slug).toBe("pages");
    expect(menu[1].children[0].attrs.title).toBe("Quickstart Tutorial");
    expect(menu[1].children[0].slug).toBe("pages/tutorial");
  });

  it("does not evaluate JavaScript frontmatter blocks", async () => {
    let tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "rr-docs-test-"));
    try {
      let docsDir = path.join(tempDir, "repo-main", "docs");
      fs.mkdirSync(docsDir, { recursive: true });
      fs.writeFileSync(
        path.join(docsDir, "guide.md"),
        [
          "---js",
          "(() => { globalThis.__frontmatterExecuted = true; return { title: 'Evaluated' }; })()",
          "---",
          "# Guide",
        ].join("\n"),
      );

      let tarPath = path.join(tempDir, "test.tgz");
      await tar.c({ gzip: true, file: tarPath, cwd: tempDir }, ["repo-main"]);
      let tarball = new Uint8Array(fs.readFileSync(tarPath));

      (globalThis as Record<string, unknown>).__frontmatterExecuted = false;
      let { menu } = await getMenuFromTarball(tarball);

      expect(
        (globalThis as Record<string, unknown>).__frontmatterExecuted,
      ).toBe(false);
      expect(menu).toHaveLength(1);
      expect(menu[0].attrs.title).toBe("docs/guide.md");
    } finally {
      delete (globalThis as Record<string, unknown>).__frontmatterExecuted;
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});

describe("mode pills", () => {
  const REPO = "remix-run/react-router";
  const PAGE = "[MODES: framework, data]";

  beforeEach(() => {
    menuCache.clear();
    docCache.clear();
    markdownCache.clear();
    vi.mocked(getRepoContent).mockReset().mockResolvedValue(PAGE);
    vi.mocked(getRepoTarball).mockReset();
  });

  async function getPills(ref: string) {
    let doc = await getDoc(REPO, ref, "docs/page");
    let $ = load(doc!.html);
    return $("ul.availability-main a")
      .toArray()
      .map((el) => $(el).text().trim());
  }

  it("shows the modes used by each version's docs", async () => {
    let withRsc = await createTarball({
      "page.md": PAGE,
      "other.md": "# Other\n\n[modes: declarative, rsc]\n\nText",
    });
    let withoutRsc = await createTarball({
      "page.md": PAGE,
      "other.md": "[MODES: declarative]\n\nInline [MODES: rsc] is ignored",
    });
    vi.mocked(getRepoTarball).mockImplementation(async (_, ref) =>
      ref === "main" ? withRsc : withoutRsc,
    );

    // concurrent, since every version shares one markdown processor
    let [main, release] = await Promise.all([
      getPills("main"),
      getPills("react-router@8.5.5"),
    ]);
    expect(main).toEqual(["Framework", "Data", "Declarative", "RSC"]);
    expect(release).toEqual(["Framework", "Data", "Declarative"]);

    // shares the menu's cache entry
    let menu = await getMenu(REPO, "main");
    expect(menu?.map((doc) => doc.slug)).toEqual(["other", "page"]);
    expect(getRepoTarball).toHaveBeenCalledTimes(2);
  });

  it("shows the original modes when the lookup fails", async () => {
    let consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(getRepoTarball).mockRejectedValue(new Error("GitHub is down"));

    expect(await getPills("main")).toEqual([
      "Framework",
      "Data",
      "Declarative",
    ]);
    consoleError.mockRestore();
  });

  it("does not download the tarball for raw markdown", async () => {
    expect(await getDocMarkdown(REPO, "main", "docs/page")).toBe(PAGE);
    expect(getRepoTarball).not.toHaveBeenCalled();
  });

  it("does not download the tarball for docs without pills", async () => {
    vi.mocked(getRepoContent).mockResolvedValue("# Changelog");

    await getDoc(REPO, "main", "CHANGELOG");
    expect(getRepoTarball).not.toHaveBeenCalled();
  });
});

async function createTarball(
  docs: Record<string, string>,
): Promise<Uint8Array> {
  let tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "rr-docs-test-"));
  try {
    let docsDir = path.join(tempDir, "repo-main", "docs");
    fs.mkdirSync(docsDir, { recursive: true });
    for (let [name, content] of Object.entries(docs)) {
      fs.writeFileSync(path.join(docsDir, name), content);
    }
    let tarPath = path.join(tempDir, "test.tgz");
    await tar.c({ gzip: true, file: tarPath, cwd: tempDir }, ["repo-main"]);
    return new Uint8Array(fs.readFileSync(tarPath));
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

async function getFixtureTarball(): Promise<Uint8Array> {
  let fixturePath = path.join(__dirname, "__fixture__");
  let writePath = path.join(fixturePath, "tar.tgz");
  await tar.c({ gzip: true, file: writePath }, [fixturePath]);
  return new Uint8Array(fs.readFileSync(writePath));
}
