export const QUEUE_JOBS_METRIC = "bullmq.queue.jobs";

export const QUEUE_STATES = ["waiting", "active", "delayed", "failed", "completed", "paused"] as const;

export const MAX_QUEUES = 100;

export const JOB_DURATION_METRIC = "bullmq.job.duration";

export const JOB_WAIT_METRIC = "bullmq.job.wait";

export const JOB_FAILED_EVENT = "bullmq.job.failed";

export const JOB_COMPLETED_EVENT = "bullmq.job.completed";

export const MAX_FAILED_JOBS = 100;

export const MAX_TIMING_HISTOGRAM_HITS = 10_000;
