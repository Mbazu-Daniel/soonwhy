import Redis from "ioredis";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { QuickwitService, QUICKWIT_INDEXES, QUICKWIT_INDEX_CONFIG } from "@soonwhy/shared";
import { db } from "../../src/common/db";
import { findings, webhookAttempts } from "../../src/common/db/schema";
import { CacheService } from "../../src/common/cache/cache.service";
import { DetectionPipeline } from "../../src/modules/v1/detection/detections/application/detection.pipeline";
import { DetectorSettingsService } from "../../src/modules/v1/detection/detector-settings/application/detector-settings.service";
import { IssueLifecycleService } from "../../src/modules/v1/detection/intelligence/application/issue-lifecycle.service";
import { IssueLifecycleRepository } from "../../src/modules/v1/detection/intelligence/infrastructure/issue-lifecycle.repository";
import { FindingsService } from "../../src/modules/v1/detection/findings/application/findings.service";
import { FindingRepository } from "../../src/modules/v1/detection/findings/infrastructure/finding.repository";
import { closeDatabase, databaseTestsEnabled, resetDatabase } from "../support/test-database";
import { createOrganization, createProject } from "../support/fixtures";

const quickwitUrl = process.env.REAL_QUICKWIT_URL;
const redisUrl = process.env.REAL_REDIS_URL;

describe.skipIf(!databaseTestsEnabled || !quickwitUrl || !redisUrl)("cross-system detection on real services", () => {
  const redis = new Redis(redisUrl ?? "redis://localhost:6379", { maxRetriesPerRequest: 1 });
  let orgId = "";
  let projectId = "";
  const now = Date.now();
  const minutesAgo = (minutes: number) => new Date(now - minutes * 60_000);

  beforeAll(async () => {
    await resetDatabase();
    process.env.QUICKWIT_URL = quickwitUrl;
    const quickwit = new QuickwitService();
    for (const index of Object.values(QUICKWIT_INDEXES)) await quickwit.ensureIndex(index, QUICKWIT_INDEX_CONFIG as never);

    const organization = await createOrganization();
    const project = await createProject(organization!.id);
    orgId = organization!.id;
    projectId = project!.id;

    const metric = (service: string, name: string, minutes: number, value: number, attributes: Record<string, string>) => ({
      org_id: orgId, project_id: projectId, timestamp: minutesAgo(minutes).toISOString(), name, value, service, attributes, metricType: "gauge",
    });
    const queue = (minutes: number, waiting: number) => metric("worker", "bullmq.queue.jobs", minutes, waiting, { queue: "emails", state: "waiting" });
    await quickwit.ingest(QUICKWIT_INDEXES.metrics, [
      queue(20, 5), queue(12, 10), queue(8, 40), queue(3, 160),
      metric("api", "redis.memory.max", 14, 1000, { instance: "cache" }),
      ...[10, 6, 2].map((minutes) => metric("api", "redis.memory.used", minutes, 985, { instance: "cache" })),
      metric("api", "redis.evictions", 5, 50, { instance: "cache" }),
      metric("api", "postgres.deadlocks", 4, 2, { instance: "main" }),
    ]);

    const attempt = (minutes: number, ok: boolean) => ({
      orgId, projectId, urlHost: "hooks.example.com", eventType: "alert.triggered", ok, statusCode: ok ? 200 : 502, durationMs: 300, createdAt: minutesAgo(minutes),
    });
    await db.insert(webhookAttempts).values([
      ...Array.from({ length: 30 }, (_, i) => attempt(1 + (i % 12), i % 3 !== 0)),
      ...Array.from({ length: 30 }, (_, i) => attempt(16 + (i % 12), i !== 0)),
    ]);

    const deadline = Date.now() + 120_000;
    while (Date.now() < deadline) {
      const result = await quickwit.search<unknown>(QUICKWIT_INDEXES.metrics, { query: `org_id:${orgId}`, max_hits: 0 } as never).catch(() => undefined);
      if ((result as { num_hits?: number } | undefined)?.num_hits === 10) break;
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  }, 180_000);

  afterAll(async () => {
    redis.disconnect();
    await closeDatabase();
  });

  it("detects each signal, links them, and explains the webhook failures as a chain that starts upstream", async () => {
    const cache = new CacheService(redis);
    const detectorSettings = new DetectorSettingsService(cache);
    const pipeline = new DetectionPipeline(
      new QuickwitService(),
      cache,
      detectorSettings,
      { trackFinding: async () => undefined } as never,
      new IssueLifecycleService(new IssueLifecycleRepository()),
    );

    const settings = await detectorSettings.get(orgId);
    await pipeline.execute(orgId, projectId, minutesAgo(15), new Date(now), settings);

    const rows = await db.select().from(findings).where(eq(findings.projectId, projectId));
    const types = rows.map((row) => row.type).sort();
    expect(types).toEqual(expect.arrayContaining(["postgres_pressure", "queue_backlog", "redis_pressure", "webhook_degradation"]));

    const webhook = rows.find((row) => row.type === "webhook_degradation")!;
    expect(webhook.evidence.some((item) => item.kind === "correlation")).toBe(true);

    const chain = await new FindingsService(new FindingRepository()).causalChain(orgId, projectId, webhook.id);
    expect(chain.hops.length).toBeGreaterThanOrEqual(2);
    expect(chain.hops[chain.hops.length - 1]!.type).toBe("webhook_degradation");
    expect(["redis_pressure", "postgres_pressure", "queue_backlog"]).toContain(chain.hops[0]!.type);
  }, 120_000);
});
