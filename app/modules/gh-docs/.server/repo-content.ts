import fsp from "fs/promises";
import invariant from "tiny-invariant";
import path from "path";
import {
  assertAllowedRepo,
  isLocalRefAllowed,
  resolveGitRefPath,
  validateRepoFilePath,
} from "./repo-allowlist";

const RAW_GITHUB_ORIGIN = "https://raw.githubusercontent.com";

/**
 * Fetches the contents of a file in a repository or from your local disk.
 *
 * @param ref The GitHub ref, use `"local"` for local docs development
 * @param filepath The filepath inside the repo (including "docs/")
 * @returns The text of the file
 */
export async function getRepoContent(
  repoPair: string,
  ref: string,
  filepath: string,
): Promise<string | null> {
  let [owner, repo] = assertAllowedRepo(repoPair);
  let segments = validateRepoFilePath(filepath);
  if (!segments) return null;

  if (ref === "local") {
    if (!isLocalRefAllowed()) return null;
    return getLocalContent(segments.join("/"));
  }

  let gitRefPath = resolveGitRefPath(ref);
  if (!gitRefPath) return null;

  let encodedPath = segments.map(encodeURIComponent).join("/");
  let expectedPrefix = `/${owner}/${repo}/${gitRefPath}/`;
  let url = new URL(`${expectedPrefix}${encodedPath}`, RAW_GITHUB_ORIGIN);

  if (
    url.origin !== RAW_GITHUB_ORIGIN ||
    !url.pathname.startsWith(expectedPrefix)
  ) {
    return null;
  }

  let response = await fetch(url.href, {
    headers: { "User-Agent": `docs:${owner}/${repo}` },
    // Don't let a slow GitHub hold requests open forever
    signal: AbortSignal.timeout(15_000),
  });
  // only a 404 means the file doesn't exist, other failures shouldn't look it
  if (response.status === 404) return null;
  if (!response.ok) {
    throw new Error(`Could not fetch ${url.pathname}: ${response.status}`);
  }
  return response.text();
}

/**
 * Reads a single file from your local source repository
 */
async function getLocalContent(filepath: string): Promise<string> {
  invariant(
    process.env.LOCAL_REPO_RELATIVE_PATH,
    "Expected LOCAL_REPO_RELATIVE_PATH",
  );
  let baseDir = path.resolve(process.env.LOCAL_REPO_RELATIVE_PATH);
  let localFilePath = path.resolve(baseDir, filepath);
  invariant(
    localFilePath.startsWith(baseDir + path.sep),
    "Resolved local file path escapes LOCAL_REPO_RELATIVE_PATH",
  );
  let content = await fsp.readFile(localFilePath);
  return content.toString();
}
