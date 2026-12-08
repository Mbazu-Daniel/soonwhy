export const QUEUE_JOBS_METRIC = "bullmq.queue.jobs";

export const QUEUE_JOB_STATES = [
  "waiting",
  "active",
  "delayed",
  "failed",
  "completed",
  "paused",
] as const;

export const DEFAULT_QUEUE_POLL_INTERVAL_MS = 15_000;

export const JOB_DURATION_METRIC = "bullmq.job.duration";

export const JOB_WAIT_METRIC = "bullmq.job.wait";

export const JOB_FAILED_EVENT = "bullmq.job.failed";

export const JOB_COMPLETED_EVENT = "bullmq.job.completed";

export const MAX_JOB_DATA_LENGTH = 2000;

export const MAX_FAILED_REASON_LENGTH = 1000;

export const MAX_STACKTRACE_LENGTH = 4000;
