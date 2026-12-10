import fs from "fs";
import invariant from "tiny-invariant";
import path from "path";
import * as tar from "tar";
import { DocNotFoundError } from "./errors";
import {
  assertAllowedRepo,
  isLocalRefAllowed,
  resolveGitRefPath,
} from "./repo-allowlist";

const GITHUB_ORIGIN = "https://github.com";

/**
 * Fetches a repo tarball from GitHub or your local repo as a tarball in
 * development.
 *
 * @param ref GitHub ref (main, v6.0.0, etc.) use "local" for local repo.
 * @returns The repo tarball
 */
export async function getRepoTarball(
  repo: string,
  ref: string,
): Promise<Uint8Array> {
  let [owner, repoName] = assertAllowedRepo(repo);

  if (ref === "local") {
    if (!isLocalRefAllowed()) {
      throw new DocNotFoundError("Local ref is only available in development");
    }
    return getLocalTarball();
  }

  let gitRefPath = resolveGitRefPath(ref);
  if (!gitRefPath) {
    throw new DocNotFoundError(`Invalid ref: ${ref}`);
  }

  let expectedPrefix = `/${owner}/${repoName}/archive/`;
  let url = new URL(`${expectedPrefix}${gitRefPath}.tar.gz`, GITHUB_ORIGIN);
  if (
    url.origin !== GITHUB_ORIGIN ||
    !url.pathname.startsWith(expectedPrefix)
  ) {
    throw new DocNotFoundError(`Invalid ref: ${ref}`);
  }

  // Don't let a slow GitHub hold requests (and their buffers) open forever
  let res = await fetch(url.href, { signal: AbortSignal.timeout(30_000) });

  if (res.status === 404) {
    throw new DocNotFoundError(`Could not find ${url.href}`);
  }

  if (!res.ok) {
    throw new Error(`Could not fetch ${url.href}: ${res.status}`);
  }

  return new Uint8Array(await res.arrayBuffer());
}

/**
 * Creates a tarball out of your local source repository so that the rest of the
 * code in this app can continue to work the same for local dev as in
 * production.
 */
async function getLocalTarball(): Promise<Uint8Array> {
  invariant(
    process.env.LOCAL_REPO_RELATIVE_PATH,
    "Expected LOCAL_REPO_RELATIVE_PATH",
  );
  let localDocsPath = path.join(
    process.cwd(),
    process.env.LOCAL_REPO_RELATIVE_PATH,
    "docs",
  );
  await tar.c({ gzip: true, file: ".local.tgz" }, [localDocsPath]);
  let buffer = fs.readFileSync(".local.tgz");
  return new Uint8Array(buffer);
}
