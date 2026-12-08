import type { SoonwhyClient } from "../types.js";

export interface QueueLike {
  name: string;
  getJobCounts(...states: string[]): Promise<Record<string, number>>;
}

export interface QueueMonitorOptions {
  client: Pick<SoonwhyClient, "captureMetric">;
  intervalMs?: number;
  onError?: (error: unknown) => void;
}

export interface QueueMonitor {
  stop(): void;
}

export interface JobLike {
  id?: string;
  name?: string;
  data?: unknown;
  attemptsMade?: number;
  timestamp?: number;
  processedOn?: number;
  finishedOn?: number;
  failedReason?: string;
  stacktrace?: string[];
  opts?: { attempts?: number };
}

export interface WorkerLike {
  name: string;
  on(event: "completed", listener: (job: JobLike) => void): unknown;
  on(event: "failed", listener: (job: JobLike | undefined, error: Error) => void): unknown;
  off?(event: string, listener: (...args: never[]) => void): unknown;
}

export interface WorkerMonitorOptions {
  client: Pick<SoonwhyClient, "captureMetric" | "captureLog">;
  captureData?: boolean;
  captureStacktrace?: boolean;
  captureCompleted?: boolean;
}
