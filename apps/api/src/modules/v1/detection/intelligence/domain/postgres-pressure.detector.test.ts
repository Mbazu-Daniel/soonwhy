import { describe, expect, it } from "vitest";
import { detectPostgresPressure } from "./postgres-pressure.detector";
import type { PostgresMetricSample } from "./postgres-pressure.detector.types";

let minute = 0;
const sample = (name: string, value: number, instance = "main", at = minute++): PostgresMetricSample => ({
  timestamp: new Date(Date.UTC(2026, 10, 23, 10, at)).toISOString(),
  service: "api",
  instance,
  name,
  value,
});
const repeat = (name: string, values: number[]) => values.map((value) => sample(name, value));

describe("detectPostgresPressure", () => {
  it("flags any deadlock and escalates at five", () => {
    expect(detectPostgresPressure([sample("postgres.deadlocks", 1)])[0]).toMatchObject({ kind: "deadlocks", severity: "warning", serviceName: "api" });
    expect(detectPostgresPressure([sample("postgres.deadlocks", 3), sample("postgres.deadlocks", 3)])[0]!.severity).toBe("critical");
  });

  it("flags locks only when they stay high across the last three samples", () => {
    expect(detectPostgresPressure(repeat("postgres.locks.waiting", [4, 5, 6]))[0]).toMatchObject({ kind: "locks", severity: "warning", observed: 6 });
    expect(detectPostgresPressure(repeat("postgres.locks.waiting", [0, 8, 9]))).toEqual([]);
    expect(detectPostgresPressure(repeat("postgres.locks.waiting", [4, 5]))).toEqual([]);
  });

  it("is critical when many queries wait on locks", () => {
    expect(detectPostgresPressure(repeat("postgres.locks.waiting", [11, 12, 14]))[0]!.severity).toBe("critical");
  });

  it("adds up connection states at the latest sample and compares with max_connections", () => {
    const at = 20;
    const samples = [
      sample("postgres.connections.max", 100, "main", 19),
      sample("postgres.connections", 80, "main", at),
      sample("postgres.connections", 14, "main", at),
    ];
    expect(detectPostgresPressure(samples)[0]).toMatchObject({ kind: "connections", severity: "warning" });
  });

  it("does not use older connection counts", () => {
    const samples = [
      sample("postgres.connections.max", 100, "main", 1),
      sample("postgres.connections", 99, "main", 2),
      sample("postgres.connections", 10, "main", 3),
    ];
    expect(detectPostgresPressure(samples)).toEqual([]);
  });

  it("flags replica lag and long transactions", () => {
    const kinds = detectPostgresPressure([sample("postgres.replication.lag", 200), sample("postgres.transaction.longest", 600)]).map((candidate) => [candidate.kind, candidate.severity]);
    expect(kinds).toEqual(expect.arrayContaining([["replication_lag", "critical"], ["long_transaction", "warning"]]));
  });

  it("keeps instances separate and ignores a healthy one", () => {
    const candidates = detectPostgresPressure([sample("postgres.deadlocks", 2, "orders"), sample("postgres.locks.waiting", 0, "billing")]);
    expect(candidates.map((candidate) => candidate.instance)).toEqual(["orders"]);
  });
});
