import { processMarkdown } from "~/modules/gh-docs/.server/md";
import LRUCache from "lru-cache";
import parseFrontMatter from "front-matter";
import invariant from "tiny-invariant";
import { getRepoContent } from "./repo-content";
import { getRepoTarball } from "./repo-tarball";
import { createTarFileProcessor } from "./tarball";
import { extractModes } from "./compat-tokens";
import { load as $ } from "cheerio";
import { DocNotFoundError } from "./errors";

interface MenuDocAttributes {
  title: string;
  order?: number;
  new?: boolean;
  unstable?: boolean;
  [key: string]: any;
}

export type MenuDoc =
  | {
      attrs: MenuDocAttributes;
      children: MenuDoc[];
      filename: string;
      hasContent: boolean;
      slug: string;
      slugs?: undefined;
    }
  | {
      attrs: MenuDocAttributes;
      children: MenuDoc[];
      filename: string;
      hasContent: boolean;
      slug?: undefined;
      slugs: string[];
    };

export interface Doc extends Omit<MenuDoc, "hasContent"> {
  html: string;
  headings: {
    headingLevel: string;
    html: string | null;
    slug: string | undefined;
  }[];
}

interface MenuData {
  menu: MenuDoc[];
  /** Every mode used in this version's `[MODES: ...]` lines */
  modes: string[];
}

declare global {
  var menuCache: LRUCache<string, MenuData>;
  var docCache: LRUCache<string, Doc | undefined>;
  var markdownCache: LRUCache<string, string>;
}

let NO_CACHE = process.env.NO_CACHE;

global.menuCache ??= new LRUCache<string, MenuData>({
  max: 60,
  ttl: NO_CACHE ? 1 : 300000, // 5 minutes
  allowStale: !NO_CACHE,
  noDeleteOnFetchRejection: true,
  fetchMethod: (cacheKey) =>
    withMenuBuildSlot(async () => {
      console.log(`Fetching fresh menu: ${cacheKey}`);
      let [repo, ref] = cacheKey.split(":");
      let tarball = await getRepoTarball(repo, ref);
      return getMenuFromTarball(tarball);
    }),
});

/**
 * Every menu build downloads and extracts a repo tarball. When crawlers hit
 * docs for many different versions at once (especially while GitHub is slow
 * to respond), unbounded builds pile up in memory and crash the server. Cap
 * how many run at a time; the rest wait their turn.
 */
const MAX_CONCURRENT_MENU_BUILDS = 4;
let activeMenuBuilds = 0;
let menuBuildQueue: Array<() => void> = [];

async function withMenuBuildSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (activeMenuBuilds < MAX_CONCURRENT_MENU_BUILDS) {
    activeMenuBuilds++;
  } else {
    // the slot is handed to us directly by the finishing build
    await new Promise<void>((resolve) => menuBuildQueue.push(resolve));
  }

  try {
    return await fn();
  } finally {
    let next = menuBuildQueue.shift();
    if (next) next();
    else activeMenuBuilds--;
  }
}

export async function getMenu(
  repo: string,
  ref: string,
): Promise<MenuDoc[] | undefined> {
  let data = await menuCache.fetch(`${repo}:${ref}`);
  return data?.menu;
}

async function getDocsModes(
  repo: string,
  ref: string,
): Promise<string[] | undefined> {
  try {
    let data = await menuCache.fetch(`${repo}:${ref}`);
    return data?.modes;
  } catch (error) {
    // The page is still useful with the default pills
    console.error(`Could not get docs modes for ${repo}@${ref}`, error);
    return undefined;
  }
}

function parseAttrs(
  md: string,
  filename: string,
): { content: string; attrs: Doc["attrs"] } {
  let { attributes, body } = parseFrontMatter<Record<string, unknown>>(md, {
    allowUnsafe: false,
  });
  return {
    content: body,
    attrs: {
      title: filename,
      ...(isPlainObject(attributes) ? attributes : {}),
    },
  };
}

/**
 * While we're using HTTP caching, we have this memory cache too so that
 * document requests and data request to the same document can do less work for
 * new versions. This makes our origin server very fast, but adding HTTP caching
 * let's have simpler and faster deployments with just one origin server, but
 * still distribute the documents across the CDN.
 */
global.docCache ??= new LRUCache<string, Doc | undefined>({
  max: 300,
  ttl: NO_CACHE ? 1 : 1000 * 60 * 5, // 5 minutes
  allowStale: !NO_CACHE,
  noDeleteOnFetchRejection: true,
  fetchMethod: fetchDoc,
});

/**
 * Raw markdown for `.md` requests. It's separate from `docCache` so that they
 * don't render HTML or download the repo tarball to find the docs' modes.
 */
global.markdownCache ??= new LRUCache<string, string>({
  max: 300,
  ttl: NO_CACHE ? 1 : 1000 * 60 * 5, // 5 minutes
  allowStale: !NO_CACHE,
  noDeleteOnFetchRejection: true,
  fetchMethod: fetchMarkdown,
});

async function fetchMarkdown(key: string): Promise<string> {
  let [repo, ref, slug] = key.split(":");
  let filename = `${slug}.md`;
  let md = await getRepoContent(repo, ref, filename);
  if (md === null) {
    throw new DocNotFoundError(`Could not find ${filename} in ${repo}@${ref}`);
  }
  return md;
}

async function fetchDoc(key: string): Promise<Doc> {
  let [repo, ref, slug] = key.split(":");
  let filename = `${slug}.md`;
  let md = await fetchMarkdown(key);
  // Finding the modes can require downloading the repo tarball, so skip it for
  // docs without any pills to render
  let docsModes =
    extractModes(md).length > 0 ? await getDocsModes(repo, ref) : undefined;
  let { html, attributes } = await processMarkdown(md, { docsModes });
  let attrs: MenuDocAttributes = { title: filename };
  if (isPlainObject(attributes)) {
    attrs = { title: filename, ...attributes };
  }

  // sorry, cheerio is so much easier than using rehype stuff.
  let headings = createTableOfContentsFromHeadings(html);
  return { attrs, filename, html, slug, headings, children: [] };
}

// create table of contents from h2 and h3 headings
function createTableOfContentsFromHeadings(html: string) {
  let $headings = $(html)("h2,h3");

  let headings = $headings.toArray().map((heading) => ({
    headingLevel: heading.name,
    html: $(heading)("a").remove().end().children().html(),
    slug: heading.attributes.find((attr) => attr.name === "id")?.value,
  }));

  return headings;
}

export async function getDoc(
  repo: string,
  ref: string,
  slug: string,
): Promise<Doc | undefined> {
  let key = `${repo}:${ref}:${slug}`;
  let doc = await docCache.fetch(key);
  return doc;
}

export async function getDocMarkdown(
  repo: string,
  ref: string,
  slug: string,
): Promise<string | undefined> {
  return markdownCache.fetch(`${repo}:${ref}:${slug}`);
}

/**
 * Exported for unit tests
 */
export async function getMenuFromTarball(
  tarball: Uint8Array,
): Promise<MenuData> {
  let docs: MenuDoc[] = [];
  let modes = new Set<string>();
  let processFiles = createTarFileProcessor(tarball);
  await processFiles(async ({ filename, content }) => {
    for (let mode of extractModes(content)) modes.add(mode);

    let { attrs, content: md } = parseAttrs(content, filename);
    let slug = makeSlug(filename);

    // don't need docs/index.md in the menu
    if (slug === "") return;

    // can have docs not in the menu
    if (attrs.hidden) return;

    docs.push({
      attrs,
      filename,
      slug: makeSlug(filename),
      hasContent: md.length > 0,
      children: [],
    });
  });

  // sort so we can process parents before children
  docs.sort((a, b) => (a.slug! < b.slug! ? -1 : a.slug! > b.slug! ? 1 : 0));

  // construct the hierarchy
  let tree: MenuDoc[] = [];
  let map = new Map<string, MenuDoc>();
  for (let doc of docs) {
    let { slug } = doc;

    let parentSlug = slug!.substring(0, slug!.lastIndexOf("/"));
    map.set(slug!, doc);

    if (parentSlug) {
      let parent = map.get(parentSlug);
      invariant(parent, `Expected ${parentSlug} in tree`);
      parent.children.push(doc);
    } else {
      tree.push(doc);
    }
  }

  let sortDocs = (a: MenuDoc, b: MenuDoc) =>
    (a.attrs.order || Infinity) - (b.attrs.order || Infinity);

  // sort three generations, we don't render farther than that, so we don't need
  // recursion here unless somebody wants some interview practice
  tree.sort(sortDocs);
  for (let category of tree) {
    category.children.sort(sortDocs);
  }

  return { menu: tree, modes: [...modes] };
}

/**
 * Removes the extension from markdown file names.
 */
function makeSlug(docName: string): string {
  // Could be as simple as `/^docs\//` but local development tarballs have more
  // path in front of "docs/", so grab any of that stuff too. Maybe there's a
  // way to control the basename of files when we make the local tarball but I
  // dunno how to do that right now.
  return docName
    .replace(/^(.+\/)?docs\//, "")
    .replace(/\.md$/, "")
    .replace(/index$/, "")
    .replace(/\/$/, "");
}

function isPlainObject(obj: unknown): obj is Record<keyof any, unknown> {
  return !!obj && Object.prototype.toString.call(obj) === "[object Object]";
}
