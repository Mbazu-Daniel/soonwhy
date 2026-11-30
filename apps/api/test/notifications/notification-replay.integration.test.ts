import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "../../src/common/db";
import { notificationChannels, notificationLogs } from "../../src/common/db/schema";
import { NotificationDispatcher } from "../../src/modules/v1/notifications/domain/notification-dispatcher";
import { closeDatabase, databaseTestsEnabled, resetDatabase } from "../support/test-database";
import { createOrganization, createProject } from "../support/fixtures";

describe.skipIf(!databaseTestsEnabled)("notification replay", () => {
  beforeEach(resetDatabase);
  afterAll(closeDatabase);

  const webhookChannel = { send: vi.fn() };
  const dispatcher = new NotificationDispatcher({} as never, {} as never, webhookChannel as never);

  async function setup(logOverrides: Partial<typeof notificationLogs.$inferInsert> = {}) {
    const organization = await createOrganization();
    const project = await createProject(organization!.id);
    const [channel] = await db
      .insert(notificationChannels)
      .values({ orgId: organization!.id, projectId: project!.id, name: "ops", type: "webhook", webhookUrl: "https://hooks.example.com/x" })
      .returning();
    const [log] = await db
      .insert(notificationLogs)
      .values({
        orgId: organization!.id,
        projectId: project!.id,
        channelId: channel!.id,
        channelType: "webhook",
        status: "failed",
        error: "timeout",
        attempts: "3",
        permanentFailure: "Max retry attempts (10) exceeded",
        payload: { subject: "Checkout is slow", body: "p95 3s" },
        idempotencyKey: `key-${Math.random()}`,
        ...logOverrides,
      })
      .returning();
    return { orgId: organization!.id, projectId: project!.id, logId: log!.id };
  }

  beforeEach(() => webhookChannel.send.mockReset());

  it("re-sends the stored payload and marks a failed log as sent, even after it gave up", async () => {
    const scope = await setup();
    webhookChannel.send.mockResolvedValue({ ok: true });

    const outcome = await dispatcher.replayNotification(scope.orgId, scope.projectId, scope.logId);

    expect(outcome).toEqual({ status: "sent" });
    expect(webhookChannel.send).toHaveBeenCalledWith(expect.objectContaining({ subject: "Checkout is slow", eventType: "alert.replay" }));
    const [row] = await db.select().from(notificationLogs).where(eq(notificationLogs.id, scope.logId));
    expect(row).toMatchObject({ status: "sent", attempts: "4", error: null, permanentFailure: null });
  });

  it("keeps the log failed and records the error when the replay fails", async () => {
    const scope = await setup();
    webhookChannel.send.mockResolvedValue({ ok: false, error: "HTTP 502" });

    const outcome = await dispatcher.replayNotification(scope.orgId, scope.projectId, scope.logId);

    expect(outcome).toEqual({ status: "failed", error: "HTTP 502" });
    const [row] = await db.select().from(notificationLogs).where(eq(notificationLogs.id, scope.logId));
    expect(row).toMatchObject({ status: "failed", attempts: "4", error: "HTTP 502" });
  });

  it("cannot replay another organization's notification", async () => {
    const scope = await setup();
    const other = await createOrganization();
    const otherProject = await createProject(other!.id);

    expect(await dispatcher.replayNotification(other!.id, otherProject!.id, scope.logId)).toEqual({ status: "not_found" });
    expect(webhookChannel.send).not.toHaveBeenCalled();
  });

  it("reports a deleted channel instead of sending", async () => {
    const scope = await setup({ channelId: null });

    expect(await dispatcher.replayNotification(scope.orgId, scope.projectId, scope.logId)).toEqual({ status: "no_channel" });
    expect(webhookChannel.send).not.toHaveBeenCalled();
  });
});
