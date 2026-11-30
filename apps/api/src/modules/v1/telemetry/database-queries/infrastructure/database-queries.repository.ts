import { Injectable } from "@nestjs/common";
import { QuickwitService } from "@soonwhy/shared";
import { quickwitTerm, quickwitTimestamp } from "../../../../../common/quickwit/query";
import { searchTenant } from "../../../../../common/telemetry/tenant-search";
import { CALLER_LIMIT, DATABASE_SPANS_FILTER, SLOWEST_TRACE_LIMIT } from "../domain/database-queries.constants";
import { detailAggregations, listAggregations, previousAggregations } from "../domain/database-queries.aggregation";
import type { Bucket, MetricValue, QuerySort, TermsResult } from "../domain/database-queries.types";
import { histogramInterval } from "../../logs/domain/histogram-interval";

export type QueryScope = { orgId: string; projectId: string };
export type QueryWindow = { from: string; to: string };
export type QueryFilters = { system?: string; service?: string };

type Aggregations = Record<string, unknown>;
type Response = { num_hits: number; aggregations?: Aggregations };

function filterOf(filters: QueryFilters, extra?: string): string {
  return [
    DATABASE_SPANS_FILTER,
    filters.system ? quickwitTerm("dbSystemName", filters.system) : undefined,
    filters.service ? quickwitTerm("service", filters.service) : undefined,
    extra,
  ]
    .filter(Boolean)
    .join(" AND ");
}

function fingerprintsFilter(fingerprints: string[]): string {
  return `(${fingerprints.map((fingerprint) => quickwitTerm("dbQueryFingerprint", fingerprint)).join(" OR ")})`;
}

@Injectable()
export class DatabaseQueriesRepository {
  constructor(private readonly quickwit: QuickwitService) {}

  private search(scope: QueryScope, window: QueryWindow, filter: string, aggregations: Aggregations): Promise<Response> {
    return searchTenant<never>(this.quickwit, "traces", scope, {
      filter,
      startTimestamp: quickwitTimestamp(window.from),
      endTimestamp: quickwitTimestamp(window.to),
      maxHits: 0,
      aggregations,
    }) as Promise<Response>;
  }

  async list(scope: QueryScope, window: QueryWindow, filters: QueryFilters, sort: QuerySort, size: number) {
    const response = await this.search(scope, window, filterOf(filters), listAggregations(sort, size));
    const aggregations = response.aggregations ?? {};
    return {
      buckets: ((aggregations.queries as TermsResult | undefined)?.buckets ?? []) as Bucket[],
      grandTotalMs: ((aggregations.everything as MetricValue | undefined)?.value ?? 0) as number,
      distinct: Math.round(((aggregations.distinct as MetricValue | undefined)?.value ?? 0) as number),
      calls: response.num_hits,
    };
  }

  async previous(scope: QueryScope, window: QueryWindow, filters: QueryFilters, fingerprints: string[]): Promise<Bucket[]> {
    if (fingerprints.length === 0) return [];
    const response = await this.search(scope, window, filterOf(filters, fingerprintsFilter(fingerprints)), previousAggregations(fingerprints.length));
    return (((response.aggregations ?? {}).queries as TermsResult | undefined)?.buckets ?? []) as Bucket[];
  }

  async detail(scope: QueryScope, window: QueryWindow, filters: QueryFilters, fingerprint: string) {
    const interval = histogramInterval(window.from, window.to);
    const [one, all] = await Promise.all([
      this.search(scope, window, filterOf(filters, quickwitTerm("dbQueryFingerprint", fingerprint)), detailAggregations(interval, CALLER_LIMIT, SLOWEST_TRACE_LIMIT)),
      this.search(scope, window, filterOf(filters), { everything: { sum: { field: "duration" } } }),
    ]);
    return {
      calls: one.num_hits,
      aggregations: one.aggregations ?? {},
      grandTotalMs: (((all.aggregations ?? {}).everything as MetricValue | undefined)?.value ?? 0) as number,
    };
  }
}
