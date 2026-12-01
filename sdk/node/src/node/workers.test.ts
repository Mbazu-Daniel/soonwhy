import { describe, expect, it, vi } from "vitest";
import { monitorWorker } from "./workers";
import type { JobLike } from "./queues.types";

function fakeWorker() {
  const listeners = new Map<string, (...args: never[]) => void>();
  const worker = {
    name: "emails",
    on: vi.fn((event: string, listener: (...args: never[]) => void) => {
      listeners.set(event, listener);
    }),
    off: vi.fn((event: string) => {
      listeners.delete(event);
    }),
  };
  return { worker, listeners };
}

function client() {
  return { captureMetric: vi.fn(), captureLog: vi.fn() };
}

const job: JobLike = {
  id: "42",
  name: "welcome",
  data: { to: "a@example.com" },
  attemptsMade: 1,
  timestamp: 1_000,
  processedOn: 1_500,
  finishedOn: 1_800,
  opts: { attempts: 3 },
};

describe("monitorWorker", () => {
  it("records processing time and queue wait for completed jobs", () => {
    const { worker, listeners } = fakeWorker();
    const sdk = client();
    monitorWorker(worker as never, { client: sdk });

    (listeners.get("completed") as (job: JobLike) => void)(job);

    expect(sdk.captureMetric).toHaveBeenCalledWith(expect.objectContaining({
      name: "bullmq.job.duration",
      value: 300,
      attributes: { queue: "emails", outcome: "completed" },
    }));
    expect(sdk.captureMetric).toHaveBeenCalledWith(expect.objectContaining({ name: "bullmq.job.wait", value: 500 }));
    expect(sdk.captureLog).not.toHaveBeenCalled();
  });

  it("logs failed jobs with reason and retry state but no payload by default", () => {
    const { worker, listeners } = fakeWorker();
    const sdk = client();
    monitorWorker(worker as never, { client: sdk });

    (listeners.get("failed") as (job: JobLike, error: Error) => void)(job, new Error("smtp refused"));

    const log = sdk.captureLog.mock.calls[0]![0];
    expect(log.level).toBe("error");
    expect(log.attributes).toMatchObject({
      event: "bullmq.job.failed",
      queue: "emails",
      jobId: "42",
      attemptsMade: 1,
      maxAttempts: 3,
      willRetry: true,
      failedReason: "smtp refused",
    });
    expect(log.attributes).not.toHaveProperty("jobData");
  });

  it("includes a truncated payload only when asked", () => {
    const { worker, listeners } = fakeWorker();
    const sdk = client();
    monitorWorker(worker as never, { client: sdk, captureData: true });

    (listeners.get("failed") as (job: JobLike, error: Error) => void)(job, new Error("x"));

    expect(sdk.captureLog.mock.calls[0]![0].attributes.jobData).toBe('{"to":"a@example.com"}');
  });

  it("marks the last attempt as not retrying", () => {
    const { worker, listeners } = fakeWorker();
    const sdk = client();
    monitorWorker(worker as never, { client: sdk });

    (listeners.get("failed") as (job: JobLike, error: Error) => void)({ ...job, attemptsMade: 3 }, new Error("x"));

    expect(sdk.captureLog.mock.calls[0]![0].attributes.willRetry).toBe(false);
  });

  it("detaches listeners on stop", () => {
    const { worker, listeners } = fakeWorker();
    const monitor = monitorWorker(worker as never, { client: client() });

    monitor.stop();

    expect(listeners.size).toBe(0);
  });
});
