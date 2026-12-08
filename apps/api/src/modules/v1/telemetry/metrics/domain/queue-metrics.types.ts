import type { QUEUE_STATES } from "./queue-metrics.constants";

export type QueueState = (typeof QUEUE_STATES)[number];

export type QueueCounts = Record<QueueState, number>;

export interface QueueBucket {
  key_as_string?: string;
  by_queue?: {
    buckets?: Array<{
      key: string;
      by_state?: {
        buckets?: Array<{ key: string; average?: { value?: number | null } }>;
      };
    }>;
  };
}

export interface QueuePoint extends QueueCounts {
  bucket: string;
}

export interface QueueSummary {
  name: string;
  current: QueueCounts;
  series: QueuePoint[];
  timings?: QueueTimings;
}

export interface QueueTimings {
  jobs: number;
  durationP50: number;
  durationP95: number;
  waitP95: number;
}

export interface QueueTimingBucket {
  key: string;
  by_name?: {
    buckets?: Array<{
      key: string;
      doc_count: number;
      latency?: { values?: Record<string, number | null> };
    }>;
  };
}

export interface FailedJob {
  timestamp: string;
  queue: string;
  jobId: string;
  jobName: string;
  attemptsMade: number;
  maxAttempts: number;
  willRetry: boolean;
  failedReason: string;
  jobData?: string;
  stacktrace?: string;
  durationMs?: number;
  waitMs?: number;
}

export interface CompletedJob {
  timestamp: string;
  queue: string;
  jobId: string;
  jobName: string;
  attemptsMade: number;
  durationMs?: number;
  waitMs?: number;
}
