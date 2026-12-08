import { describe, expect, it, vi } from "vitest";
import { TelemetryQueryService } from "./telemetry-query.service";

const query = {
  orgId: "org-1",
  projectId: "project-1",
  from: "2026-01-01T00:00:00.000Z",
  to: "2026-01-01T01:00:00.000Z",
};

describe("TelemetryQueryService", () => {
  it("coalesces identical concurrent searches", async () => {
    let resolve!: (value: unknown) => void;
    const search = vi.fn(() => new Promise((done) => { resolve = done; }));
    const service = new TelemetryQueryService({ search } as never);

    const first = service.search("traces", query);
    const second = service.search("traces", query);
    expect(search).toHaveBeenCalledTimes(1);
    expect(first).toBe(second);

    resolve({ hits: [] });
    await Promise.all([first, second]);
  });

  it("removes failed requests so later searches can retry", async () => {
    const search = vi.fn()
      .mockRejectedValueOnce(new Error("temporary"))
      .mockResolvedValueOnce({ hits: [] });
    const service = new TelemetryQueryService({ search } as never);

    await expect(service.search("traces", query)).rejects.toThrow("temporary");
    await expect(service.search("traces", query)).resolves.toEqual({ hits: [] });
    expect(search).toHaveBeenCalledTimes(2);
  });
});
