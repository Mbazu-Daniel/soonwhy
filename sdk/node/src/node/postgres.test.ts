import { afterEach, describe, expect, it, vi } from "vitest";
import { monitorPostgres } from "./postgres";

afterEach(() => vi.useRealTimers());

function fakePg(database: Array<Record<string, number>> = [{ hits: 900, reads: 100, deadlocks: 0, rollbacks: 2, size: 5000 }]) {
  const queue = [...database];
  return {
    query: vi.fn(async (sql: string) => {
      if (sql.includes("pg_stat_activity") && sql.includes("GROUP BY")) return { rows: [{ state: "active", count: 4 }, { state: "idle", count: 10 }] };
      if (sql.includes("max_connections")) return { rows: [{ value: 100 }] };
      if (sql.includes("pg_locks")) return { rows: [{ value: 3 }] };
      if (sql.includes("xact_start")) return { rows: [{ value: 12.5 }] };
      if (sql.includes("pg_is_in_recovery")) return { rows: [{ value: null }] };
      if (sql.includes("pg_stat_database")) return { rows: [queue.length > 1 ? queue.shift()! : queue[0]!] };
      return { rows: [] };
    }),
  };
}

const names = (captureMetric: ReturnType<typeof vi.fn>) => captureMetric.mock.calls.map(([metric]) => metric.name);

describe("monitorPostgres", () => {
  it("reports connections by state, locks, longest transaction and size", async () => {
    const captureMetric = vi.fn();
    const monitor = monitorPostgres(fakePg(), { client: { captureMetric }, name: "main" });
    await vi.waitFor(() => expect(names(captureMetric)).toContain("postgres.database.size"));
    monitor.stop();

    expect(captureMetric).toHaveBeenCalledWith(expect.objectContaining({ name: "postgres.connections", value: 4, attributes: { instance: "main", state: "active" } }));
    expect(captureMetric).toHaveBeenCalledWith(expect.objectContaining({ name: "postgres.connections.max", value: 100 }));
    expect(captureMetric).toHaveBeenCalledWith(expect.objectContaining({ name: "postgres.locks.waiting", value: 3 }));
    expect(captureMetric).toHaveBeenCalledWith(expect.objectContaining({ name: "postgres.transaction.longest", value: 12.5 }));
  });

  it("skips replication lag on a primary", async () => {
    const captureMetric = vi.fn();
    const monitor = monitorPostgres(fakePg(), { client: { captureMetric } });
    await vi.waitFor(() => expect(names(captureMetric)).toContain("postgres.database.size"));
    monitor.stop();

    expect(names(captureMetric)).not.toContain("postgres.replication.lag");
  });

  it("derives cache hit ratio, deadlocks and rollbacks from counter deltas on the second poll", async () => {
    vi.useFakeTimers();
    const captureMetric = vi.fn();
    const pg = fakePg([
      { hits: 900, reads: 100, deadlocks: 0, rollbacks: 2, size: 1 },
      { hits: 960, reads: 140, deadlocks: 1, rollbacks: 7, size: 1 },
    ]);
    const monitor = monitorPostgres(pg, { client: { captureMetric }, intervalMs: 1000 });
    await vi.advanceTimersByTimeAsync(1100);
    monitor.stop();

    expect(captureMetric).toHaveBeenCalledWith(expect.objectContaining({ name: "postgres.cache_hit_ratio", value: 60 }));
    expect(captureMetric).toHaveBeenCalledWith(expect.objectContaining({ name: "postgres.deadlocks", value: 1 }));
    expect(captureMetric).toHaveBeenCalledWith(expect.objectContaining({ name: "postgres.rollbacks", value: 5 }));
  });

  it("does not report a ratio on the first poll", async () => {
    const captureMetric = vi.fn();
    const monitor = monitorPostgres(fakePg(), { client: { captureMetric } });
    await vi.waitFor(() => expect(names(captureMetric)).toContain("postgres.database.size"));
    monitor.stop();

    expect(names(captureMetric)).not.toContain("postgres.cache_hit_ratio");
  });

  it("only issues read-only statements", async () => {
    const pg = fakePg();
    const monitor = monitorPostgres(pg, { client: { captureMetric: vi.fn() } });
    await vi.waitFor(() => expect(pg.query).toHaveBeenCalled());
    await vi.waitFor(() => expect(pg.query.mock.calls.length).toBeGreaterThanOrEqual(6));
    monitor.stop();

    for (const [sql] of pg.query.mock.calls) expect(sql.trim().toUpperCase().startsWith("SELECT")).toBe(true);
  });

  it("reports failures without throwing", async () => {
    const onError = vi.fn();
    const monitor = monitorPostgres({ query: vi.fn().mockRejectedValue(new Error("permission denied")) }, { client: { captureMetric: vi.fn() }, onError });
    await vi.waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
    monitor.stop();
  });
});
