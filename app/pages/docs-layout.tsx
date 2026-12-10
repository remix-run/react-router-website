import {
  Outlet,
  redirect,
  type HeadersArgs,
  type MiddlewareFunction,
} from "react-router";
import { clsx } from "clsx";

import { Header } from "~/components/docs-header/docs-header";
import { getHeaderData } from "~/components/docs-header/data.server";
import { getRepoDocsMenu, getRepoTags } from "~/modules/gh-docs/.server";
import { getLatestMajorVersions } from "~/modules/gh-docs/.server/tags";
import { isLocalRefAllowed } from "~/modules/gh-docs/.server/repo-allowlist";
import { resolveRef } from "~/modules/gh-docs/.server/doc-url-parser";
import { CACHE_CONTROL, setDocCacheControl } from "~/http";
import { toDocErrorResponse } from "~/modules/gh-docs/.server/errors";
import { Footer } from "~/components/docs-footer";
import { VersionWarning } from "~/components/version-warning";
import { NavMenuDesktop } from "~/components/docs-menu/menu-desktop";
import { NavMenuMobile } from "~/components/docs-menu/menu-mobile";
import { Menu } from "~/components/docs-menu/menu";
import type { Route } from "./+types/docs-layout";
import semver from "semver";
import { useRef } from "react";
import { useCodeBlockCopyButton } from "~/ui/utils";

import docsCss from "~/styles/docs.css?url";

export const middleware: MiddlewareFunction[] = [
  // We only get here with a ref param for the v6-index route.
  // This middleware 404's on an invalid v6 ref, and redirects to any
  // /v{major} shorthand URLs to /v{major}/home.
  async ({ url, params }) => {
    if (!params.ref) return;

    let allowLocal = isLocalRefAllowed();
    let refVersion = semver.parse(params.ref);
    if ((params.ref !== "local" || !allowLocal) && !refVersion) {
      throw new Response("Not Found", {
        status: 404,
        headers: { "Cache-Control": CACHE_CONTROL.none },
      });
    }

    if (
      (params.ref === "local" && allowLocal) ||
      (refVersion && refVersion.major >= 7)
    ) {
      let pathname = url.pathname;
      if (!pathname.endsWith("/")) {
        pathname += "/";
      }

      throw redirect(pathname + "home");
    }
  },
];

export function headers({ parentHeaders, errorHeaders }: HeadersArgs) {
  return setDocCacheControl(parentHeaders, errorHeaders);
}

export async function loader({ params }: Route.LoaderArgs) {
  let tags = await getRepoTags().catch((error) => {
    throw toDocErrorResponse(error);
  });
  if (!tags) throw toDocErrorResponse(new Error("No tags"));
  let latestVersion = getLatestMajorVersions(tags)[0];

  let resolved;
  try {
    resolved = resolveRef(params["*"], latestVersion, tags, {
      routeRefParam: params.ref,
    });
  } catch (error) {
    throw toDocErrorResponse(error);
  }
  let { ref, refParam } = resolved;

  let [menu, header] = await Promise.all([
    getRepoDocsMenu(ref),
    getHeaderData("en", ref, tags, refParam),
  ]).catch((error) => {
    throw toDocErrorResponse(error);
  });

  return {
    menu,
    header,
    docSearchVersion: header.docSearchVersion,
  };
}

export default function DocsLayout({ loaderData }: Route.ComponentProps) {
  const { menu, header } = loaderData;

  let docsContainer = useRef<HTMLDivElement>(null);
  useCodeBlockCopyButton(docsContainer);

  const changelogHref = header.hasAPIDocs
    ? header.refParam
      ? `/${header.refParam}/changelog`
      : "/changelog"
    : undefined;

  return (
    <>
      <link rel="stylesheet" href={docsCss} precedence="high" />
      <div className="[--header-height:theme(spacing.16)] [--nav-width:theme(spacing.72)] lg:m-auto lg:max-w-[90rem]">
        <div className="sticky top-0 z-20">
          <Header />
          <VersionWarning />
          <NavMenuMobile>
            <Menu menu={menu} changelogHref={changelogHref} />
          </NavMenuMobile>
        </div>

        <div className="block lg:flex">
          <NavMenuDesktop>
            <Menu menu={menu} changelogHref={changelogHref} />
          </NavMenuDesktop>
          <div
            ref={docsContainer}
            className={clsx(
              // add scroll margin to focused elements so that they aren't
              // obscured by the sticky header
              "[&_*:focus]:scroll-mt-[8rem] lg:[&_*:focus]:scroll-mt-[5rem]",
              // Account for the left navbar
              "min-h-[80vh] lg:ml-3 lg:w-[calc(100%-var(--nav-width))]",
              "flex flex-col lg:pl-6 xl:pl-10 2xl:pl-12",
            )}
          >
            <Outlet />
            <div className="mt-auto px-4 pt-8 lg:pr-8 xl:pl-0">
              <Footer />
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
