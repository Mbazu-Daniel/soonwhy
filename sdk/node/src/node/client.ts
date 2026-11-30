import { resolveNodeOptions } from "./config.js";
import { type ResolvedNodeSdkOptions } from "./config.types.js";
import { createOpenTelemetryRuntime } from "./instrumentation.js";
import { createOtelSignals } from "./otel-signals.js";
import { toErrorLog } from "../otlp.js";
import { ShutdownHandlers } from "../shutdown.js";
import { UncaughtErrorHandlers } from "./uncaught.js";
import { withActiveTrace } from "./trace-context.js";
import { enableSourceMaps } from "./source-maps.js";
import { reportDependencies } from "./dependencies.js";
import type { NodeSdk, NodeSdkOptions } from "./types.js";
import type { FlushResult, SdkStats } from "../types.js";

let activeClient: Client | undefined;

export class Client implements NodeSdk {
  private readonly options: ResolvedNodeSdkOptions;
  private readonly sdk: ReturnType<typeof createOpenTelemetryRuntime>["sdk"];
  private readonly exporter: ReturnType<
    typeof createOpenTelemetryRuntime
  >["exporter"];
  private readonly signals: ReturnType<typeof createOtelSignals>;
  private started = false;
  private closed = false;
  private shuttingDown: Promise<void> | undefined;
  private readonly shutdownHandlers = new ShutdownHandlers();
  private readonly uncaughtHandlers = new UncaughtErrorHandlers();

  constructor(options: NodeSdkOptions) {
    this.options = resolveNodeOptions(options);
    if (this.options.enableSourceMaps) enableSourceMaps();
    const runtime = createOpenTelemetryRuntime(this.options);
    this.sdk = runtime.sdk;
    this.exporter = runtime.exporter;

    this.signals = createOtelSignals(this.options, runtime.resource);

    if (this.options.registerShutdownHandlers) this.registerShutdownHandlers();
    if (this.options.captureUncaughtErrors) this.registerUncaughtHandlers();
  }

  start(): void {
    if (this.started) return;
    this.sdk.start();
    this.started = true;
    this.reportDependencies();
  }

  private reportDependencies(): void {
    const target = this.options.reportDependencies;
    if (!target) return;
    void reportDependencies({
      apiEndpoint: target.apiEndpoint,
      includeDev: target.includeDev,
      apiKey: this.options.apiKey,
      serviceName: this.options.serviceName,
      fetch: this.options.fetch,
      timeoutMs: this.options.timeoutMs,
    }).catch(() => undefined);
  }

  captureLog(input: Parameters<NodeSdk["captureLog"]>[0]): void {
    if (!this.closed) this.signals.captureLog(withActiveTrace(input));
  }

  captureError(input: Parameters<NodeSdk["captureError"]>[0]): void {
    if (!this.closed) this.signals.captureLog(toErrorLog(withActiveTrace(input)));
  }

  captureMetric(input: Parameters<NodeSdk["captureMetric"]>[0]): void {
    if (!this.closed) this.signals.captureMetric(input);
  }

  flush(): Promise<FlushResult> {
    return this.signals.flush();
  }

  async close(): Promise<FlushResult> {
    if (this.closed) return { sent: 0, dropped: 0 };
    this.closed = true;
    this.removeShutdownHandlers();
    this.uncaughtHandlers.removeAll();

    const result = await this.signals.flush();

    if (this.started) {
      await this.sdk.shutdown();
      await this.exporter.shutdown();
      await this.signals.shutdown();
    }

    this.started = false;
    if (activeClient === this) activeClient = undefined;
    return result;
  }

  async shutdown(): Promise<void> {
    if (this.shuttingDown) return this.shuttingDown;
    if (!this.started && !this.closed) {
      if (activeClient === this) activeClient = undefined;
      return;
    }

    this.shuttingDown = this.close().then(() => undefined);
    return this.shuttingDown;
  }

  isStarted(): boolean {
    return this.started;
  }

  getStats(): SdkStats {
    return this.signals.getStats();
  }

  private registerShutdownHandlers(): void {
    this.shutdownHandlers.register(() => {
      void this.shutdown().finally(() => {
        process.exit(0);
      });
    });
  }

  private registerUncaughtHandlers(): void {
    this.uncaughtHandlers.register((error, kind) => {
      this.captureError({ error, attributes: { "exception.mechanism": kind } });
      void this.flush();
    });
  }

  private removeShutdownHandlers(): void {
    this.shutdownHandlers.removeAll();
  }
}

export function initNode(options: NodeSdkOptions): NodeSdk {
  if (activeClient) return activeClient;

  const client = new Client(options);
  client.start();
  activeClient = client;
  return client;
}

export async function shutdown(): Promise<void> {
  if (activeClient) await activeClient.shutdown();
}
