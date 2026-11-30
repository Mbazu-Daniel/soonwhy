import { DEFAULT_QUEUE_POLL_INTERVAL_MS, QUEUE_JOBS_METRIC, QUEUE_JOB_STATES } from "./queues.constants.js";
import type { QueueLike, QueueMonitor, QueueMonitorOptions } from "./queues.types.js";

export function monitorQueue(queue: QueueLike, options: QueueMonitorOptions): QueueMonitor {
  const intervalMs = options.intervalMs ?? DEFAULT_QUEUE_POLL_INTERVAL_MS;

  async function sample(): Promise<void> {
    try {
      const counts = await queue.getJobCounts(...QUEUE_JOB_STATES);
      const timestamp = Date.now();
      for (const state of QUEUE_JOB_STATES) {
        const value = counts[state];
        if (typeof value !== "number" || !Number.isFinite(value)) continue;
        options.client.captureMetric({
          name: QUEUE_JOBS_METRIC,
          value,
          unit: "jobs",
          timestamp,
          attributes: { queue: queue.name, state },
        });
      }
    } catch (error) {
      options.onError?.(error);
    }
  }

  void sample();
  const timer = setInterval(() => void sample(), intervalMs);
  timer.unref();

  return { stop: () => clearInterval(timer) };
}
