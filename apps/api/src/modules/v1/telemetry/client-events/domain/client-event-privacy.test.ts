import { beforeAll, describe, expect, it } from "vitest";
import { sanitizeClientEvent } from "./client-event-privacy";

beforeAll(() => {
  process.env.SOONWHY_PII_ENCRYPTION_KEY = "0".repeat(64);
});

const event = (extra: Record<string, unknown>) => ({ type: "error", ...extra }) as never;

describe("sanitizeClientEvent", () => {
  it("redacts secrets in the message and the stack", () => {
    const out = sanitizeClientEvent(
      event({
        message: "request failed, api_key=live-abc-123456",
        stack: "Error: x\n    at pay (https://a.test/p.js:1:1)\n    token=zzSECRETzz",
      }),
    );
    expect(JSON.stringify(out)).not.toContain("live-abc-123456");
    expect(JSON.stringify(out)).not.toContain("zzSECRETzz");
    expect(out.stack).toContain("at pay (https://a.test/p.js:1:1)");
  });

  it("encrypts emails instead of storing them", () => {
    const out = sanitizeClientEvent(event({ message: "no account for jane@example.com" }));
    expect(out.message).not.toContain("jane@example.com");
    expect(out.message).toContain("pii:v1:");
  });

  it("drops the query string and hash from the page url", () => {
    const out = sanitizeClientEvent(event({ url: "https://app.example.com/checkout?token=abc&email=a@b.co#frag" }));
    expect(out.url).toBe("https://app.example.com/checkout");
  });

  it("drops sensitive attribute keys and cleans the values that remain", () => {
    const out = sanitizeClientEvent(
      event({ attributes: { release: "1.4.0", authToken: "abc", note: "password=hunter2x", count: 3, nested: { a: "Bearer abcdEFGH12345678" } } }),
    );
    expect(out.attributes).toMatchObject({ release: "1.4.0", count: 3 });
    expect(out.attributes).not.toHaveProperty("authToken");
    expect(JSON.stringify(out.attributes)).not.toContain("hunter2x");
    expect(JSON.stringify(out.attributes)).not.toContain("abcdEFGH12345678");
  });

  it("leaves events without those fields alone", () => {
    expect(sanitizeClientEvent(event({}))).toEqual({ type: "error" });
  });
  it("never keeps a raw user id, but keeps the same id recognisable", () => {
    const a = sanitizeClientEvent(event({ userId: "jane@example.com" }));
    const b = sanitizeClientEvent(event({ userId: "jane@example.com" }));
    const c = sanitizeClientEvent(event({ userId: "someone-else" }));
    expect(a.userId).not.toContain("jane");
    expect(a.userId).toBe(b.userId);
    expect(a.userId).not.toBe(c.userId);
  });

  it("keeps the newest 50 breadcrumbs", () => {
    const crumbs = Array.from({ length: 80 }, (_, index) => ({ type: "click", message: `click ${index}` }));
    const out = sanitizeClientEvent(event({ breadcrumbs: crumbs }));
    expect(out.breadcrumbs).toHaveLength(50);
    expect(out.breadcrumbs![0]!.message).toBe("click 30");
    expect(out.breadcrumbs![49]!.message).toBe("click 79");
  });

  it("scrubs breadcrumb messages and data", () => {
    const out = sanitizeClientEvent(
      event({
        breadcrumbs: [
          { type: "http", message: "POST failed api_key=live-abc-123456", data: { url: "https://api.example.com/pay?token=abc&x=1", status: 500, authToken: "t" } },
          { type: "navigation", data: { from: "/cart?coupon=SECRET1", to: "/checkout#frag" } },
        ],
      }),
    );
    const [http, navigation] = out.breadcrumbs!;
    expect(JSON.stringify(out.breadcrumbs)).not.toContain("live-abc-123456");
    expect(JSON.stringify(out.breadcrumbs)).not.toContain("SECRET1");
    expect(http!.data).toEqual({ url: "https://api.example.com/pay", status: 500 });
    expect(navigation!.data).toEqual({ from: "/cart", to: "/checkout" });
  });

  it("keeps the type and timestamp of a breadcrumb", () => {
    const out = sanitizeClientEvent(event({ breadcrumbs: [{ type: "console", timestamp: "2026-11-14T10:00:00.000Z" }] }));
    expect(out.breadcrumbs).toEqual([{ type: "console", timestamp: "2026-11-14T10:00:00.000Z" }]);
  });
});
