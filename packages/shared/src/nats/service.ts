import { Injectable, OnModuleInit, OnModuleDestroy, Logger } from "@nestjs/common";
import { connect, headers, NatsConnection, JetStreamClient, RetentionPolicy, AckPolicy, DeliverPolicy, StorageType } from "nats";
import { requiredEnvInProduction } from "../env";
import { isNatsNotFound, NATS_DEFAULT_MAX_AGE_NS, positiveNumberFromEnv, resolveDuplicateWindowNs } from "./stream-config";
import { consumeConcurrently } from "./consume-concurrently";
import type { NatsMessageHandler, NatsSubscriptionSnapshot, NatsConsumerSnapshot } from "./service.types";

@Injectable()
export class NatsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NatsService.name);
  private connection: NatsConnection | undefined;
  private jetstream: JetStreamClient | undefined;
  private readonly subscriptions = new Map<string, NatsSubscriptionSnapshot>();
  private readonly required: boolean;
  private readonly config = {
    url: requiredEnvInProduction("NATS_URL", "nats://localhost:4222"),
    streamName: process.env.NATS_STREAM_NAME ?? "TELEMETRY",
    maxBytes: positiveNumberFromEnv(process.env.NATS_MAX_BYTES, 1024 * 1024 * 1024),
    maxAgeNs: positiveNumberFromEnv(process.env.NATS_MAX_AGE_NS, NATS_DEFAULT_MAX_AGE_NS),
    duplicateWindowNs: resolveDuplicateWindowNs(
      process.env.NATS_DUPLICATE_WINDOW_NS,
      positiveNumberFromEnv(process.env.NATS_MAX_AGE_NS, NATS_DEFAULT_MAX_AGE_NS),
    ),
    maxAckPending: positiveNumberFromEnv(process.env.NATS_MAX_ACK_PENDING, 1000),
    ackWaitNs: positiveNumberFromEnv(process.env.NATS_ACK_WAIT_NS, 120 * 1_000_000_000),
    publishTimeoutMs: positiveNumberFromEnv(process.env.NATS_PUBLISH_TIMEOUT_MS, 5000),
  };

  constructor() {
    this.required = false;
  }

  async onModuleInit() {
    const maxAttempts = Number(process.env.NATS_CONNECT_ATTEMPTS ?? 10);
    let lastError: Error | undefined;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        this.connection = await connect({
          servers: this.config.url,
          maxReconnectAttempts: -1,
          reconnectTimeWait: 2000,
        });
        this.jetstream = this.connection.jetstream();
        await this.ensureStream();
        this.attachLifecycleHandlers();
        return;
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
        this.connection = undefined;
        this.jetstream = undefined;
        if (attempt < maxAttempts)
          await this.sleep(Math.min(1000 * attempt, 5000));
      }
    }
    if (!this.required) {
      this.logger.warn(
        "NATS unavailable; detection telemetry publishing is disabled until the next successful connection",
      );
      return;
    }
    throw lastError ?? new Error("NATS connection failed");
  }

  async onModuleDestroy() {
    for (const state of this.subscriptions.values()) state.active = false;
    this.subscriptions.clear();
    if (this.connection) {
      await this.connection.drain();
      this.connection = undefined;
      this.jetstream = undefined;
    }
  }

  private async ensureStream() {
    const jsm = await this.connection!.jetstreamManager();
    let info;
    try {
      info = await jsm.streams.info(this.config.streamName);
    } catch (error) {
      if (!isNatsNotFound(error)) throw error;
      await jsm.streams.add({
        name: this.config.streamName,
        subjects: ["ingest.>"],
        retention: RetentionPolicy.Limits,
        max_bytes: this.config.maxBytes,
        max_age: this.config.maxAgeNs,
        duplicate_window: this.config.duplicateWindowNs,
        storage: StorageType.File,
      });
      return;
    }
    const subjects = info.config.subjects || [];
    if (
      !subjects.includes("ingest.>") ||
      info.config.max_bytes !== this.config.maxBytes ||
      info.config.max_age !== this.config.maxAgeNs ||
      info.config.duplicate_window !== this.config.duplicateWindowNs
    ) {
      await jsm.streams.update(this.config.streamName, {
        ...info.config,
        subjects: [...new Set([...subjects, "ingest.>"])],
        max_bytes: this.config.maxBytes,
        max_age: this.config.maxAgeNs,
        duplicate_window: this.config.duplicateWindowNs,
      });
    }
  }

  private attachLifecycleHandlers() {
    if (!this.connection) return;
    this.connection
      .closed()
      .then(() => {
        this.connection = undefined;
        this.jetstream = undefined;
      })
      .catch(() => {});
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
  get client(): JetStreamClient {
    if (!this.jetstream) throw new Error("NATS JetStream not connected");
    return this.jetstream;
  }
  get nc(): NatsConnection {
    if (!this.connection) throw new Error("NATS not connected");
    return this.connection;
  }
  isReady(): boolean {
    return this.connection !== undefined && this.jetstream !== undefined;
  }
  async consumerSnapshot(): Promise<NatsConsumerSnapshot[]> {
    const jsm = await this.nc.jetstreamManager();
    const snapshots: NatsConsumerSnapshot[] = [];
    for (const state of this.subscriptions.values()) {
      try {
        const info = await jsm.consumers.info(
          this.config.streamName,
          state.durable,
        );
        snapshots.push({
          subject: state.subject,
          durable: state.durable,
          pending: info.num_pending,
          ackPending: info.num_ack_pending,
          redelivered: info.num_redelivered,
        });
      } catch {
        snapshots.push({
          subject: state.subject,
          durable: state.durable,
          pending: 0,
          ackPending: 0,
          redelivered: 0,
        });
      }
    }
    return snapshots;
  }
  async publish(subject: string, data: Uint8Array): Promise<void> {
    if (!this.jetstream) throw new Error("NATS JetStream not connected");
    const ack = await this.jetstream.publish(subject, data, {
      timeout: this.config.publishTimeoutMs,
    });
    if (!ack) {
      throw new Error("NATS JetStream publish failed - no acknowledgment received");
    }
  }

  async publishWithAck(
    subject: string,
    data: Uint8Array,
    eventId: string,
  ): Promise<boolean> {
    if (!this.jetstream) throw new Error("NATS JetStream not connected");
    const hdrs = headers();
    hdrs.set("event-id", eventId);
    hdrs.set("Nats-Msg-Id", eventId);
    const pubAck = await this.jetstream.publish(
      subject,
      data,
      {
        timeout: this.config.publishTimeoutMs,
        headers: hdrs,
      },
    );
    return !!pubAck;
  }

  async subscribe(
    subject: string,
    handler: NatsMessageHandler,
    options?: { durable?: string; maxDeliver?: number; maxAckPending?: number; maxConcurrent?: number },
  ) {
    const js = this.client;
    const consumerName =
      options?.durable || `consumer-${subject.replace(/\./g, "-")}`;
    const maxDeliver = options?.maxDeliver ?? 6;
    const maxAckPending = options?.maxAckPending ?? this.config.maxAckPending;
    const requestedConcurrency = options?.maxConcurrent ?? 1;
    const maxConcurrent = Number.isFinite(requestedConcurrency)
      ? Math.min(64, Math.max(1, Math.floor(requestedConcurrency)))
      : 1;
    const subscriptionKey = `${consumerName}:${subject}`;
    this.subscriptions.set(subscriptionKey, {
      subject,
      durable: consumerName,
      active: false,
      processed: 0,
      failed: 0,
      lastError: undefined,
    });

    const jsm = await this.nc.jetstreamManager();
    let existing;
    try {
      existing = await jsm.consumers.info(this.config.streamName, consumerName);
    } catch (error) {
      if (!isNatsNotFound(error)) throw error;
    }
    if (existing) {
      if (existing.config.max_ack_pending !== maxAckPending) {
        await jsm.consumers.update(this.config.streamName, consumerName, {
          ...existing.config,
          max_ack_pending: maxAckPending,
        });
      }
    } else {
      await jsm.consumers.add(this.config.streamName, {
        durable_name: consumerName,
        filter_subject: subject,
        deliver_policy: DeliverPolicy.All,
        ack_policy: AckPolicy.Explicit,
        max_deliver: maxDeliver,
        ack_wait: this.config.ackWaitNs,
        max_ack_pending: maxAckPending,
      });
    }

    const consumer = await js.consumers.get(
      this.config.streamName,
      consumerName,
    );
    const messages = await consumer.consume({
      max_messages: maxConcurrent,
      threshold_messages: Math.max(1, Math.floor(maxConcurrent / 2)),
    });
    const state = this.subscriptions.get(subscriptionKey)!;
    state.active = true;

    (async () => {
      try {
        await consumeConcurrently(messages, maxConcurrent, async (msg) => {
          try {
            await handler(msg);
            state.processed += 1;
          } catch (error) {
            state.failed += 1;
            state.lastError =
              error instanceof Error ? error.message : String(error);
            try {
              msg.nak();
            } catch {}
          }
        });
      } catch (error) {
        state.active = false;
        state.lastError =
          error instanceof Error ? error.message : String(error);
      }
    })();
    return messages;
  }
}
