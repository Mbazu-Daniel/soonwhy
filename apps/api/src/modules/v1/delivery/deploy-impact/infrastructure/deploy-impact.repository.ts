import { Injectable } from "@nestjs/common";
import { QuickwitService } from "@soonwhy/shared";
import { and, eq } from "drizzle-orm";
import { db } from "../../../../../common/db";
import { deployments, projects, services } from "../../../../../common/db/schema";
import { quickwitTerm, quickwitTimestamp } from "../../../../../common/quickwit/query";
import { searchTenant } from "../../../../../common/telemetry/tenant-search";
import { MAX_DEPENDENCIES, MAX_METHODS, MAX_ROUTES } from "../domain/deploy-impact.constants";
import type { CallKind, CallStat, MethodStat, RouteStat, WindowSnapshot } from "../domain/deploy-impact.types";
import type { AvgBucket, KeyedBuckets, RequestsAggregation, RouteBucket, WindowQuery } from "../domain/deploy-impact-query.types";

const SPAN_KIND_INTERNAL = 1;
const SPAN_KIND_CLIENT = 3;
const callKinds = new Set<string>(["database", "http", "queue", "redis", "memcached", "rpc", "service"]);

const bucketsOf = <T>(value: unknown): T[] => (value as KeyedBuckets<T> | undefined)?.buckets ?? [];

@Injectable()
export class DeployImpactRepository {
  constructor(private readonly quickwit: QuickwitService) {}

  async findDeployment(deploymentId: string, orgId: string, projectId: string) {
    const [row] = await db
      .select({
        id: deployments.id,
        version: deployments.version,
        commitSha: deployments.commitSha,
        deployedAt: deployments.deployedAt,
        serviceName: services.name,
      })
      .from(deployments)
      .innerJoin(services, eq(deployments.serviceId, services.id))
      .innerJoin(projects, eq(services.projectId, projects.id))
      .where(and(eq(deployments.id, deploymentId), eq(projects.id, projectId), eq(projects.organizationId, orgId)))
      .limit(1);
    return row;
  }

  async snapshot(query: WindowQuery): Promise<WindowSnapshot> {
    const [requests, queries, outbound, methods] = await Promise.all([
      this.requests(query),
      this.queries(query),
      this.outbound(query),
      this.methods(query),
    ]);
    return {
      totals: { ...requests.totals, minutes: query.minutes },
      routes: requests.routes,
      calls: [...queries, ...outbound],
      methods,
    };
  }

  private search<T>(index: "requests" | "traces", query: WindowQuery, filter: string, aggregations: Record<string, unknown>) {
    return searchTenant<T>(this.quickwit, index, query, {
      filter,
      startTimestamp: quickwitTimestamp(query.from),
      endTimestamp: quickwitTimestamp(query.to),
      maxHits: 0,
      aggregations,
    });
  }

  private async requests(query: WindowQuery) {
    const percentiles = { percentiles: { field: "duration", percents: [50, 95, 99] } };
    const errors = { range: { field: "statusCode", ranges: [{ from: 400, to: 600, key: "errors" }] } };
    const result = await this.search<unknown>("requests", query, quickwitTerm("service", query.service), {
      latency: percentiles,
      status: errors,
      routes: {
        terms: { field: "route", size: MAX_ROUTES },
        aggs: { latency: percentiles, status: errors },
      },
    });
    const aggregations = result.aggregations as RequestsAggregation | undefined;
    const errorsOf = (status: RequestsAggregation["status"]) =>
      status?.buckets?.find((bucket) => bucket.key === "errors")?.doc_count ?? 0;
    const routes: RouteStat[] = bucketsOf<RouteBucket>(aggregations?.routes).map((bucket) => ({
      route: String(bucket.key),
      requests: bucket.doc_count,
      errors: errorsOf(bucket.status),
      p95: bucket.latency?.values?.["95.0"] ?? 0,
    }));
    const values = aggregations?.latency?.values ?? {};
    return {
      totals: {
        requests: result.num_hits ?? routes.reduce((sum, route) => sum + route.requests, 0),
        errors: errorsOf(aggregations?.status),
        p50: values["50.0"] ?? 0,
        p95: values["95.0"] ?? 0,
        p99: values["99.0"] ?? 0,
      },
      routes,
    };
  }

  private async queries(query: WindowQuery): Promise<CallStat[]> {
    const filter = `${quickwitTerm("service", query.service)} AND spanKind:${SPAN_KIND_CLIENT} AND dependencyType:database`;
    const result = await this.search("traces", query, filter, {
      calls: { terms: { field: "dbQueryText", size: MAX_DEPENDENCIES }, aggs: { avg: { avg: { field: "duration" } } } },
    });
    return bucketsOf<AvgBucket>(result.aggregations?.calls)
      .filter((bucket) => String(bucket.key).length > 0)
      .map((bucket) => ({ kind: "query" as CallKind, key: String(bucket.key), calls: bucket.doc_count, avgMs: bucket.avg?.value ?? 0 }));
  }

  private async outbound(query: WindowQuery): Promise<CallStat[]> {
    const filter = `${quickwitTerm("service", query.service)} AND spanKind:${SPAN_KIND_CLIENT} AND NOT dependencyType:database`;
    const result = await this.search("traces", query, filter, {
      calls: {
        terms: { field: "dependencyType", size: 10 },
        aggs: { names: { terms: { field: "dependencyName", size: MAX_DEPENDENCIES }, aggs: { avg: { avg: { field: "duration" } } } } },
      },
    });
    return bucketsOf<AvgBucket & { names?: KeyedBuckets<AvgBucket> }>(result.aggregations?.calls).flatMap((type) =>
      bucketsOf<AvgBucket>(type.names)
        .filter((name) => String(name.key).length > 0)
        .map((name) => ({
          kind: (callKinds.has(String(type.key)) ? String(type.key) : "service") as CallKind,
          key: String(name.key),
          calls: name.doc_count,
          avgMs: name.avg?.value ?? 0,
        })),
    );
  }

  private async methods(query: WindowQuery): Promise<MethodStat[]> {
    const filter = `${quickwitTerm("service", query.service)} AND spanKind:${SPAN_KIND_INTERNAL}`;
    const result = await this.search("traces", query, filter, {
      methods: { terms: { field: "name", size: MAX_METHODS }, aggs: { avg: { avg: { field: "duration" } } } },
    });
    return bucketsOf<AvgBucket>(result.aggregations?.methods).map((bucket) => ({
      name: String(bucket.key),
      calls: bucket.doc_count,
      avgMs: bucket.avg?.value ?? 0,
    }));
  }
}
