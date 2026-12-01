import { afterEach, describe, expect, it, vi } from "vitest";
import { init } from "./client";
import { fakeBrowser, fireClick, fireError, fireRejection } from "./test-env";
import type { BrowserClient, BrowserSdkOptions } from "./types";

const API = "https://api.soonwhy.test";
let client: BrowserClient | undefined;

function start(browser = fakeBrowser(), extra: Partial<BrowserSdkOptions> = {}) {
  client = init({ apiKey: "pk_test", apiUrl: API, service: "web", release: "1.4.0+20261114123456", environment: "production", env: browser.env, flushDelayMs: 10, ...extra });
  return { browser, client };
}

afterEach(async () => {
  await client?.close();
  client = undefined;
  vi.useRealTimers();
});

describe("capturing errors", () => {
  it("sends an uncaught error with its release, service and stack", async () => {
    const { browser, client } = start();
    fireError(browser.window, Object.assign(new TypeError("x is undefined"), { stack: "TypeError: x is undefined\n    at a (https://cdn.example.com/assets/main.js:1:39)" }));
    await client.flush();
    const [event] = browser.posted();
    expect(event).toMatchObject({ type: "error", message: "TypeError: x is undefined", service: "web", release: "1.4.0+20261114123456", environment: "production", severity: "high" });
    expect(event?.stack).toContain("main.js:1:39");
    expect(event?.userAgent).toBe("TestAgent/1.0");
  });

  it("sends the key as a bearer header to the intake path", async () => {
    const { browser, client } = start();
    fireError(browser.window, new Error("boom"));
    await client.flush();
    const call = browser.fetchCalls.find((entry) => entry.url === `${API}/api/v1/client-events`);
    const headers = (call?.init.headers ?? {}) as Record<string, string>;
    expect(headers.authorization).toBe("Bearer pk_test");
  });

  it("captures unhandled rejections, including non-errors", async () => {
    const { browser, client } = start();
    fireRejection(browser.window, new Error("nope"));
    fireRejection(browser.window, "plain string");
    fireRejection(browser.window, { code: 7 });
    await client.flush();
    const events = browser.posted();
    expect(events.map((event) => event.type)).toEqual(["unhandled_rejection", "unhandled_rejection", "unhandled_rejection"]);
    expect(events.map((event) => event.message)).toEqual(["Error: nope", "plain string", 'Non-error thrown: {"code":7}']);
  });

  it("ignores the noisy ResizeObserver error and custom patterns", async () => {
    const { browser, client } = start(fakeBrowser(), { ignoreErrors: [/^Script error/] });
    fireError(browser.window, new Error("ResizeObserver loop completed with undelivered notifications."));
    fireError(browser.window, undefined, "Script error.");
    await client.flush();
    expect(browser.posted()).toEqual([]);
  });

  it("captures handled errors and messages through the API", async () => {
    const { browser, client } = start();
    client.captureException(new RangeError("bad range"), { step: "checkout" });
    client.captureMessage("slow payment", "low");
    await client.flush();
    const events = browser.posted();
    expect(events[0]).toMatchObject({ type: "error", message: "RangeError: bad range", attributes: { step: "checkout" } });
    expect(events[1]).toMatchObject({ type: "message", severity: "low" });
  });

  it("lets beforeSend edit or drop an event, and survives it throwing", async () => {
    const { browser, client } = start(fakeBrowser(), {
      beforeSend: (event) => {
        if (event.message.includes("drop")) return null;
        if (event.message.includes("throw")) throw new Error("hook bug");
        return { ...event, message: event.message.replace(/\d{4}/g, "####") };
      },
    });
    client.captureException(new Error("card 4242 declined"));
    client.captureException(new Error("drop me"));
    client.captureException(new Error("throw now"));
    await client.flush();
    expect(browser.posted().map((event) => event.message)).toEqual(["Error: card #### declined"]);
  });
});

describe("what is sent about the user", () => {
  it("includes the user id once set, and clears it again", async () => {
    const { browser, client } = start();
    client.setUser("user-42");
    client.captureException(new Error("one"));
    client.setUser(undefined);
    client.captureException(new Error("two"));
    await client.flush();
    const [first, second] = browser.posted();
    expect(first?.userId).toBe("user-42");
    expect(second?.userId).toBeUndefined();
  });

  it("sends the page url as the browser has it and a stable session id", async () => {
    const { browser, client } = start();
    client.captureException(new Error("a"));
    client.captureException(new Error("b"));
    await client.flush();
    const events = browser.posted();
    expect(events[0]?.sessionId).toBe(events[1]?.sessionId);
    expect(events[0]?.sessionId).toBeTruthy();
    expect(events[0]?.url).toContain("shop.example.com/cart");
  });
});

describe("noise control", () => {
  it("drops an identical error repeated in a loop", async () => {
    const { browser, client } = start();
    for (let index = 0; index < 100; index += 1) fireError(browser.window, new Error("same"));
    await client.flush();
    expect(browser.posted()).toHaveLength(1);
  });

  it("caps distinct errors per minute", async () => {
    const { browser, client } = start();
    for (let index = 0; index < 100; index += 1) client.captureException(new Error(`distinct ${index}`));
    await client.flush();
    expect(browser.posted()).toHaveLength(30);
  });

  it("batches errors that arrive together into one request", async () => {
    const { browser, client } = start();
    client.captureException(new Error("a"));
    client.captureException(new Error("b"));
    client.captureException(new Error("c"));
    await client.flush();
    expect(browser.fetchCalls.filter((call) => call.url.endsWith("/client-events"))).toHaveLength(1);
  });

  it("flushes by itself after the delay", async () => {
    vi.useFakeTimers();
    const { browser, client } = start();
    client.captureException(new Error("timed"));
    expect(browser.posted()).toEqual([]);
    await vi.advanceTimersByTimeAsync(20);
    expect(browser.posted()).toHaveLength(1);
    await client.close();
  });

  it("flushes with keepalive when the page is hidden", async () => {
    const { browser, client } = start();
    client.captureException(new Error("leaving"));
    browser.document.visibilityState = "hidden";
    browser.document.dispatchEvent(new Event("visibilitychange"));
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 5));
    const call = browser.fetchCalls.find((entry) => entry.url.endsWith("/client-events"));
    expect(call?.init.keepalive).toBe(true);
    expect(browser.posted()).toHaveLength(1);
    await client.flush();
  });
});

describe("breadcrumbs", () => {
  it("records clicks, navigation, console and requests ahead of an error", async () => {
    const { browser, client } = start();
    fireClick(browser.document, { tagName: "BUTTON", id: "pay", className: "btn primary extra", textContent: "  Pay   now ", getAttribute: () => null });
    browser.env.history?.pushState({}, "", "/checkout?token=abc");
    browser.env.console.warn("card form slow");
    await browser.window.fetch?.("https://api.shop.example.com/charge?key=SECRET", { method: "post" });
    fireError(browser.window, new Error("charge failed"));
    await client.flush();
    const crumbs = browser.posted()[0]?.breadcrumbs as Array<{ type: string; message?: string; data?: Record<string, unknown> }>;
    expect(crumbs.map((crumb) => crumb.type)).toEqual(["click", "navigation", "console", "http"]);
    expect(crumbs[0]?.message).toBe('button#pay.btn.primary "Pay now"');
    expect(crumbs[1]?.message).toBe("https://shop.example.com/cart → https://shop.example.com/checkout");
    expect(crumbs[2]).toMatchObject({ message: "card form slow", data: { level: "warn" } });
    expect(crumbs[3]).toMatchObject({ message: "POST https://api.shop.example.com/charge", data: { status: 200 } });
  });

  it("never records what was typed into a field or a query string", async () => {
    const { browser, client } = start();
    fireClick(browser.document, { tagName: "INPUT", id: "card", className: "", textContent: "4242 4242 4242 4242", getAttribute: () => null });
    fireClick(browser.document, { tagName: "DIV", className: "", textContent: "secret paragraph text", isContentEditable: true, getAttribute: () => null });
    client.captureException(new Error("x"));
    await client.flush();
    const text = JSON.stringify(browser.posted()[0]?.breadcrumbs);
    expect(text).not.toContain("4242");
    expect(text).not.toContain("secret paragraph");
    expect(text).not.toContain("SECRET");
    expect(text).not.toContain("coupon");
  });

  it("labels a click on an icon inside a button with the button", async () => {
    const { browser, client } = start();
    const button = { tagName: "BUTTON", id: "save", className: "", textContent: "Save", getAttribute: () => null };
    fireClick(browser.document, { tagName: "SVG", className: { baseVal: "icon" }, parentElement: button, getAttribute: () => null });
    client.captureException(new Error("x"));
    await client.flush();
    expect(browser.posted()[0]?.breadcrumbs[0]?.message).toBe('button#save "Save"');
  });

  it("keeps only the latest 50 crumbs", async () => {
    const { browser, client } = start();
    for (let index = 0; index < 80; index += 1) client.addBreadcrumb("custom", `step ${index}`);
    client.captureException(new Error("x"));
    await client.flush();
    const crumbs = browser.posted()[0]?.breadcrumbs as Array<{ message: string }>;
    expect(crumbs).toHaveLength(50);
    expect(crumbs[0]?.message).toBe("step 30");
  });

  it("does not record its own intake request as a crumb", async () => {
    const { browser, client } = start();
    client.captureException(new Error("first"));
    await client.flush();
    client.captureException(new Error("second"));
    await client.flush();
    const second = browser.posted()[1]?.breadcrumbs as Array<{ type: string }>;
    expect(second.filter((crumb) => crumb.type === "http")).toEqual([]);
  });

  it("can be switched off per kind", async () => {
    const { browser, client } = start(fakeBrowser(), { breadcrumbs: { console: false, clicks: false } });
    browser.env.console.log("hello");
    fireClick(browser.document, { tagName: "BUTTON", textContent: "x", getAttribute: () => null });
    client.captureException(new Error("x"));
    await client.flush();
    expect(browser.posted()[0]?.breadcrumbs).toEqual([]);
  });
});

describe("a failed fetch", () => {
  const failing = (browser: ReturnType<typeof fakeBrowser>) => {
    browser.window.fetch = (async () => {
      throw new TypeError("Failed to fetch");
    }) as typeof fetch;
  };

  async function loadCartFromTheShop(browser: ReturnType<typeof fakeBrowser>) {
    return browser.window.fetch?.("https://api.shop.example.com/cart");
  }

  it("is reported at the code that called fetch, not inside the SDK", async () => {
    const browser = fakeBrowser();
    const working = browser.window.fetch;
    failing(browser);
    const { client } = start(browser, { fetch: working });
    const error = await loadCartFromTheShop(browser).catch((caught: unknown) => caught);
    fireRejection(browser.window, error);
    await client.flush();
    const [event] = browser.posted();
    expect(event?.message).toBe("TypeError: Failed to fetch");
    expect(event?.stack).toContain("loadCartFromTheShop");
    expect(event?.stack).not.toContain("instrument");
    expect(event?.stack).not.toContain("call-site");
  });

  it("keeps the same error object and leaves its own stack alone", async () => {
    const browser = fakeBrowser();
    const original = new TypeError("Failed to fetch");
    const before = original.stack;
    browser.window.fetch = (async () => {
      throw original;
    }) as typeof fetch;
    start(browser);
    const caught = await loadCartFromTheShop(browser).catch((error: unknown) => error);
    expect(caught).toBe(original);
    expect(original.stack).toBe(before);
  });

  it("still passes successful responses through unchanged", async () => {
    const browser = fakeBrowser();
    start(browser);
    const response = await browser.window.fetch?.("https://api.shop.example.com/ok");
    expect(response?.status).toBe(200);
  });

  it("falls back to the error's own stack when there is no call site", async () => {
    const browser = fakeBrowser();
    start(browser);
    const error = Object.assign(new Error("plain"), { stack: "Error: plain\n    at elsewhere (https://x.test/a.js:1:1)" });
    fireRejection(browser.window, error);
    await client?.flush();
    expect(browser.posted()[0]?.stack).toContain("elsewhere");
  });
});

describe("staying out of the way", () => {
  it("still logs to the console after wrapping it", () => {
    const { browser } = start();
    browser.env.console.error("visible");
    expect(browser.logs).toContain("error:visible");
  });

  it("restores fetch, history and console on close", async () => {
    const browser = fakeBrowser();
    const originals = { fetch: browser.window.fetch, push: browser.env.history?.pushState, log: browser.env.console.log };
    const { client } = start(browser);
    expect(browser.window.fetch).not.toBe(originals.fetch);
    await client.close();
    expect(browser.window.fetch).toBe(originals.fetch);
    expect(browser.env.history?.pushState).toBe(originals.push);
    expect(browser.env.console.log).toBe(originals.log);
  });

  it("stops capturing after close", async () => {
    const { browser, client } = start();
    await client.close();
    fireError(browser.window, new Error("late"));
    await client.flush();
    expect(browser.posted()).toEqual([]);
  });

  it("does nothing, loudly, when required options are missing", () => {
    const browser = fakeBrowser();
    const off = init({ apiKey: "", apiUrl: API, service: "web", release: "1", env: browser.env });
    fireError(browser.window, new Error("x"));
    expect(browser.logs.some((line) => line.includes("apiKey is required"))).toBe(true);
    expect(browser.fetchCalls).toEqual([]);
    expect(() => off.captureException(new Error("x"))).not.toThrow();
  });

  it("is a safe no-op outside a browser", () => {
    const off = init({ apiKey: "k", apiUrl: API, service: "web", release: "1" });
    expect(() => off.captureMessage("x")).not.toThrow();
  });

  it("does not throw when the server is down or rejects the key", async () => {
    const down = fakeBrowser(() => 500);
    const { client: a } = start(down);
    a.captureException(new Error("x"));
    await expect(a.flush()).resolves.toBeUndefined();
    const rejected = fakeBrowser(() => 401);
    const { client: b } = start(rejected);
    b.captureException(new Error("y"));
    await expect(b.flush()).resolves.toBeUndefined();
    expect(rejected.posted()).toHaveLength(1);
  });
});
