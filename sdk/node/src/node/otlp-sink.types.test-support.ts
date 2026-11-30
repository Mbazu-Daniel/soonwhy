export interface SinkRequest {
  signal: "trace" | "metric" | "log";
  items: Array<Record<string, unknown>>;
  authorization: string;
}

export interface OtlpSink {
  endpoint: string;
  requests: SinkRequest[];
  close(): Promise<void>;
}
