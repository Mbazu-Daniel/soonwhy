import { Injectable } from "@nestjs/common";
import { type QuickwitSearchInput, QuickwitService } from "@soonwhy/shared";
import { quickwitTenantQuery, quickwitTimestamp } from "../quickwit/query";
import { searchTenant } from "./tenant-search";
import { type TelemetryIndex } from "./tenant-search.types";
import type { TelemetryRange, TelemetryQuery } from "./telemetry-query.service.types";

@Injectable()
export class TelemetryQueryService {
  private readonly inFlight = new Map<string, Promise<unknown>>();

  constructor(private readonly quickwit: QuickwitService) {}

  range(from?: string, to?: string): TelemetryRange {
    const end = to ? new Date(to).getTime() : Date.now();
    const start = from ? new Date(from).getTime() : end - 86_400_000;
    return {
      from: new Date(start).toISOString(),
      to: new Date(end).toISOString(),
      startTimestamp: Math.floor(start / 1000),
      endTimestamp: Math.floor(end / 1000),
    };
  }

  tenantQuery(query: TelemetryQuery): string {
    const filters = query.filters?.filter(Boolean) ?? [];
    return quickwitTenantQuery(
      query.orgId,
      query.projectId,
      filters.length ? filters.join(" AND ") : "*",
    );
  }

  search<T>(
    index: TelemetryIndex,
    query: TelemetryQuery,
    options: Omit<QuickwitSearchInput, "query" | "startTimestamp" | "endTimestamp"> = {},
  ) {
    const filters = query.filters?.filter(Boolean) ?? [];
    const input = {
      ...options,
      filter: filters.join(" AND "),
      startTimestamp: quickwitTimestamp(query.from),
      endTimestamp: quickwitTimestamp(query.to),
    };
    const key = JSON.stringify([index, query.orgId, query.projectId, query.from, query.to, filters, options]);
    const existing = this.inFlight.get(key);
    if (existing) return existing as Promise<Awaited<ReturnType<typeof searchTenant<T>>>>;

    const request = searchTenant<T>(this.quickwit, index, query, input).finally(() => {
      if (this.inFlight.get(key) === request) this.inFlight.delete(key);
    });
    // Coalescing is an optimization, so bypass it under an extreme burst
    // rather than allowing unique query keys to grow memory without bound.
    if (this.inFlight.size < 1000) this.inFlight.set(key, request);
    return request;
  }
}
