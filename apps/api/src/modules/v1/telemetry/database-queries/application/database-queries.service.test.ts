import { describe, expect, it, vi } from "vitest";
import { BadRequestException } from "@nestjs/common";
import { DatabaseQueriesService, windowOf } from "./database-queries.service";
import type { DatabaseQueriesRepository } from "../infrastructure/database-queries.repository";

const bucket = (key: string, calls: number, total: number) => ({
  key,
  doc_count: calls,
  total: { value: total },
  average: { value: total / calls },
  slowest: { value: total },
  latency: { values: {} },
  shape: { buckets: [{ key: `shape ${key}`, doc_count: 1 }] },
});

function serviceWith(buckets: ReturnType<typeof bucket>[], grandTotalMs: number, previous: ReturnType<typeof bucket>[] = []) {
  const repository = {
    list: vi.fn().mockResolvedValue({ buckets, grandTotalMs, distinct: 500, calls: 1000 }),
    previous: vi.fn().mockResolvedValue(previous),
    detail: vi.fn(),
  } as unknown as DatabaseQueriesRepository;
  return { service: new DatabaseQueriesService(repository), repository };
}

const input = { projectId: "p", sort: "total" as const, limit: 25 };
const now = new Date("2026-11-28T12:00:00Z");

describe("share of database time", () => {
  it("is measured against all database time, not only the queries fetched", async () => {
    const { service } = serviceWith([bucket("a", 10, 100), bucket("b", 10, 100)], 1000);
    const result = await service.getQueries("org", input, now);

    expect(result.rows.map((row) => row.shareOfDatabaseTime)).toEqual([0.1, 0.1]);
    expect(result.shownShare).toBeCloseTo(0.2, 6);
    expect(result.queryCount).toBe(500);
  });

  it("asks for the previous period of only the queries it fetched", async () => {
    const { service, repository } = serviceWith([bucket("a", 10, 100)], 100);
    await service.getQueries("org", input, now);

    expect(repository.previous).toHaveBeenCalledWith({ orgId: "org", projectId: "p" }, expect.any(Object), expect.any(Object), ["a"]);
  });
});

describe("windowOf", () => {
  it("defaults to the last hour and a previous window of the same length just before it", () => {
    const { current, previous } = windowOf({}, now);

    expect(current).toEqual({ from: "2026-11-28T11:00:00.000Z", to: "2026-11-28T12:00:00.000Z" });
    expect(previous).toEqual({ from: "2026-11-28T10:00:00.000Z", to: "2026-11-28T11:00:00.000Z" });
  });

  it("rejects a window that ends before it starts", () => {
    expect(() => windowOf({ from: "2026-11-28T12:00:00Z", to: "2026-11-28T11:00:00Z" }, now)).toThrow(BadRequestException);
  });
});
