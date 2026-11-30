import { Injectable } from "@nestjs/common";
import { and, eq, isNull, lt, or } from "drizzle-orm";
import { db } from "../../../../common/db";
import { alertRules, notificationChannels, notificationLogs, incidentTimelineEvents, type AlertRuleSeverity } from "../../../../common/db/schema";
import { EmailChannel } from "../channels/email.channel";
import { SlackChannel } from "../channels/slack.channel";
import { WebhookChannel } from "../channels/webhook.channel";
import { recordWebhookAttempt } from "../channels/record-webhook-attempt";
import type { DispatchInput, DispatchResult } from "./notification-dispatcher.types";

type ChannelInput = {
  to: string[];
  subject: string;
  body: string;
  htmlBody?: string;
  metadata?: Record<string, string>;
  url?: string;
  secret?: string;
  eventType?: string;
  botToken?: string;
  channelId?: string;
};

type DeliveryLog = {
  orgId: string;
  projectId: string;
  channel: ChannelRecord;
  incidentId: string | undefined;
  alertRuleId: string | undefined;
  result: { ok: boolean; providerMessageId?: string; error?: string };
  payload: Record<string, string>;
  idempotencyKey?: string;
};

type ChannelRecord = typeof notificationChannels.$inferSelect;

@Injectable()
export class NotificationDispatcher {
  constructor(
    private readonly emailChannel: EmailChannel,
    private readonly slackChannel: SlackChannel,
    private readonly webhookChannel: WebhookChannel,
  ) {}

  async dispatchAlert(input: DispatchInput): Promise<DispatchResult> {
    const { orgId, projectId, incidentId, severity, title, body, htmlBody, metadata } = input;

    const rules = await db
      .select()
      .from(alertRules)
      .where(
        and(
          eq(alertRules.orgId, orgId),
          eq(alertRules.projectId, projectId),
          eq(alertRules.status, "active"),
        ),
      );

    const severityRank = rank(severity);
    const applicableRules = rules.filter(
      (rule) => rank(rule.minSeverity) <= severityRank,
    );

    const results: { channelId: string; channelType: string; ok: boolean; error?: string }[] = [];
    let sent = 0;
    let failed = 0;

    const channelIds = new Set<string>();
    for (const rule of applicableRules) {
      for (const cid of rule.channelIds ?? []) channelIds.add(cid);
    }

    if (channelIds.size === 0) {
      return { sent: 0, failed: 0, results: [] };
    }

    const channels = await db
      .select()
      .from(notificationChannels)
      .where(
        and(
          eq(notificationChannels.orgId, orgId),
          eq(notificationChannels.projectId, projectId),
          eq(notificationChannels.isActive, true),
        ),
      );

    const channelMap = new Map<string, ChannelRecord>();
    for (const ch of channels) channelMap.set(ch.id, ch);

    for (const channelId of channelIds) {
      const channel = channelMap.get(channelId);
      if (!channel) continue;

      const ruleId = ruleForChannel(applicableRules, channelId);

      const idempotencyKey = `${incidentId}:${channelId}`;

      let result;

      const [existing] = await db
        .select({ id: notificationLogs.id, status: notificationLogs.status })
        .from(notificationLogs)
        .where(eq(notificationLogs.idempotencyKey, idempotencyKey))
        .limit(1);

      if (existing) {
        result = { ok: existing.status === "sent", error: existing.status === "sent" ? undefined : "duplicate dispatch blocked" };
      } else {
        try {
          result = await this.sendToChannel(channel, {
            to: channel.recipientEmails ?? [],
            subject: title,
            body,
            htmlBody,
            metadata: { incidentId, severity, ...metadata },
            ...(channel.type === "webhook"
              ? {
                  url: channel.webhookUrl!,
                  secret: channel.webhookSecret ?? undefined,
                  eventType: "alert.triggered",
                  eventId: idempotencyKey,
                }
              : {}),
            ...(channel.type === "slack"
              ? {
                  botToken: channel.slackAccessToken ?? undefined,
                  channelId:
                    channel.slackChannelId || channel.slackUserId || undefined,
                }
              : {}),
          });
        } catch (error) {
          result = { ok: false, error: error instanceof Error ? error.message : String(error) };
        }

        await this.logDeliveryWithOutbox({
          orgId,
          projectId,
          channel,
          incidentId,
          alertRuleId: ruleId,
          result,
          payload: {
            subject: title,
            body,
            htmlBody: htmlBody ?? "",
            ...metadata,
          },
          idempotencyKey,
        });
      }

      if (result.ok) sent++;
      else failed++;

      results.push({ channelId, channelType: channel.type, ...result });
    }

    await this.createTimelineEvent(
      orgId,
      projectId,
      incidentId,
      "notification_sent",
      "Soonwhy",
      `Alert dispatched to ${results.length} channel(s)`,
    );

    return { sent, failed, results };
  }

  async createTimelineEvent(
    orgId: string,
    projectId: string,
    incidentId: string,
    type:
      | "created"
      | "updated"
      | "resolved"
      | "reopened"
      | "assigned"
      | "unassigned"
      | "comment"
      | "notification_sent"
      | "severity_changed",
    actorName: string,
    message: string,
    metadata?: Record<string, string>,
  ) {
    await db.insert(incidentTimelineEvents).values({
      orgId,
      projectId,
      incidentId,
      type,
      actorName,
      message,
      metadata: metadata ?? null,
    });
  }
  async retryFailedNotifications(): Promise<{ processed: number; succeeded: number; permanentlyFailed: number }> {
    const now = new Date();
    const MAX_ATTEMPTS = 10;
    const LEASE_MS = 5 * 60_000;

    const toRetry = await db
      .select()
      .from(notificationLogs)
      .where(
        and(
          eq(notificationLogs.status, "failed"),
          isNull(notificationLogs.permanentFailure),
          or(
            isNull(notificationLogs.nextAttemptAt),
            lt(notificationLogs.nextAttemptAt, now),
          ),
          or(
            isNull(notificationLogs.leasedUntil),
            lt(notificationLogs.leasedUntil, now),
          ),
        ),
      )
      .limit(100);

    let processed = 0;
    let succeeded = 0;
    let permanentlyFailed = 0;

    for (const log of toRetry) {
      const claimed = await db
        .update(notificationLogs)
        .set({
          leasedUntil: new Date(Date.now() + LEASE_MS),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(notificationLogs.id, log.id),
            or(
              isNull(notificationLogs.leasedUntil),
              lt(notificationLogs.leasedUntil, now),
            ),
          ),
        )
        .returning({ id: notificationLogs.id });

      if (claimed.length === 0) continue;

      processed++;
      const attempts = parseInt(log.attempts ?? "0", 10);

      if (attempts >= MAX_ATTEMPTS) {
        await db
          .update(notificationLogs)
          .set({
            status: "failed",
            permanentFailure: `Max retry attempts (${MAX_ATTEMPTS}) exceeded`,
            leasedUntil: null,
            nextAttemptAt: null,
            updatedAt: now,
          })
          .where(
            and(
              eq(notificationLogs.id, log.id),
              eq(notificationLogs.status, "failed"),
              isNull(notificationLogs.permanentFailure),
            ),
          );
        permanentlyFailed++;
        continue;
      }

      const [channel] = await db
        .select()
        .from(notificationChannels)
        .where(eq(notificationChannels.id, log.channelId!))
        .limit(1);

      if (!channel) {
        await db
          .update(notificationLogs)
          .set({
            status: "failed",
            permanentFailure: "Channel not found",
            leasedUntil: null,
            nextAttemptAt: null,
            updatedAt: now,
          })
          .where(
            and(
              eq(notificationLogs.id, log.id),
              eq(notificationLogs.status, "failed"),
              isNull(notificationLogs.permanentFailure),
            ),
          );
        permanentlyFailed++;
        continue;
      }

      const result = await this.sendStored(log, channel, "alert.retry");

      const newAttempts = attempts + 1;
      const nextAttemptAt = result.ok
        ? null
        : new Date(Date.now() + Math.pow(2, newAttempts) * 60000);

      await db
        .update(notificationLogs)
        .set({
          status: result.ok ? "sent" : "failed",
          attempts: String(newAttempts),
          lastAttemptAt: now,
          nextAttemptAt,
          leasedUntil: null,
          providerMessageId: result.providerMessageId ?? log.providerMessageId,
          error: result.ok ? null : (result.error ?? null),
          permanentFailure: null,
          updatedAt: now,
        })
        .where(
          and(
            eq(notificationLogs.id, log.id),
            eq(notificationLogs.status, "failed"),
            isNull(notificationLogs.permanentFailure),
          ),
        );

      if (result.ok) succeeded++;
    }

    return { processed, succeeded, permanentlyFailed };
  }

  private sendStored(
    log: typeof notificationLogs.$inferSelect,
    channel: ChannelRecord,
    eventType: string,
  ) {
    const payload =
      log.payload && typeof log.payload === "object" && !Array.isArray(log.payload)
        ? (log.payload as Record<string, unknown>)
        : undefined;

    const metadataValue = payload?.metadata;
    const metadata: Record<string, string> =
      metadataValue &&
      typeof metadataValue === "object" &&
      !Array.isArray(metadataValue)
        ? Object.fromEntries(
            Object.entries(metadataValue).map(([key, value]) => [key, String(value)]),
          )
        : {};

    return this.sendToChannel(channel, {
      to: channel.recipientEmails ?? [],
      subject:
        typeof payload?.subject === "string" && payload.subject.length > 0
          ? payload.subject
          : "Retry Notification",
      body: typeof payload?.body === "string" ? payload.body : "",
      htmlBody:
        typeof payload?.htmlBody === "string" ? payload.htmlBody : undefined,
      metadata,
      ...(channel.type === "webhook"
        ? {
            url: channel.webhookUrl!,
            secret: channel.webhookSecret ?? undefined,
            eventType,
          }
        : {}),
      ...(channel.type === "slack"
        ? {
            botToken: channel.slackAccessToken ?? undefined,
            channelId: channel.slackChannelId || channel.slackUserId || undefined,
          }
        : {}),
    });
  }

  async replayNotification(
    orgId: string,
    projectId: string,
    logId: string,
  ): Promise<{ status: "not_found" | "no_channel" | "sent" | "failed"; error?: string }> {
    const [log] = await db
      .select()
      .from(notificationLogs)
      .where(and(eq(notificationLogs.id, logId), eq(notificationLogs.orgId, orgId), eq(notificationLogs.projectId, projectId)))
      .limit(1);
    if (!log) return { status: "not_found" };
    if (!log.channelId) return { status: "no_channel" };

    const [channel] = await db
      .select()
      .from(notificationChannels)
      .where(and(
        eq(notificationChannels.id, log.channelId),
        eq(notificationChannels.orgId, orgId),
        eq(notificationChannels.projectId, projectId),
      ))
      .limit(1);
    if (!channel) return { status: "no_channel" };

    const result = await this.sendStored(log, channel, "alert.replay");
    const now = new Date();
    await db
      .update(notificationLogs)
      .set({
        status: result.ok ? "sent" : "failed",
        attempts: String(parseInt(log.attempts ?? "0", 10) + 1),
        lastAttemptAt: now,
        nextAttemptAt: null,
        leasedUntil: null,
        providerMessageId: result.providerMessageId ?? log.providerMessageId,
        error: result.ok ? null : (result.error ?? null),
        permanentFailure: result.ok ? null : log.permanentFailure,
        updatedAt: now,
      })
      .where(and(eq(notificationLogs.id, log.id), eq(notificationLogs.orgId, orgId)));

    return result.ok ? { status: "sent" } : { status: "failed", ...(result.error ? { error: result.error } : {}) };
  }

  private async logDeliveryWithOutbox(log: DeliveryLog & { idempotencyKey?: string }): Promise<void> {
    const { orgId, projectId, channel, incidentId, alertRuleId, result, payload, idempotencyKey } = log;

    const status = result.ok ? "sent" : "failed";
    const attempts = "1";
    const lastAttemptAt = new Date();
    const nextAttemptAt = result.ok ? null : new Date(Date.now() + Math.pow(2, 1) * 60000);

    const finalIdempotencyKey = idempotencyKey ?? `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;

    await db.insert(notificationLogs).values({
      orgId,
      projectId,
      channelId: channel.id,
      channelType: channel.type,
      incidentId,
      alertRuleId,
      status,
      providerMessageId: result.providerMessageId ?? null,
      error: result.ok ? null : (result.error ?? null),
      payload,
      idempotencyKey: finalIdempotencyKey,
      attempts,
      lastAttemptAt,
      nextAttemptAt,
      leasedUntil: null,
      permanentFailure: null,
    });
  }

  private async sendToChannel(
    channel: ChannelRecord,
    input: ChannelInput,
  ) {
    if (channel.type === "email") {
      return this.emailChannel.send({
        to: input.to,
        subject: input.subject,
        body: input.body,
        htmlBody: input.htmlBody,
        metadata: input.metadata,
      });
    }

    if (channel.type === "slack") {
      return this.slackChannel.sendTo(input.botToken!, input.channelId!, {
        to: input.to,
        subject: input.subject,
        body: input.body,
        htmlBody: input.htmlBody,
        metadata: input.metadata,
      });
    }

    if (channel.type === "webhook") {
      const result = await this.webhookChannel.send({
        ...input,
        url: input.url!,
        secret: input.secret,
        eventType: input.eventType,
        to: input.to,
        subject: input.subject,
        body: input.body,
        htmlBody: input.htmlBody,
        metadata: input.metadata,
      });
      await recordWebhookAttempt({
        orgId: channel.orgId,
        projectId: channel.projectId,
        channelId: channel.id,
        url: input.url!,
        eventType: input.eventType ?? "alert.triggered",
        ok: result.ok,
        ...(result.statusCode !== undefined ? { statusCode: result.statusCode } : {}),
        ...(result.durationMs !== undefined ? { durationMs: result.durationMs } : {}),
        ...(result.error ? { error: result.error } : {}),
      });
      return result;
    }

    return { ok: false, error: `Unsupported channel type: ${channel.type}` };
  }

}

function rank(severity: AlertRuleSeverity): number {
  switch (severity) {
    case "critical":
      return 4;
    case "high":
      return 3;
    case "medium":
      return 2;
    case "low":
      return 1;
    default:
      return 0;
  }
}

function ruleForChannel(rules: { channelIds: string[] | null; id: string }[], channelId: string): string | undefined {
  for (const rule of rules) {
    if (rule.channelIds && rule.channelIds.includes(channelId)) return rule.id;
  }
  return undefined;
}
