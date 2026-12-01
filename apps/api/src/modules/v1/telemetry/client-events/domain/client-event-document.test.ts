import { beforeAll, describe, expect, it } from "vitest";
import { ERROR_LOG_LEVELS } from "../../../detection/errors/domain/error.constants";
import { errorFingerprint } from "../../../detection/errors/domain/error-fingerprint";
import { groupErrorLogs, occurrencesOf } from "../../../detection/errors/domain/error-groups";
import type { ErrorLogSource } from "../../../detection/errors/domain/error.types";
import { sanitizeClientEvent } from "./client-event-privacy";
import { toLogDocument } from "./client-event-document";
import type { ClientEventInput } from "./dto";

beforeAll(() => {
  process.env.SOONWHY_PII_ENCRYPTION_KEY = "0".repeat(64);
});

const NOW = "2026-11-14T10:00:00.000Z";
const STACK = "TypeError: x\n    at a (https://cdn.example.com/assets/main.js:1:39)";

const build = (event: Partial<ClientEventInput> = {}) =>
  toLogDocument("org-1", "project-1", sanitizeClientEvent({ type: "error", message: "boom", stack: STACK, ...event }), NOW);

describe("toLogDocument", () => {
  it("writes the field names every log reader uses", () => {
    const doc = build({ service: "web", environment: "production", release: "1.4.0+20261114123456", traceId: "t1", spanId: "s1" });
    expect(doc).toMatchObject({
      org_id: "org-1",
      project_id: "project-1",
      service: "web",
      serviceVersion: "1.4.0+20261114123456",
      environment: "production",
      traceId: "t1",
      spanId: "s1",
      level: "error",
      message: "boom",
      timestamp: NOW,
    });
    expect(String(doc.stackTrace)).toContain("main.js:1:39");
    expect(typeof doc.id).toBe("string");
    expect(String(doc.eventId)).toMatch(/^1:/);
  });

  it("defaults the service to browser and keeps the release out of the PII scrubber", () => {
    const doc = build({ release: "1.4.0+20261114123456" });
    expect(doc.service).toBe("browser");
    expect(doc.serviceVersion).toBe("1.4.0+20261114123456");
  });

  it.each([
    [{ type: "error", severity: "critical" as const }, "fatal"],
    [{ type: "unhandled_rejection", severity: "high" as const }, "error"],
    [{ type: "console_error" }, "error"],
    [{ type: "error", severity: "low" as const }, "warn"],
    [{ type: "page_view" }, "info"],
    [{ type: "click", severity: "critical" as const }, "info"],
  ])("maps %j to the %s level", (event, level) => {
    expect(build(event).level).toBe(level);
  });

  it("gives equal events equal ids and different events different ids", () => {
    expect(build().eventId).toBe(build().eventId);
    expect(build({ message: "other" }).eventId).not.toBe(build().eventId);
  });
});

describe("a client event read back by the errors page", () => {
  const read = (doc: Record<string, unknown>) => doc as unknown as ErrorLogSource;

  it("uses a level the errors query asks for", () => {
    expect(ERROR_LOG_LEVELS).toContain(String(build().level));
  });

  it("becomes an error group with its release, user count and breadcrumbs", () => {
    const docs = [
      build({ release: "1.4.0", userId: "u1", breadcrumbs: [{ type: "click", message: "pay" }] }),
      build({ release: "1.4.0", userId: "u2" }),
      build({ release: "1.4.0", userId: "u1" }),
    ].map(read);
    const groups = groupErrorLogs(docs);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ count: 3, userCount: 2, service: "browser" });
    const occurrences = occurrencesOf(docs, errorFingerprint(docs[0]!), 10);
    expect(occurrences.every((occurrence) => occurrence.release === "1.4.0")).toBe(true);
    expect(occurrences.some((occurrence) => occurrence.breadcrumbs[0]?.message === "pay")).toBe(true);
    expect(occurrences[0]!.stackTrace).toContain("main.js:1:39");
  });

  it("keeps the raw user id out of the stored document", () => {
    const doc = build({ userId: "jane@example.com" });
    expect(JSON.stringify(doc)).not.toContain("jane@example.com");
  });
});
