import http from "node:http";
import type { AddressInfo } from "node:net";
import { createRequestListener } from "@remix-run/node-fetch-server";
import { describe, expect, it } from "vitest";
import {
  isValidHostHeader,
  isValidRequestUrl,
  normalizeIncomingRequest,
  withNormalizedRequest,
} from "./request-headers";

async function withServer(
  handler: (request: Request) => Response | Promise<Response>,
  run: (port: number) => Promise<void>,
) {
  let server = http.createServer(
    withNormalizedRequest(createRequestListener(handler, { trustProxy: true })),
  );

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  let { port } = server.address() as AddressInfo;

  try {
    await run(port);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
  }
}

function sendRawHttpRequest(
  port: number,
  path: string,
  headers: Record<string, string>,
): Promise<{
  statusCode: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}> {
  return new Promise((resolve, reject) => {
    let req = http.request(
      {
        hostname: "127.0.0.1",
        port,
        path,
        method: "GET",
        headers,
      },
      (res) => {
        let chunks: Buffer[] = [];
        res.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
        res.on("end", () => {
          resolve({
            statusCode: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString("utf8"),
          });
        });
      },
    );
    req.on("error", reject);
    req.end();
  });
}

describe("request-headers", () => {
  it("validates Host headers and request URLs", () => {
    expect(isValidHostHeader("reactrouter.com")).toBe(true);
    expect(isValidHostHeader("localhost:3000")).toBe(true);
    expect(isValidHostHeader("[::1]:8080")).toBe(true);
    expect(isValidHostHeader("reactrouter.com/other#")).toBe(false);
    expect(isValidHostHeader("reactrouter.com?foo=bar")).toBe(false);
    expect(isValidHostHeader("user@reactrouter.com")).toBe(false);
    expect(isValidHostHeader(["a.com", "b.com"])).toBe(false);

    expect(isValidRequestUrl("/start/modes")).toBe(true);
    expect(isValidRequestUrl("/home?tab=framework")).toBe(true);
    expect(isValidRequestUrl("//example.com/start")).toBe(false);
    expect(isValidRequestUrl("https://example.com/start")).toBe(false);
    expect(isValidRequestUrl("/start\\modes")).toBe(false);
  });

  it("strips untrusted forwarding headers while preserving valid x-forwarded-proto", () => {
    let req = {
      url: "/home",
      headers: {
        host: "reactrouter.com",
        "x-forwarded-host": "reactrouter.com/other#",
        forwarded: 'host="example.com/other"',
        "x-original-url": "/admin",
        "x-rewrite-url": "/admin",
        "x-forwarded-proto": "https, http",
      },
    } as unknown as http.IncomingMessage;

    expect(normalizeIncomingRequest(req)).toBe(true);
    expect(req.headers["x-forwarded-host"]).toBeUndefined();
    expect(req.headers.forwarded).toBeUndefined();
    expect(req.headers["x-original-url"]).toBeUndefined();
    expect(req.headers["x-rewrite-url"]).toBeUndefined();
    expect(req.headers["x-forwarded-proto"]).toBe("https");
  });

  it("keeps request.url aligned with the HTTP request target even with forwarding headers", async () => {
    await withServer(
      (request) => Response.json({ url: request.url }),
      async (port) => {
        let res = await sendRawHttpRequest(port, "/home", {
          Host: "reactrouter.com",
          "X-Forwarded-Host": "reactrouter.com/other/path#",
          Forwarded: 'host="example.com/other?"',
          "X-Original-URL": "/other/path",
          "X-Rewrite-URL": "/other/path",
          "X-Forwarded-Proto": "https",
        });

        expect(res.statusCode).toBe(200);
        expect(JSON.parse(res.body)).toEqual({
          url: "https://reactrouter.com/home",
        });
      },
    );
  });

  it("returns uncacheable 400 for malformed Host headers or protocol-relative paths", async () => {
    await withServer(
      () => new Response("ok"),
      async (port) => {
        let badHost = await sendRawHttpRequest(port, "/home", {
          Host: "reactrouter.com/evil#",
        });
        expect(badHost.statusCode).toBe(400);
        expect(badHost.headers["cache-control"]).toBe(
          "no-store, no-cache, must-revalidate, max-age=0",
        );

        let badPath = await sendRawHttpRequest(port, "//example.com/home", {
          Host: "reactrouter.com",
        });
        expect(badPath.statusCode).toBe(400);
        expect(badPath.headers["cache-control"]).toBe(
          "no-store, no-cache, must-revalidate, max-age=0",
        );
      },
    );
  });
});
