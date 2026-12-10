import type http from "node:http";

const UNTRUSTED_ROUTING_HEADERS = [
  "x-forwarded-host",
  "forwarded",
  "x-original-url",
  "x-rewrite-url",
  "x-forwarded-prefix",
  "x-forwarded-path",
] as const;

const VALID_HOST_RE =
  /^(?:[a-zA-Z0-9](?:[a-zA-Z0-9.-]*[a-zA-Z0-9])?|\[[0-9a-fA-F:]+\])(?::\d{1,5})?$/;

function hasUnsafeUrlChars(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    let code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f || code === 0x5c) {
      return true;
    }
  }
  return false;
}

const NO_STORE_CACHE_CONTROL = "no-store, no-cache, must-revalidate, max-age=0";

export function isValidHostHeader(
  host: string | string[] | undefined,
): boolean {
  if (host === undefined) return true;
  if (Array.isArray(host)) return false;
  let trimmed = host.trim();
  if (!trimmed || trimmed.length > 255) return false;
  return VALID_HOST_RE.test(trimmed);
}

export function isValidRequestUrl(url: string | undefined): boolean {
  if (!url) return false;
  if (!url.startsWith("/") || url.startsWith("//")) return false;
  if (hasUnsafeUrlChars(url)) return false;
  return true;
}

/**
 * Strips headers that can cause origin routing to diverge from the CDN cache
 * key, and validates Host and request-target syntax before creating a Fetch
 * Request.
 */
export function normalizeIncomingRequest(req: http.IncomingMessage): boolean {
  for (let header of UNTRUSTED_ROUTING_HEADERS) {
    delete req.headers[header];
  }

  if (!isValidRequestUrl(req.url) || !isValidHostHeader(req.headers.host)) {
    return false;
  }

  let proto = req.headers["x-forwarded-proto"];
  if (proto !== undefined) {
    let raw = Array.isArray(proto) ? proto[0] : proto;
    let first = raw?.split(",")[0]?.trim().toLowerCase();
    if (first === "http" || first === "https") {
      req.headers["x-forwarded-proto"] = first;
    } else {
      delete req.headers["x-forwarded-proto"];
    }
  }

  return true;
}

export function withNormalizedRequest(
  listener: http.RequestListener,
): http.RequestListener {
  return (req, res) => {
    if (!normalizeIncomingRequest(req)) {
      res.writeHead(400, {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": NO_STORE_CACHE_CONTROL,
      });
      res.end("Bad Request");
      return;
    }

    listener(req, res);
  };
}
