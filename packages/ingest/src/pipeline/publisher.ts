import type { NatsService, ValidatedApiKey } from "@soonwhy/shared";
import { batchEventId } from "./batch-id";
import { chunkItemsBySize, positiveInt } from "./batcher";
import { DEFAULT_PUBLISH_BATCH_SIZE, DEFAULT_PUBLISH_MAX_BYTES } from "./constants";
import type { IngestStats } from "./stats";
import type { IngestBatch, IngestItem, IngestSignal } from "./types";

export class IngestPublisher {
  constructor(
    private readonly nats: NatsService,
    private readonly metrics: IngestStats,
  ) {}

  async publish(auth: ValidatedApiKey, signal: IngestSignal, items: IngestItem[]): Promise<void> {
    const batchSize = positiveInt(process.env.INGEST_PUBLISH_BATCH_SIZE, DEFAULT_PUBLISH_BATCH_SIZE);
    const maxBytes = positiveInt(process.env.INGEST_PUBLISH_MAX_BYTES, DEFAULT_PUBLISH_MAX_BYTES);
    const encoder = new TextEncoder();

    const chunks = chunkItemsBySize(items, batchSize, maxBytes, (item) => encoder.encode(JSON.stringify(item)));

    for (const chunk of chunks) {
      const eventId = batchEventId(
        { signal, organizationId: auth.organizationId, projectId: auth.projectId, captureSettings: auth.captureSettings },
        chunk,
      );

      const batch: IngestBatch = {
        version: 1,
        signal,
        projectId: auth.projectId,
        organizationId: auth.organizationId,
        captureSettings: auth.captureSettings,
        items: chunk,
      };

      const ack = await this.nats.publishWithAck(`ingest.${auth.projectId}.${signal}`, encoder.encode(JSON.stringify(batch)), eventId);
      if (!ack) throw new Error("NATS JetStream publish failed - no acknowledgment received");

      this.metrics.recordPublished(chunk.length);
    }
  }
}
