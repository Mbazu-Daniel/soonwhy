import { afterEach, describe, expect, it, vi } from "vitest";
import { monitorQueue } from "./queues";

afterEach(() => vi.useRealTimers());

function fakeQueue(counts: Record<string, number>) {
  return { name: "emails", getJobCounts: vi.fn().mockResolvedValue(counts) };
}

describe("monitorQueue", () => {
  it("emits one gauge per job state tagged with the queue name", async () => {
    const captureMetric = vi.fn();
    const monitor = monitorQueue(fakeQueue({ waiting: 4, active: 2, failed: 1 }), { client: { captureMetric } });
    await vi.waitFor(() => expect(captureMetric).toHaveBeenCalledTimes(3));
    monitor.stop();

    expect(captureMetric).toHaveBeenCalledWith(expect.objectContaining({
      name: "bullmq.queue.jobs",
      value: 4,
      attributes: { queue: "emails", state: "waiting" },
    }));
  });

  it("samples again on every interval until stopped", async () => {
    vi.useFakeTimers();
    const queue = fakeQueue({ waiting: 1 });
    const monitor = monitorQueue(queue, { client: { captureMetric: vi.fn() }, intervalMs: 1000 });
    await vi.advanceTimersByTimeAsync(2500);
    monitor.stop();
    await vi.advanceTimersByTimeAsync(5000);

    expect(queue.getJobCounts).toHaveBeenCalledTimes(3);
  });

  it("reports sampling failures without throwing", async () => {
    const onError = vi.fn();
    const queue = { name: "emails", getJobCounts: vi.fn().mockRejectedValue(new Error("redis down")) };
    const monitor = monitorQueue(queue, { client: { captureMetric: vi.fn() }, onError });
    await vi.waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
    monitor.stop();
  });
});
