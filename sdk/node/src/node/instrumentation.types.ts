import type { SignalsResource } from "./otel-signals.types.js";

export interface OTelRuntime {
  sdk: {
    start(): void;
    shutdown(): Promise<void>;
  };
  resource: SignalsResource;
  exporter: {
    shutdown(): Promise<void>;
  };
}
