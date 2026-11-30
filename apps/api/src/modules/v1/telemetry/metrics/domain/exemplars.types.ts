export type ExemplarSource = {
  timestamp?: string;
  service?: string;
  attributes?: Record<string, unknown>;
  exemplars?: Array<{ traceId?: string; spanId?: string; value?: number; timestamp?: string }>;
};

export type MetricExemplar = {
  traceId: string;
  spanId: string;
  value: number;
  timestamp: string;
  service: string;
};

export type MetricExemplarQuery = {
  orgId: string;
  projectId: string;
  metricName: string;
  from: string;
  to: string;
  service?: string;
  limit: number;
};
