export interface QueueCounts {
  waiting: number;
  active: number;
  delayed: number;
  failed: number;
  completed: number;
  paused: number;
}

export interface QueuePointResponse extends QueueCounts {
  bucket: string;
}

export interface QueueTimings {
  jobs: number;
  durationP50: number;
  durationP95: number;
  waitP95: number;
}

export interface QueueSummary {
  name: string;
  current: QueueCounts;
  series: QueuePointResponse[];
  timings?: QueueTimings;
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

export interface QueuePoint extends QueueCounts {
  time: number;
}

export type QueueHealth = 'healthy' | 'backing-up' | 'failing';

const BACKLOG_GROWTH = 1.5;
const BACKLOG_FLOOR = 10;

export function queuePoints(series: QueuePointResponse[]): QueuePoint[] {
  return series.map(({ bucket, ...counts }) => ({ time: new Date(bucket).getTime(), ...counts }));
}

export function queueHealth(queue: QueueSummary): QueueHealth {
  const first = queue.series[0];
  const last = queue.series[queue.series.length - 1];
  if (!first || !last) return 'healthy';
  if (last.failed > first.failed) return 'failing';
  const grew = last.waiting >= first.waiting * BACKLOG_GROWTH;
  if (last.waiting >= BACKLOG_FLOOR && grew) return 'backing-up';
  return 'healthy';
}

export const HEALTH_LABEL: Record<QueueHealth, string> = {
  healthy: 'Healthy',
  'backing-up': 'Backing up',
  failing: 'Failing',
};

export const HEALTH_DOT: Record<QueueHealth, string> = {
  healthy: 'bg-[#16931F]',
  'backing-up': 'bg-[#F59E0B]',
  failing: 'bg-[#DC2626]',
};
