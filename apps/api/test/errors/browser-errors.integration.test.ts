import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { QUICKWIT_INDEX_CONFIG, QUICKWIT_INDEXES, QuickwitService } from "@soonwhy/shared";
import type { CacheService } from "../../src/common/cache/cache.service";
import { ErrorsService } from "../../src/modules/v1/detection/errors/application/errors.service";
import { ClientEventsService } from "../../src/modules/v1/telemetry/client-events/application/client-events.service";
import type { ClientEventInput } from "../../src/modules/v1/telemetry/client-events/domain/dto";
import { SourceMapsService } from "../../src/modules/v1/telemetry/source-maps/application/source-maps.service";
import { createOrganization, createProject } from "../support/fixtures";
import { closeDatabase, databaseTestsEnabled, resetDatabase } from "../support/test-database";

const enabled = process.env.RUN_QUICKWIT_TESTS === "1" && databaseTestsEnabled;
const quickwitUrl = (process.env.QUICKWIT_URL ?? "http://localhost:7280").replace(/\/$/, "");

const RELEASE = "1.4.0+20261114123456";
const RAW_USER = "jane.doe@example.com";
const STACK = "TypeError: Cannot read properties of undefined (reading 'percent')\n    at a (https://cdn.example.com/assets/main.js:1:1)";
const MAP = JSON.stringify({ version: 3, sources: ["src/pricing.ts"], sourcesContent: ["return gross - gross * (item.discount!.percent / 100);"], names: [], mappings: "AAAA" });

const passthroughCache = { getOrSet: async (_key: string, _ttl: number, load: () => Promise<unknown>) => load() } as unknown as CacheService;

function browserError(overrides: Partial<ClientEventInput> = {}): ClientEventInput {
  return {
    type: "error",
    message: "TypeError: Cannot read properties of undefined (reading 'percent')",
    severity: "high",
    stack: STACK,
    url: "https://shop.example.com/checkout?token=SECRET",
    service: "storefront",
    environment: "production",
    release: RELEASE,
    sessionId: "session-1",
    breadcrumbs: [{ type: "click", message: 'button#pay "Pay now"', timestamp: new Date().toISOString() }],
    timestamp: new Date().toISOString(),
    ...overrides,
  };
}

async function waitFor<T>(read: () => Promise<T>, done: (value: T) => boolean, seconds: number): Promise<T> {
  const deadline = Date.now() + seconds * 1000;
  let value = await read();
  while (!done(value) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    value = await read();
  }
  return value;
}

describe.skipIf(!enabled)("browser errors on real Quickwit and Postgres", () => {
  const quickwit = (() => {
    process.env.QUICKWIT_URL = quickwitUrl;
    return new QuickwitService();
  })();
  const sourceMaps = new SourceMapsService();
  const errors = new ErrorsService(quickwit, passthroughCache, sourceMaps);
  const clientEvents = new ClientEventsService(quickwit);
  let orgId = "";
  let projectId = "";
  const range = () => ({ from: new Date(Date.now() - 3_600_000).toISOString(), to: new Date(Date.now() + 3_600_000).toISOString() });

  beforeAll(async () => {
    await resetDatabase();
    for (const index of Object.values(QUICKWIT_INDEXES)) await quickwit.ensureIndex(index, QUICKWIT_INDEX_CONFIG as never);
    const organization = await createOrganization();
    const project = await createProject(organization!.id);
    orgId = organization!.id;
    projectId = project!.id;
    await sourceMaps.upload({ orgId, projectId } as never, RELEASE, ["assets/main.js"], [{ buffer: Buffer.from(MAP), size: MAP.length }]);

    await clientEvents.ingestEvents(orgId, projectId, [
      browserError({ userId: RAW_USER }),
      browserError({ userId: "second-user", timestamp: new Date(Date.now() + 1000).toISOString() }),
      browserError({ userId: RAW_USER, timestamp: new Date(Date.now() + 2000).toISOString() }),
      { type: "page_view", url: "https://shop.example.com/", service: "storefront", release: RELEASE, timestamp: new Date().toISOString() },
    ]);
  }, 60_000);

  afterAll(async () => {
    await closeDatabase();
  });

  it("shows browser errors on the errors page as one group with real counts", async () => {
    const groups = await waitFor(() => errors.listGroups(orgId, projectId, range()), (found) => found.some((group) => group.count >= 3), 120);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ service: "storefront", count: 3, userCount: 2 });
  }, 150_000);

  it("resolves the minified stack and keeps release, breadcrumbs and a scrubbed user", async () => {
    const [group] = await errors.listGroups(orgId, projectId, range());
    const detail = await errors.getGroup(orgId, projectId, group!.fingerprint, range());
    const [occurrence] = detail.occurrences;
    expect(occurrence?.release).toBe(RELEASE);
    expect(occurrence?.breadcrumbs.map((crumb) => crumb.message)).toEqual(['button#pay "Pay now"']);
    expect(occurrence?.frames?.[0]).toMatchObject({ source: "src/pricing.ts", line: 1 });
    expect(occurrence?.frames?.[0]?.context?.text).toContain("item.discount");
    expect(occurrence?.stackTrace).toContain("src/pricing.ts");
  }, 60_000);

  it("never stores the raw user id, the url query or the page view as an error", async () => {
    const stored = await quickwit.search<Record<string, unknown>>(QUICKWIT_INDEXES.logs, { query: `org_id:${orgId}`, max_hits: 20 } as never);
    const text = JSON.stringify(stored);
    expect(text).not.toContain(RAW_USER);
    expect(text).not.toContain("SECRET");
    expect(text).toContain("pii:v1:");
    const view = (stored as { hits?: Array<Record<string, unknown>> }).hits?.find((hit) => hit.event_type === "page_view");
    expect(view?.level).toBe("info");
  }, 60_000);
});

