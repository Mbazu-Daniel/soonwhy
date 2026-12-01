import { db } from "../../../../common/db";
import { webhookAttempts } from "../../../../common/db/schema";
import { clipError, hostOf } from "../domain/webhook-attempts";
import type { WebhookAttemptInput } from "../domain/webhook-attempts.types";

export async function recordWebhookAttempt(input: WebhookAttemptInput): Promise<void> {
  try {
    await db.insert(webhookAttempts).values({
      orgId: input.orgId,
      projectId: input.projectId,
      channelId: input.channelId,
      urlHost: hostOf(input.url),
      eventType: input.eventType,
      statusCode: input.statusCode ?? null,
      ok: input.ok,
      durationMs: Math.max(0, Math.round(input.durationMs ?? 0)),
      error: clipError(input.error),
    });
  } catch {
    return;
  }
}
