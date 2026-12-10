import { afterEach, describe, expect, it, vi } from "vitest";
import { DocNotFoundError } from "./errors";
import { getRepoContent } from "./repo-content";
import { getRepoTarball } from "./repo-tarball";

describe("repo content and tarball allowlists", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("rejects non-allowlisted repositories before making network requests", async () => {
    let fetchSpy = vi.spyOn(globalThis, "fetch");

    await expect(
      getRepoContent("other-org/react-router", "main", "docs/index.md"),
    ).rejects.toThrow("Disallowed repository");
    await expect(
      getRepoTarball("other-org/react-router", "main"),
    ).rejects.toThrow("Disallowed repository");

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("rejects path traversal and non-doc paths in getRepoContent", async () => {
    let fetchSpy = vi.spyOn(globalThis, "fetch");

    expect(
      await getRepoContent(
        "remix-run/react-router",
        "main",
        "docs/../../../../other-org/fork/main/doc.md",
      ),
    ).toBeNull();
    expect(
      await getRepoContent(
        "remix-run/react-router",
        "main",
        "docs/start/..%2f..%2fother.md",
      ),
    ).toBeNull();
    expect(
      await getRepoContent("remix-run/react-router", "main", "package.json"),
    ).toBeNull();

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("rejects arbitrary refs and commit SHAs in getRepoContent and getRepoTarball", async () => {
    let fetchSpy = vi.spyOn(globalThis, "fetch");

    expect(
      await getRepoContent(
        "remix-run/react-router",
        "deadbeef1234567890deadbeef1234567890abcd",
        "docs/index.md",
      ),
    ).toBeNull();
    expect(
      await getRepoContent("remix-run/react-router", "local", "docs/index.md"),
    ).toBeNull();

    await expect(
      getRepoTarball(
        "remix-run/react-router",
        "deadbeef1234567890deadbeef1234567890abcd",
      ),
    ).rejects.toThrow(DocNotFoundError);
    await expect(
      getRepoTarball("remix-run/react-router", "local"),
    ).rejects.toThrow(DocNotFoundError);

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("fetches pinned refs/heads and refs/tags URLs for allowed refs", async () => {
    let fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("# Home", { status: 200 }))
      .mockResolvedValueOnce(
        new Response(new Uint8Array([1, 2, 3]), { status: 200 }),
      );

    let md = await getRepoContent(
      "remix-run/react-router",
      "react-router@7.15.1",
      "docs/index.md",
    );
    expect(md).toBe("# Home");
    expect(fetchSpy).toHaveBeenNthCalledWith(
      1,
      "https://raw.githubusercontent.com/remix-run/react-router/refs/tags/react-router@7.15.1/docs/index.md",
      expect.any(Object),
    );

    let tarball = await getRepoTarball("remix-run/react-router", "main");
    expect(tarball).toEqual(new Uint8Array([1, 2, 3]));
    expect(fetchSpy).toHaveBeenNthCalledWith(
      2,
      "https://github.com/remix-run/react-router/archive/refs/heads/main.tar.gz",
      expect.any(Object),
    );
  });
});
