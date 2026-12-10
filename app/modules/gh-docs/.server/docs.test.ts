import path from "path";
import fs from "fs";
import os from "os";
import * as tar from "tar";
import { getMenuFromTarball } from "./docs";

describe("getMenuFromTarball", () => {
  it("sorts the menu with children and stuff", async () => {
    let tarball = await getFixtureTarball();
    let menu = await getMenuFromTarball(tarball);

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
      let menu = await getMenuFromTarball(tarball);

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

async function getFixtureTarball(): Promise<Uint8Array> {
  let fixturePath = path.join(__dirname, "__fixture__");
  let writePath = path.join(fixturePath, "tar.tgz");
  await tar.c({ gzip: true, file: writePath }, [fixturePath]);
  return new Uint8Array(fs.readFileSync(writePath));
}
