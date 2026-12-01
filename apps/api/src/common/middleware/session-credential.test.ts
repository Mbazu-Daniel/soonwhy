import { describe, expect, it } from "vitest";
import { sessionCredential } from "./session-credential";

const DASHBOARD = ["https://app.example.com"];
const COOKIE = "better-auth.session_token=abc.def";
const req = (headers: Record<string, string>, method = "GET") => ({ headers, method }) as never;

describe("sessionCredential", () => {
  it("uses the bearer token when one is sent, even with a cookie", () => {
    expect(sessionCredential(req({ authorization: "Bearer t", cookie: COOKIE }), DASHBOARD)).toEqual({
      headers: { authorization: "Bearer t" },
      viaCookie: false,
    });
  });

  it("keeps accepting a bare token with no Bearer prefix", () => {
    expect(sessionCredential(req({ authorization: "raw-token" }), DASHBOARD)?.headers).toEqual({ authorization: "Bearer raw-token" });
  });

  it("returns nothing when neither a token nor a session cookie is sent", () => {
    expect(sessionCredential(req({}), DASHBOARD)).toBeNull();
    expect(sessionCredential(req({ cookie: "theme=dark; _ga=1" }), DASHBOARD)).toBeNull();
  });

  it("reads the session cookie on a safe request from any origin", () => {
    expect(sessionCredential(req({ cookie: COOKIE }), DASHBOARD)).toEqual({ headers: { cookie: COOKIE }, viaCookie: true });
    expect(sessionCredential(req({ cookie: COOKIE, origin: "https://evil.example" }), DASHBOARD)?.viaCookie).toBe(true);
  });

  it("reads the secure-prefixed cookie used in production", () => {
    const secure = "__Secure-better-auth.session_token=abc.def";
    expect(sessionCredential(req({ cookie: secure }), DASHBOARD)?.headers).toEqual({ cookie: secure });
  });

  it.each(["POST", "PUT", "PATCH", "DELETE"])("accepts a cookie on %s only from the dashboard origin", (method) => {
    expect(sessionCredential(req({ cookie: COOKIE, origin: "https://app.example.com" }, method), DASHBOARD)?.viaCookie).toBe(true);
    expect(sessionCredential(req({ cookie: COOKIE, origin: "https://evil.example" }, method), DASHBOARD)).toBeNull();
    expect(sessionCredential(req({ cookie: COOKIE, origin: "https://app.example.com.evil.example" }, method), DASHBOARD)).toBeNull();
    expect(sessionCredential(req({ cookie: COOKIE, origin: "null" }, method), DASHBOARD)).toBeNull();
  });

  it("refuses a cookie on a write with no origin and no referer", () => {
    expect(sessionCredential(req({ cookie: COOKIE }, "POST"), DASHBOARD)).toBeNull();
  });

  it("falls back to the referer when the origin header is missing", () => {
    expect(sessionCredential(req({ cookie: COOKIE, referer: "https://app.example.com/settings" }, "POST"), DASHBOARD)?.viaCookie).toBe(true);
    expect(sessionCredential(req({ cookie: COOKIE, referer: "https://evil.example/app.example.com" }, "POST"), DASHBOARD)).toBeNull();
  });

  it("ignores a trailing slash on the configured origin", () => {
    expect(sessionCredential(req({ cookie: COOKIE, origin: "https://app.example.com" }, "POST"), ["https://app.example.com/"])?.viaCookie).toBe(true);
  });
});
