import { afterEach, describe, expect, it, vi } from "vitest";
import { init } from "./client.js";

const client = () => init({ apiKey: "key", serviceName: "svc", flushIntervalMs: 0, fetch: (async () => new Response("{}")) as typeof fetch });
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

afterEach(() => vi.restoreAllMocks());

describe("shutdown signal handling", () => {
  it("re-raises the signal after flushing when nothing else handles it, so the process still exits", async () => {
    const kill = vi.spyOn(process, "kill").mockImplementation(() => true);
    vi.spyOn(process, "listenerCount").mockReturnValue(0);
    const sdk = client();
    sdk.captureLog({ message: "last words", level: "info" });
    process.emit("SIGTERM");
    await settle();
    expect(kill).toHaveBeenCalledWith(process.pid, "SIGTERM");
    await sdk.close();
  });

  it("leaves termination to the host when another handler is registered", async () => {
    const kill = vi.spyOn(process, "kill").mockImplementation(() => true);
    vi.spyOn(process, "listenerCount").mockReturnValue(1);
    const sdk = client();
    process.emit("SIGINT");
    await settle();
    expect(kill).not.toHaveBeenCalled();
    await sdk.close();
  });
});
