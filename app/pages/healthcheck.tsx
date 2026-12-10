// learn more: https://fly.io/docs/reference/configuration/#services-http_checks
import { CACHE_CONTROL } from "~/http";

export function loader() {
  return new Response("OK", {
    headers: { "Cache-Control": CACHE_CONTROL.none },
  });
}
