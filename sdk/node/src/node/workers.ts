import { JOB_DURATION_METRIC, JOB_FAILED_EVENT, JOB_WAIT_METRIC, MAX_FAILED_REASON_LENGTH, MAX_JOB_DATA_LENGTH } from "./queues.constants.js";
import type { JobLike, QueueMonitor, WorkerLike, WorkerMonitorOptions } from "./queues.types.js";
import type { Attributes } from "../types.js";

export function monitorWorker(worker: WorkerLike, options: WorkerMonitorOptions): QueueMonitor {
  const queue = worker.name;

  function recordTimings(job: JobLike, outcome: "completed" | "failed"): void {
    const { processedOn, finishedOn, timestamp } = job;
    if (processedOn !== undefined && finishedOn !== undefined && finishedOn >= processedOn) {
      options.client.captureMetric({
        name: JOB_DURATION_METRIC,
        value: finishedOn - processedOn,
        unit: "ms",
        kind: "histogram",
        attributes: { queue, outcome },
      });
    }
    if (timestamp !== undefined && processedOn !== undefined && processedOn >= timestamp) {
      options.client.captureMetric({
        name: JOB_WAIT_METRIC,
        value: processedOn - timestamp,
        unit: "ms",
        kind: "histogram",
        attributes: { queue },
      });
    }
  }

  const onCompleted = (job: JobLike): void => recordTimings(job, "completed");

  const onFailed = (job: JobLike | undefined, error: Error): void => {
    if (!job) return;
    recordTimings(job, "failed");
    const maxAttempts = job.opts?.attempts ?? 1;
    const attemptsMade = job.attemptsMade ?? 0;
    const attributes: Attributes = {
      event: JOB_FAILED_EVENT,
      queue,
      jobId: job.id ?? "",
      jobName: job.name ?? "",
      attemptsMade,
      maxAttempts,
      willRetry: attemptsMade < maxAttempts,
      failedReason: (job.failedReason ?? error.message).slice(0, MAX_FAILED_REASON_LENGTH),
      ...(options.captureData ? { jobData: serialize(job.data) } : {}),
    };
    options.client.captureLog({
      level: "error",
      message: `Job ${job.name ?? job.id ?? ""} failed in queue ${queue}`,
      attributes,
    });
  };

  worker.on("completed", onCompleted);
  worker.on("failed", onFailed);

  return {
    stop: () => {
      worker.off?.("completed", onCompleted as never);
      worker.off?.("failed", onFailed as never);
    },
  };
}

function serialize(data: unknown): string {
  try {
    return (JSON.stringify(data) ?? "").slice(0, MAX_JOB_DATA_LENGTH);
  } catch {
    return "";
  }
}
