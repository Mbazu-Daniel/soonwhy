import { afterEach, describe, expect, it, vi } from "vitest";
import { listenForQueueCommands } from "./queue-commands.js";

const listeners: { stop(): void }[] = [];
afterEach(() => listeners.splice(0).forEach((listener) => listener.stop()));

function setup(commands: { id: string; queue: string; jobId: string; action: string }[], queue: { getJob: ReturnType<typeof vi.fn> }) {
  const calls: { url: string; body: unknown }[] = [];
  const fetchMock = vi.fn(async (url: string, init: { body: string }) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return { ok: true, json: async () => ({ commands }) } as Response;
  });
  const listener = listenForQueueCommands({
    apiEndpoint: "https://api.example.com/",
    apiKey: "key",
    queues: [{ name: "emails", getJob: queue.getJob }],
    fetch: fetchMock as unknown as typeof fetch,
    intervalMs: 3_600_000,
  });
  listeners.push(listener);
  return { listener, calls, fetchMock };
}

describe("listenForQueueCommands", () => {
  it("retries the job and reports success", async () => {
    const retry = vi.fn().mockResolvedValue(undefined);
    const { listener, calls, fetchMock } = setup([{ id: "c1", queue: "emails", jobId: "7", action: "retry" }], { getJob: vi.fn().mockResolvedValue({ retry }) });

    await expect(listener.poll()).resolves.toBe(1);

    expect(retry).toHaveBeenCalledOnce();
    expect(calls[0]!.url).toBe("https://api.example.com/sdk/queue-commands/claim");
    expect(calls[1]).toMatchObject({ url: "https://api.example.com/sdk/queue-commands/c1/result", body: { ok: true } });
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({ headers: { authorization: "Bearer key" } });
  });

  it("refuses a queue that was not enabled", async () => {
    const getJob = vi.fn();
    const { listener, calls } = setup([{ id: "c1", queue: "payments", jobId: "7", action: "retry" }], { getJob });

    await listener.poll();

    expect(getJob).not.toHaveBeenCalled();
    expect(calls[1]!.body).toMatchObject({ ok: false });
  });

  it("refuses an action it does not know", async () => {
    const { listener, calls } = setup([{ id: "c1", queue: "emails", jobId: "7", action: "drain" }], { getJob: vi.fn() });

    await listener.poll();

    expect(calls[1]!.body).toMatchObject({ ok: false, message: "Unsupported action: drain" });
  });

  it("reports a missing job and a failing retry", async () => {
    const missing = setup([{ id: "c1", queue: "emails", jobId: "7", action: "retry" }], { getJob: vi.fn().mockResolvedValue(null) });
    await missing.listener.poll();
    expect(missing.calls[1]!.body).toMatchObject({ ok: false, message: "Job no longer exists" });

    const failing = setup([{ id: "c2", queue: "emails", jobId: "8", action: "retry" }], { getJob: vi.fn().mockResolvedValue({ retry: vi.fn().mockRejectedValue(new Error("not failed")) }) });
    await failing.listener.poll();
    expect(failing.calls[1]!.body).toMatchObject({ ok: false, message: "not failed" });
  });

  it("swallows network errors and reports them", async () => {
    const onError = vi.fn();
    const listener = listenForQueueCommands({ apiEndpoint: "https://a", apiKey: "k", queues: [], fetch: vi.fn().mockRejectedValue(new Error("offline")) as unknown as typeof fetch, intervalMs: 3_600_000, onError });
    listeners.push(listener);

    await expect(listener.poll()).resolves.toBe(0);
    expect(onError).toHaveBeenCalledOnce();
  });
});
