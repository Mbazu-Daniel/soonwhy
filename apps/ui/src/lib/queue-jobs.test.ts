import { describe, expect, it } from 'vitest';
import { attemptSummary, jobKey, jobTitle, prettyJobData, timingSummary, type JobRow } from './queue-jobs';
import type { CompletedJob, FailedJob } from './queues';

const failed: FailedJob = { timestamp: 't1', queue: 'emails', jobId: '7', jobName: 'welcome', attemptsMade: 2, maxAttempts: 3, willRetry: true, failedReason: 'smtp refused' };
const completed: CompletedJob = { timestamp: 't2', queue: 'emails', jobId: '9', jobName: '', attemptsMade: 1 };

describe('queue jobs', () => {
  it('keys failed and completed rows apart even for the same job id', () => {
    const rows: JobRow[] = [{ outcome: 'failed', job: failed }, { outcome: 'completed', job: { ...completed, jobId: '7', timestamp: 't1' } }];
    expect(new Set(rows.map(jobKey)).size).toBe(2);
  });

  it('titles a job with its name and id, falling back to "job"', () => {
    expect(jobTitle({ outcome: 'failed', job: failed })).toBe('welcome #7');
    expect(jobTitle({ outcome: 'completed', job: completed })).toBe('job #9');
  });

  it('says whether a failed job will retry', () => {
    expect(attemptSummary(failed)).toBe('attempt 2/3 · will retry');
    expect(attemptSummary({ ...failed, willRetry: false })).toBe('attempt 2/3 · gave up');
  });

  it('describes timings only for the values that were recorded', () => {
    expect(timingSummary({ durationMs: 300, waitMs: 500 })).toBe('ran 300ms · waited 500ms');
    expect(timingSummary({ durationMs: 300 })).toBe('ran 300ms');
    expect(timingSummary({})).toBe('');
  });

  it('pretty-prints JSON job data and leaves anything else alone', () => {
    expect(prettyJobData('{"to":"a"}')).toBe('{\n  "to": "a"\n}');
    expect(prettyJobData('{"truncated"')).toBe('{"truncated"');
  });
});
