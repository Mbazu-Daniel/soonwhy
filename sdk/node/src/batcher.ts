import type { ResolvedOptions } from "./config.types.js";
import { MAX_DRAIN_ROUNDS, MAX_QUEUED_BATCHES } from "./config.constants.js";
import { SDK_VERSION } from "./version.js";
import { toErrorLog, toLogsPayload, toMetricsPayload } from "./otlp.js";
import type {
  ErrorInput,
  FlushResult,
  LogInput,
  MetricInput,
  ResourceOptions,
} from "./types.js";
import type { TelemetryTransport } from "./transport.types.js";

export class TelemetryBatcher {
  private readonly logs: LogInput[] = [];
  private readonly metrics: MetricInput[] = [];
  private pendingFlush: Promise<FlushResult> | undefined;
  private sent = 0;
  private dropped = 0;

  constructor(
    private readonly options: ResolvedOptions,
    private readonly resource: ResourceOptions,
    private readonly transport: TelemetryTransport,
  ) {}

  captureLog(input: LogInput): void {
    if (this.isFull()) return this.drop();
    this.logs.push({ ...input, timestamp: input.timestamp ?? Date.now() });
    this.scheduleFlushIfFull();
  }

  captureError(input: ErrorInput): void {
    this.captureLog(toErrorLog(input));
  }

  captureMetric(input: MetricInput): void {
    if (this.isFull()) return this.drop();
    this.metrics.push(input);
    this.scheduleFlushIfFull();
  }

  flush(): Promise<FlushResult> {
    this.pendingFlush ??= this.drain().finally(() => {
      this.pendingFlush = undefined;
    });
    return this.pendingFlush;
  }

  getStats() {
    return {
      queued: this.logs.length + this.metrics.length,
      sent: this.sent,
      dropped: this.dropped,
    };
  }

  private queued(): number {
    return this.logs.length + this.metrics.length;
  }

  private isFull(): boolean {
    return this.queued() >= this.options.batchSize * MAX_QUEUED_BATCHES;
  }

  private drop(): void {
    this.dropped += 1;
  }

  private async drain(): Promise<FlushResult> {
    const total = { sent: 0, dropped: 0 };
    for (let round = 0; round < MAX_DRAIN_ROUNDS; round += 1) {
      const result = await this.flushInternal();
      total.sent += result.sent;
      total.dropped += result.dropped;
      if (this.queued() === 0) break;
    }
    return total;
  }

  private async flushInternal(): Promise<FlushResult> {
    const logs = this.logs.splice(0);
    const metrics = this.metrics.splice(0);
    let sent = 0;
    let dropped = 0;

    const results = await Promise.all([
      logs.length
        ? this.transport.send(
            "logs",
            toLogsPayload(logs, this.resource, SDK_VERSION, this.options),
          )
        : Promise.resolve(true),
      metrics.length
        ? this.transport.send(
            "metrics",
            toMetricsPayload(metrics, this.resource, SDK_VERSION, this.options),
          )
        : Promise.resolve(true),
    ]);

    if (logs.length) {
      if (results[0]) sent += logs.length;
      else dropped += logs.length;
    }
    if (metrics.length) {
      if (results[1]) sent += metrics.length;
      else dropped += metrics.length;
    }

    this.sent += sent;
    this.dropped += dropped;
    return { sent, dropped };
  }

  private scheduleFlushIfFull(): void {
    if (this.queued() >= this.options.batchSize) void this.flush();
  }
}
