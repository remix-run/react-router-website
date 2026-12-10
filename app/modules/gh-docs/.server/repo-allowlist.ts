import { DocNotFoundError } from "./errors";

export const ALLOWED_REPOS = new Set(["remix-run/react-router"]);

const ALLOWED_TAG_REF_RE =
  /^(?:v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?|react-router@\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/;

const UNSAFE_SEGMENT_CHARS_RE = /[\\?#%:]/;

export function assertAllowedRepo(repo: string): [string, string] {
  if (!ALLOWED_REPOS.has(repo)) {
    throw new Error(`Disallowed repository: ${repo}`);
  }
  let parts = repo.split("/");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new Error(`Invalid repository format: ${repo}`);
  }
  return [parts[0], parts[1]];
}

export function isLocalRefAllowed(): boolean {
  return process.env.NODE_ENV === "development";
}

export function resolveGitRefPath(ref: string): string | null {
  if (ref === "main") {
    return "refs/heads/main";
  }
  if (ALLOWED_TAG_REF_RE.test(ref)) {
    return `refs/tags/${ref}`;
  }
  return null;
}

export function assertSafeDocSlug(slug: string): string {
  if (slug === "CHANGELOG") {
    return slug;
  }

  if (!slug.startsWith("docs/")) {
    throw new DocNotFoundError(`Invalid doc slug: ${slug}`);
  }

  let segments = slug.split("/");
  for (let segment of segments) {
    if (!isSafePathSegment(segment)) {
      throw new DocNotFoundError(`Invalid doc slug: ${slug}`);
    }
  }

  return slug;
}

export function validateRepoFilePath(filepath: string): string[] | null {
  if (filepath === "CHANGELOG.md") {
    return ["CHANGELOG.md"];
  }

  if (!filepath.startsWith("docs/") || !filepath.endsWith(".md")) {
    return null;
  }

  let segments = filepath.split("/");
  for (let segment of segments) {
    if (!isSafePathSegment(segment)) {
      return null;
    }
  }

  return segments;
}

function isSafePathSegment(segment: string): boolean {
  if (!segment || segment === "." || segment === "..") {
    return false;
  }
  if (segment.includes("\0") || UNSAFE_SEGMENT_CHARS_RE.test(segment)) {
    return false;
  }
  return true;
}
