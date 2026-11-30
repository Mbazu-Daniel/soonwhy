import { Injectable } from "@nestjs/common";
import { WebhookService } from "../application/webhook.service";
import { ChannelSendInput, ChannelSendResult } from "./base.channel";

@Injectable()
export class WebhookChannel {
  constructor(private readonly webhook: WebhookService) {}

  async send(
    input: ChannelSendInput & {
      url: string;
      secret?: string;
      eventType?: string;
    },
  ): Promise<ChannelSendResult> {
    try {
      const result = await this.webhook.deliver({
        url: input.url,
        secret: input.secret,
        payload: {
          subject: input.subject,
          body: input.body,
          htmlBody: input.htmlBody,
          metadata: input.metadata,
          to: input.to,
        },
        eventType: input.eventType ?? "alert.triggered",
      });

      const timing = {
        ...(result.statusCode !== undefined ? { statusCode: result.statusCode } : {}),
        ...(result.durationMs !== undefined ? { durationMs: result.durationMs } : {}),
      };
      if (!result.ok) {
        return { ok: false, error: result.error, ...timing };
      }

      return { ok: true, ...timing };
    } catch (error) {
      const err = error as {
        message?: string;
        response?: { data?: { error?: string } };
      };
      return {
        ok: false,
        error:
          err.response?.data?.error || err.message || "Webhook send failed",
      };
    }
  }
}
