import { getDoc, getDocMarkdown, getMenu } from "./docs";
import { getTags } from "./tags";
import { fixupRefName } from "./doc-url-parser";
import { assertAllowedRepo } from "./repo-allowlist";

export type { Doc } from "./docs";

const REPO = process.env.SOURCE_REPO!;
if (!REPO) throw new Error("Missing process.env.SOURCE_REPO");
assertAllowedRepo(REPO);

export function getRepoTags() {
  return getTags(REPO);
}

export function getRepoDocsMenu(ref: string) {
  return getMenu(REPO, fixupRefName(ref));
}

export function getRepoDoc(ref: string, slug: string) {
  return getDoc(REPO, fixupRefName(ref), slug);
}

export function getRepoDocMarkdown(ref: string, slug: string) {
  return getDocMarkdown(REPO, fixupRefName(ref), slug);
}
