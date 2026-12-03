import { formatMs } from './format-ms';
import { maskProtectedValues } from './protected-values';
import type { CompletedJob, FailedJob } from './queues';

export type JobRow =
  | { outcome: 'failed'; job: FailedJob }
  | { outcome: 'completed'; job: CompletedJob };

export function jobKey(row: JobRow): string {
  return `${row.outcome}-${row.job.timestamp}-${row.job.jobId}`;
}

export function jobTitle(row: JobRow): string {
  return `${row.job.jobName || 'job'} #${row.job.jobId}`;
}

export function attemptSummary(job: FailedJob): string {
  const outcome = job.willRetry ? 'will retry' : 'gave up';
  return `attempt ${job.attemptsMade}/${job.maxAttempts} · ${outcome}`;
}

export function timingSummary(job: { durationMs?: number; waitMs?: number }): string {
  const parts: string[] = [];
  if (job.durationMs !== undefined) parts.push(`ran ${formatMs(job.durationMs)}`);
  if (job.waitMs !== undefined) parts.push(`waited ${formatMs(job.waitMs)}`);
  return parts.join(' · ');
}

export function prettyJobData(data: string): string {
  try {
    return maskProtectedValues(JSON.stringify(JSON.parse(data), null, 2));
  } catch {
    return maskProtectedValues(data);
  }
}
