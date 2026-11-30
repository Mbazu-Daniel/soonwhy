import { beforeAll, describe, expect, it } from "vitest";
import { init } from "./client";
import { fakeBrowser, fireClick, fireError } from "./test-env";
import { ClientEventsBatchDto } from "../../../apps/api/src/modules/v1/telemetry/client-events/domain/dto/client-event.dto";
import { sanitizeClientEvent } from "../../../apps/api/src/modules/v1/telemetry/client-events/domain/client-event-privacy";
import { toLogDocument } from "../../../apps/api/src/modules/v1/telemetry/client-events/domain/client-event-document";
import { groupErrorLogs, occurrencesOf } from "../../../apps/api/src/modules/v1/detection/errors/domain/error-groups";
import { errorFingerprint } from "../../../apps/api/src/modules/v1/detection/errors/domain/error-fingerprint";

beforeAll(() => {
  process.env.SOONWHY_PII_ENCRYPTION_KEY = "0".repeat(64);
});

async function capture(run: (api: ReturnType<typeof init>, browser: ReturnType<typeof fakeBrowser>) => void) {
  const browser = fakeBrowser();
  const client = init({ apiKey: "pk", apiUrl: "https://api.test", service: "web", release: "1.4.0+20261114123456", environment: "production", env: browser.env });
  run(client, browser);
  await client.flush();
  await client.close();
  return browser.fetchCalls
    .filter((call) => call.url.endsWith("/client-events"))
    .map((call) => JSON.parse(String(call.init.body)));
}

describe("the SDK and the API agree", () => {
  it("sends payloads the API accepts", async () => {
    const bodies = await capture((client, browser) => {
      client.setUser("user-1");
      fireClick(browser.document, { tagName: "BUTTON", id: "pay", className: "btn", textContent: "Pay", getAttribute: () => null });
      browser.env.history?.pushState({}, "", "/checkout");
      client.addBreadcrumb("x".repeat(80), "y".repeat(900), { a: 1 });
      fireError(browser.window, Object.assign(new Error("charge failed"), { stack: "Error: charge failed\n    at pay (https://cdn.example.com/assets/main.js:1:39)" }));
    });
    expect(bodies).toHaveLength(1);
    expect(ClientEventsBatchDto.safeParse(bodies[0]).success).toBe(true);
  });

  it("accepts the worst-case long options without losing the batch", async () => {
    const browser = fakeBrowser();
    const client = init({ apiKey: "pk", apiUrl: "https://api.test", service: "s".repeat(300), release: "r".repeat(500), environment: "e".repeat(300), env: browser.env });
    client.captureException(new Error("x"));
    await client.flush();
    await client.close();
    const body = JSON.parse(String(browser.fetchCalls.find((call) => call.url.endsWith("/client-events"))?.init.body));
    expect(ClientEventsBatchDto.safeParse(body).success).toBe(true);
  });

  it("leaves the query string and fragment on the device", async () => {
    const bodies = await capture((client) => client.captureException(new Error("x")));
    expect(bodies[0].events[0].url).toBe("https://shop.example.com/cart");
    expect(JSON.stringify(bodies)).not.toContain("SECRET");
  });

  it("omits a page url that is not http(s) instead of failing validation", async () => {
    const browser = fakeBrowser();
    browser.setHref("chrome-extension://abc/page.html");
    const client = init({ apiKey: "pk", apiUrl: "https://api.test", service: "web", release: "1", env: browser.env });
    client.captureException(new Error("x"));
    await client.flush();
    await client.close();
    const body = JSON.parse(String(browser.fetchCalls.find((call) => call.url.endsWith("/client-events"))?.init.body));
    expect(body.events[0].url).toBeUndefined();
    expect(ClientEventsBatchDto.safeParse(body).success).toBe(true);
  });

  it("surfaces as one error group with release, users and breadcrumbs", async () => {
    const bodies = await capture((client, browser) => {
      client.setUser("user-1");
      fireClick(browser.document, { tagName: "BUTTON", id: "pay", className: "", textContent: "Pay", getAttribute: () => null });
      client.captureException(Object.assign(new TypeError("x is undefined"), { stack: "TypeError: x is undefined\n    at pay (https://cdn.example.com/assets/main.js:1:39)" }));
    });
    const [event] = ClientEventsBatchDto.parse(bodies[0]).events;
    const doc = toLogDocument("org-1", "project-1", sanitizeClientEvent(event!), new Date().toISOString());
    const groups = groupErrorLogs([doc as never]);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ service: "web", count: 1, userCount: 1 });
    const [occurrence] = occurrencesOf([doc as never], errorFingerprint(doc as never), 5);
    expect(occurrence?.release).toBe("1.4.0+20261114123456");
    expect(occurrence?.breadcrumbs.map((crumb) => crumb.message)).toEqual(['button#pay "Pay"']);
    expect(occurrence?.stackTrace).toContain("main.js:1:39");
  });

  it("never stores the raw user id", async () => {
    const bodies = await capture((client) => {
      client.setUser("jane@example.com");
      client.captureException(new Error("x"));
    });
    const [event] = ClientEventsBatchDto.parse(bodies[0]).events;
    const doc = toLogDocument("o", "p", sanitizeClientEvent(event!), new Date().toISOString());
    expect(JSON.stringify(doc)).not.toContain("jane@example.com");
  });
});
