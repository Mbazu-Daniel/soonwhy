import { Injectable } from "@nestjs/common";
import { createHmac, timingSafeEqual } from "crypto";
import { OutboundHttpService } from "../../../../common/resilience/outbound-http.service";
import { OutboundHttpError } from "../../../../common/resilience/outbound-http.errors";
import type { WebhookDeliveryInput, WebhookDeliveryResult } from "../domain/webhook.service.types";

const SIGNATURE_TOLERANCE_MS = 5 * 60 * 1000;

@Injectable()
export class WebhookService {
  constructor(private readonly http: OutboundHttpService) {}

  async deliver(input: WebhookDeliveryInput): Promise<WebhookDeliveryResult> {
    const body = JSON.stringify(input.payload);
    const timestamp = Date.now().toString();
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "X-Soonwhy-Event": input.eventType,
      "X-Soonwhy-Timestamp": timestamp,
    };
    if (input.eventId) {
      headers["X-Soonwhy-Event-Id"] = input.eventId;
    }

    if (input.secret) {
      const signature = createHmac("sha256", input.secret)
        .update(`${timestamp}.${body}`)
        .digest("hex");
      headers["X-Soonwhy-Signature"] = `sha256=${signature}`;
    }

    const startedAt = Date.now();
    try {
      const res = await this.http.request({
        url: input.url,
        preset: "webhook",
        publicOnly: true,
        source: "WebhookService.deliver",
        init: {
          method: "POST",
          headers,
          body,
        },
      });

      return {
        ok: res.ok,
        statusCode: res.status,
        durationMs: Date.now() - startedAt,
      };
    } catch (error) {
      return {
        ok: false,
        statusCode:
          error instanceof OutboundHttpError ? error.statusCode : undefined,
        durationMs: Date.now() - startedAt,
        error: (error as { message?: string }).message,
      };
    }
  }

  verifySignature(
    secret: string,
    body: string | Buffer,
    signature: string,
    timestamp: string,
    now = Date.now(),
    toleranceMs = SIGNATURE_TOLERANCE_MS,
  ): boolean {
    const sentAt = Number(timestamp);
    if (!Number.isFinite(sentAt) || Math.abs(now - sentAt) > toleranceMs) return false;
    const expected = createHmac("sha256", secret)
      .update(`${timestamp}.`)
      .update(body)
      .digest("hex");
    const expectedSig = Buffer.from(`sha256=${expected}`);
    const actualSig = Buffer.from(signature);
    return expectedSig.length === actualSig.length && timingSafeEqual(expectedSig, actualSig);
  }
}
