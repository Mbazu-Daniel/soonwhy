import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { DEFAULT_WINDOW_MS, GROUPS_FETCHED } from "../domain/database-queries.constants";
import { callersOf, firstKey, measure, rowOf, seriesOf, slowestTracesOf, sortRows } from "../domain/database-queries.aggregation";
import type { GetDatabaseQueriesInput, GetDatabaseQueryDetailInput } from "../domain/dto";
import type { Bucket, QueriesResult, QueryDetail } from "../domain/database-queries.types";
import { DatabaseQueriesRepository, type QueryWindow } from "../infrastructure/database-queries.repository";

export function windowOf(input: { from?: string; to?: string }, now = new Date()): { current: QueryWindow; previous: QueryWindow } {
  const to = input.to ? new Date(input.to) : now;
  const from = input.from ? new Date(input.from) : new Date(to.getTime() - DEFAULT_WINDOW_MS);
  if (!(from.getTime() < to.getTime())) throw new BadRequestException("The start of the window must be before its end");
  const span = to.getTime() - from.getTime();
  return {
    current: { from: from.toISOString(), to: to.toISOString() },
    previous: { from: new Date(from.getTime() - span).toISOString(), to: from.toISOString() },
  };
}

function measuredByKey(buckets: Bucket[]) {
  return new Map(buckets.map((bucket) => [String(bucket.key), measure(bucket)]));
}

@Injectable()
export class DatabaseQueriesService {
  constructor(private readonly repository: DatabaseQueriesRepository) {}

  async getQueries(orgId: string, input: GetDatabaseQueriesInput, now = new Date()): Promise<QueriesResult> {
    const scope = { orgId, projectId: input.projectId };
    const filters = { system: input.system, service: input.service };
    const { current, previous } = windowOf(input, now);
    const list = await this.repository.list(scope, current, filters, input.sort, GROUPS_FETCHED);
    const before = measuredByKey(await this.repository.previous(scope, previous, filters, list.buckets.map((bucket) => String(bucket.key))));
    const search = input.search?.toLowerCase();
    const rows = sortRows(
      list.buckets
        .map((bucket) => rowOf(bucket, list.grandTotalMs, before.get(String(bucket.key))))
        .filter((row) => !search || row.shape.toLowerCase().includes(search)),
      input.sort,
    ).slice(0, input.limit);
    return {
      from: current.from,
      to: current.to,
      totalCalls: list.calls,
      totalMs: list.grandTotalMs,
      queryCount: list.distinct,
      shownShare: rows.reduce((sum, row) => sum + row.shareOfDatabaseTime, 0),
      rows,
    };
  }

  async getQueryDetail(orgId: string, fingerprint: string, input: GetDatabaseQueryDetailInput, now = new Date()): Promise<QueryDetail> {
    const scope = { orgId, projectId: input.projectId };
    const filters = { system: input.system, service: input.service };
    const { current, previous } = windowOf(input, now);
    const detail = await this.repository.detail(scope, current, filters, fingerprint);
    if (detail.calls === 0) throw new NotFoundException("No calls of this query in the window");
    const before = measuredByKey(await this.repository.previous(scope, previous, filters, [fingerprint]));
    const bucket: Bucket = { key: fingerprint, doc_count: detail.calls, ...detail.aggregations };
    return {
      query: rowOf(bucket, detail.grandTotalMs, before.get(fingerprint)),
      sampleText: firstKey(detail.aggregations.sample),
      series: seriesOf(detail.aggregations.series),
      callers: callersOf(detail.aggregations.callers),
      slowestTraces: slowestTracesOf(detail.aggregations.slowest_traces),
    };
  }
}
