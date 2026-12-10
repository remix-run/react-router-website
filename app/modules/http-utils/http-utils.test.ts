import { describe, expect, it } from "vitest";
import { isHost } from "./is-host";
import { removeTrailingSlashes } from "./remove-slashes";

describe("isHost", () => {
  it("checks the Host header and ignores X-Forwarded-Host", () => {
    let req = new Request("https://reactrouter.com/home", {
      headers: {
        Host: "reactrouter.com",
        "X-Forwarded-Host": "example.com",
      },
    });

    expect(isHost("reactrouter.com", req)).toBe(true);
    expect(isHost("example.com", req)).toBe(false);
  });

  it("falls back to request.url host when Host header is absent", () => {
    let req = new Request("https://reactrouter.com/home", {
      headers: {
        "X-Forwarded-Host": "example.com",
      },
    });

    expect(isHost("reactrouter.com", req)).toBe(true);
  });
});

describe("removeTrailingSlashes", () => {
  it("redirects trailing slashes using a normalized relative path", async () => {
    let url = new URL("https://reactrouter.com/start/modes/?foo=1");

    try {
      await removeTrailingSlashes({ url } as never, (() => undefined) as never);
      throw new Error("Expected redirect");
    } catch (response) {
      expect(response).toBeInstanceOf(Response);
      expect((response as Response).headers.get("location")).toBe(
        "/start/modes?foo=1",
      );
    }
  });

  it("prevents protocol-relative redirects when pathname has multiple leading slashes", async () => {
    let url = new URL("https://reactrouter.com//example.com/");

    try {
      await removeTrailingSlashes({ url } as never, (() => undefined) as never);
      throw new Error("Expected redirect");
    } catch (response) {
      expect(response).toBeInstanceOf(Response);
      expect((response as Response).headers.get("location")).toBe(
        "/example.com",
      );
    }
  });
});
