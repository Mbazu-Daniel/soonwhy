import { and, desc, eq, gte, lt, sql } from "drizzle-orm";
import { db } from "../../../../common/db";
import { webhookAttempts } from "../../../../common/db/schema";
import { successRate, toNumber } from "../domain/webhook-attempts";
import { RECENT_FAILURE_LIMIT } from "../domain/webhook-attempts.constants";
import type { WebhookEndpointHealth, WebhookRecentFailure, WebhookWindowStats } from "../domain/webhook-attempts.types";

export async function webhookHealth(
  orgId: string,
  projectId: string,
  since: Date,
): Promise<{ endpoints: WebhookEndpointHealth[]; recentFailures: WebhookRecentFailure[] }> {
  const scope = and(
    eq(webhookAttempts.orgId, orgId),
    eq(webhookAttempts.projectId, projectId),
    gte(webhookAttempts.createdAt, since),
  );

  const [rows, failures] = await Promise.all([
    db
      .select({
        channelId: webhookAttempts.channelId,
        urlHost: webhookAttempts.urlHost,
        attempts: sql<number>`count(*)::int`,
        succeeded: sql<number>`count(*) filter (where ${webhookAttempts.ok})::int`,
        p50: sql<number>`coalesce(percentile_cont(0.5) within group (order by ${webhookAttempts.durationMs}), 0)`,
        p95: sql<number>`coalesce(percentile_cont(0.95) within group (order by ${webhookAttempts.durationMs}), 0)`,
        lastFailureAt: sql<Date | null>`max(${webhookAttempts.createdAt}) filter (where not ${webhookAttempts.ok})`,
      })
      .from(webhookAttempts)
      .where(scope)
      .groupBy(webhookAttempts.channelId, webhookAttempts.urlHost),
    db
      .select()
      .from(webhookAttempts)
      .where(and(scope, eq(webhookAttempts.ok, false)))
      .orderBy(desc(webhookAttempts.createdAt))
      .limit(RECENT_FAILURE_LIMIT),
  ]);

  return {
    endpoints: rows.map((row) => {
      const attempts = toNumber(row.attempts);
      const succeeded = toNumber(row.succeeded);
      return {
        channelId: row.channelId,
        urlHost: row.urlHost,
        attempts,
        succeeded,
        failed: attempts - succeeded,
        successRate: successRate(attempts, succeeded),
        p50Ms: Math.round(toNumber(row.p50)),
        p95Ms: Math.round(toNumber(row.p95)),
        lastFailureAt: row.lastFailureAt ? new Date(row.lastFailureAt).toISOString() : null,
      };
    }),
    recentFailures: failures.map((row) => ({
      createdAt: row.createdAt.toISOString(),
      channelId: row.channelId,
      urlHost: row.urlHost,
      eventType: row.eventType,
      statusCode: row.statusCode,
      durationMs: row.durationMs,
      error: row.error,
    })),
  };
}

export async function webhookWindowStats(
  orgId: string,
  projectId: string,
  from: Date,
  to: Date,
): Promise<WebhookWindowStats[]> {
  const rows = await db
    .select({
      channelId: webhookAttempts.channelId,
      urlHost: webhookAttempts.urlHost,
      attempts: sql<number>`count(*)::int`,
      failed: sql<number>`count(*) filter (where not ${webhookAttempts.ok})::int`,
      p95: sql<number>`coalesce(percentile_cont(0.95) within group (order by ${webhookAttempts.durationMs}), 0)`,
    })
    .from(webhookAttempts)
    .where(and(
      eq(webhookAttempts.orgId, orgId),
      eq(webhookAttempts.projectId, projectId),
      gte(webhookAttempts.createdAt, from),
      lt(webhookAttempts.createdAt, to),
    ))
    .groupBy(webhookAttempts.channelId, webhookAttempts.urlHost);

  return rows.map((row) => ({
    channelId: row.channelId,
    urlHost: row.urlHost,
    attempts: toNumber(row.attempts),
    failed: toNumber(row.failed),
    p95Ms: Math.round(toNumber(row.p95)),
  }));
}
