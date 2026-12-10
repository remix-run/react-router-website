import { redirect, type MiddlewareFunction } from "react-router";

export const removeTrailingSlashes: MiddlewareFunction = async ({ url }) => {
  if (url.pathname.endsWith("/") && url.pathname !== "/") {
    let pathname = url.pathname.replace(/\/+$/, "") || "/";
    if (pathname.startsWith("//")) {
      pathname = "/" + pathname.replace(/^\/+/, "");
    }
    throw redirect(`${pathname}${url.search}`);
  }
};
