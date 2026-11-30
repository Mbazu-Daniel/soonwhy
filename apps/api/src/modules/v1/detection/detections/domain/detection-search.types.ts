export interface MessagingSpan {
  timestamp: string;
  service: string;
  traceId: string;
  spanId: string;
  duration: number;
  dependencyType: "queue" | "redis" | "memcached";
  dependencyName: string;
  operationName?: string;
  statusCode?: number;
  errorType?: string;
}
