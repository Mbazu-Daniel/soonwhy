import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "../../src/common/db";
import { notificationChannels } from "../../src/common/db/schema";
import { webhookHealth } from "../../src/modules/v1/notifications/application/webhook-attempts";
import { recordWebhookAttempt } from "../../src/modules/v1/notifications/channels/record-webhook-attempt";
import { closeDatabase, databaseTestsEnabled, resetDatabase } from "../support/test-database";
import { createOrganization, createProject } from "../support/fixtures";

describe.skipIf(!databaseTestsEnabled)("webhook attempts", () => {
  beforeEach(resetDatabase);
  afterAll(closeDatabase);

  async function setup() {
    const organization = await createOrganization();
    const project = await createProject(organization!.id);
    const [channel] = await db
      .insert(notificationChannels)
      .values({ orgId: organization!.id, projectId: project!.id, name: "ops", type: "webhook", webhookUrl: "https://hooks.example.com/x" })
      .returning();
    return { orgId: organization!.id, projectId: project!.id, channelId: channel!.id };
  }

  const base = { url: "https://hooks.example.com/secret?token=abc", eventType: "alert.triggered" };
  const since = () => new Date(Date.now() - 3_600_000);

  it("summarizes success rate, latency percentiles and recent failures per endpoint", async () => {
    const scope = await setup();
    for (const durationMs of [100, 200, 300]) {
      await recordWebhookAttempt({ ...scope, ...base, ok: true, statusCode: 200, durationMs });
    }
    await recordWebhookAttempt({ ...scope, ...base, ok: false, statusCode: 502, durationMs: 900, error: "bad gateway" });

    const health = await webhookHealth(scope.orgId, scope.projectId, since());

    expect(health.endpoints).toHaveLength(1);
    expect(health.endpoints[0]).toMatchObject({
      urlHost: "hooks.example.com",
      attempts: 4,
      succeeded: 3,
      failed: 1,
      successRate: 0.75,
    });
    expect(health.endpoints[0]!.p95Ms).toBeGreaterThan(health.endpoints[0]!.p50Ms);
    expect(health.endpoints[0]!.lastFailureAt).not.toBeNull();
    expect(health.recentFailures).toEqual([expect.objectContaining({ statusCode: 502, error: "bad gateway" })]);
    expect(JSON.stringify(health)).not.toContain("secret");
  });

  it("never shows one organization's attempts to another", async () => {
    const first = await setup();
    const second = await setup();
    await recordWebhookAttempt({ ...first, ...base, ok: false, statusCode: 500, durationMs: 50, error: "boom" });

    const asOther = await webhookHealth(second.orgId, second.projectId, since());
    const crossed = await webhookHealth(second.orgId, first.projectId, since());

    expect(asOther.endpoints).toEqual([]);
    expect(crossed.endpoints).toEqual([]);
    expect(crossed.recentFailures).toEqual([]);
  });

  it("ignores attempts older than the requested window", async () => {
    const scope = await setup();
    await recordWebhookAttempt({ ...scope, ...base, ok: true, statusCode: 200, durationMs: 10 });

    const health = await webhookHealth(scope.orgId, scope.projectId, new Date(Date.now() + 60_000));

    expect(health.endpoints).toEqual([]);
  });
});
