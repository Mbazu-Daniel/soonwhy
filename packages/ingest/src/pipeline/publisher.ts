import type { NatsService, ValidatedApiKey } from "@soonwhy/shared";
import { batchEventId } from "./batch-id";
import { chunkItemsBySize, positiveInt } from "./batcher";
import { DEFAULT_PUBLISH_BATCH_SIZE, DEFAULT_PUBLISH_CONCURRENCY, DEFAULT_PUBLISH_MAX_BYTES } from "./constants";
import type { IngestStats } from "./stats";
import type { IngestItem, IngestSignal } from "./types";

export class IngestPublisher {
  constructor(
    private readonly nats: NatsService,
    private readonly metrics: IngestStats,
  ) {}

  async publish(auth: ValidatedApiKey, signal: IngestSignal, items: IngestItem[]): Promise<void> {
    const batchSize = positiveInt(process.env.INGEST_PUBLISH_BATCH_SIZE, DEFAULT_PUBLISH_BATCH_SIZE);
    const maxBytes = positiveInt(process.env.INGEST_PUBLISH_MAX_BYTES, DEFAULT_PUBLISH_MAX_BYTES);
    const publishConcurrency = positiveInt(process.env.INGEST_PUBLISH_CONCURRENCY, DEFAULT_PUBLISH_CONCURRENCY);
    const encoder = new TextEncoder();

    const serialized = items.map((item) => ({ item, json: JSON.stringify(item) }));
    const chunks = chunkItemsBySize(serialized, batchSize, maxBytes, (entry) => encoder.encode(entry.json));

    let nextChunk = 0;
    const publishNext = async (): Promise<void> => {
      while (nextChunk < chunks.length) {
        const chunk = chunks[nextChunk++];
        if (!chunk) return;
      const chunkItems = chunk.map((entry) => entry.item);
      const eventId = batchEventId(
        { signal, organizationId: auth.organizationId, projectId: auth.projectId, captureSettings: auth.captureSettings },
        chunkItems,
      );

      const batchPrefix = JSON.stringify({
        version: 1,
        signal,
        projectId: auth.projectId,
        organizationId: auth.organizationId,
        ...(auth.captureSettings ? { captureSettings: auth.captureSettings } : {}),
      }).slice(0, -1);
      const payload = `${batchPrefix},"items":[${chunk.map((entry) => entry.json).join(",")}]}`;

      const ack = await this.nats.publishWithAck(`ingest.${auth.projectId}.${signal}`, encoder.encode(payload), eventId);
      if (!ack) throw new Error("NATS JetStream publish failed - no acknowledgment received");

      this.metrics.recordPublished(chunk.length);
      }
    };

    await Promise.all(Array.from({ length: Math.min(publishConcurrency, chunks.length) }, () => publishNext()));
  }
}
