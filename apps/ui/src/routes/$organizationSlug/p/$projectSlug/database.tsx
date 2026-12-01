import { createFileRoute } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Card, CardContent } from '~/components/ui/card';
import { Skeleton } from '~/components/ui/skeleton';
import { api } from '~/lib/api';
import { QueryErrorState } from '~/components/query-error-state';
import { EmptyProject } from '~/components/empty-state';
import { useProject } from '~/lib/project-context';
import { TimeRangeControl, telemetryRangeParams, type TelemetryRange } from '~/components/telemetry/time-range-control';
import { formatMsValue } from '~/lib/format-ms';
import { engineLabel, instanceStats, POOL_HEALTH_DOT, POOL_HEALTH_LABEL, POSTGRES_HEALTH_DOT, POSTGRES_HEALTH_LABEL, isSlowQuery, poolHealth, postgresHealth, postgresIssues, type DatabasePool, type PostgresInstance, type SlowQuery } from '~/lib/database';
import { TopQueries } from '~/components/database/top-queries';

export const Route = createFileRoute('/$organizationSlug/p/$projectSlug/database')({
  component: DatabasePage,
});

interface DatabaseResponse {
  slowQueries: SlowQuery[];
  pools: DatabasePool[];
}

function DatabasePage() {
  const { projectId } = useProject();
  const { organizationSlug, projectSlug } = Route.useParams();
  const [range, setRange] = useState<TelemetryRange>('24h');
  const { from, to } = telemetryRangeParams(range);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['database-metrics', projectId, range],
    queryFn: () =>
      api.get<DatabaseResponse>(`/metrics/database?projectId=${encodeURIComponent(projectId!)}&from=${from}&to=${to}`),
    enabled: !!projectId,
    refetchInterval: 30_000,
  });

  const { data: postgresData } = useQuery({
    queryKey: ['postgres-metrics', projectId, range],
    queryFn: () =>
      api.get<{ instances: PostgresInstance[] }>(`/metrics/postgres?projectId=${encodeURIComponent(projectId!)}&from=${from}&to=${to}`),
    enabled: !!projectId,
    refetchInterval: 30_000,
  });

  if (!projectId) return <EmptyProject />;
  if (isError) return <QueryErrorState onRetry={() => void refetch()} />;

  const postgres = postgresData?.instances ?? [];
  const pools = data?.pools ?? [];
  const queries = data?.slowQueries ?? [];

  return (
    <div className="mx-auto w-full space-y-6 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg font-semibold">Database</h1>
        <TimeRangeControl value={range} onChange={setRange} />
      </div>

      {isLoading && <Skeleton className="h-64 w-full" />}

      {!isLoading && pools.length === 0 && queries.length === 0 && postgres.length === 0 && (
        <Card className="rounded-2xl border-dashed border-border bg-card shadow-none">
          <CardContent className="p-12 text-center">
            <p className="text-sm font-medium">No database data yet</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Query timings come from database spans, and pool usage from the db.client.connection metrics your instrumentation emits.
            </p>
          </CardContent>
        </Card>
      )}

      {postgres.map((instance) => {
        const { current } = instance;
        const health = postgresHealth(current);
        const issues = postgresIssues(current);
        return (
          <section key={instance.name} className="space-y-2">
            <h2 className="text-sm font-medium">{engineLabel(instance.engine)} <span className="text-muted-foreground">/ {instance.name}</span></h2>
            <Card className="border-border bg-card shadow-none">
              <CardContent className="space-y-4 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="flex items-center gap-2 text-xs text-muted-foreground">
                    <span className={`h-2 w-2 rounded-full ${POSTGRES_HEALTH_DOT[health]}`} aria-hidden="true" />
                    {POSTGRES_HEALTH_LABEL[health]}{issues.length > 0 ? `: ${issues.join(', ')}` : ''}
                  </span>
                </div>
                <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                  {instanceStats(instance.engine, current).map((stat) => <PgStat key={stat.label} label={stat.label} value={stat.value} hint={stat.hint} />)}
                </dl>
              </CardContent>
            </Card>
          </section>
        );
      })}

      {pools.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-medium">Connection pools</h2>
          <div className="grid gap-3 md:grid-cols-2">
            {pools.map((pool) => {
              const health = poolHealth(pool);
              return (
                <Card key={`${pool.service}/${pool.pool}`} className="border-border bg-card shadow-none">
                  <CardContent className="space-y-3 p-4">
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-sm font-medium">{pool.service} <span className="text-muted-foreground">/ {pool.pool}</span></p>
                      <span className="flex items-center gap-2 text-xs text-muted-foreground">
                        <span className={`h-2 w-2 rounded-full ${POOL_HEALTH_DOT[health]}`} aria-hidden="true" />
                        {POOL_HEALTH_LABEL[health]}
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${pool.utilization?.toFixed(0) ?? 'unknown'} percent of connections in use`}>
                      <div className="h-full bg-primary" style={{ width: `${pool.utilization ?? 0}%` }} />
                    </div>
                    <dl className="grid grid-cols-4 gap-3 text-sm">
                      <div><dt className="text-xs text-muted-foreground">In use</dt><dd className="font-semibold tabular-nums">{pool.used.toFixed(0)}{pool.max ? ` / ${pool.max.toFixed(0)}` : ''}</dd></div>
                      <div><dt className="text-xs text-muted-foreground">Idle</dt><dd className="font-semibold tabular-nums">{pool.idle.toFixed(0)}</dd></div>
                      <div><dt className="text-xs text-muted-foreground">Peak waiting</dt><dd className="font-semibold tabular-nums">{pool.peakPending.toFixed(0)}</dd></div>
                      <div><dt className="text-xs text-muted-foreground">Timeouts</dt><dd className="font-semibold tabular-nums">{pool.timeouts.toFixed(0)}</dd></div>
                    </dl>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </section>
      )}

      <TopQueries projectId={projectId} organizationSlug={organizationSlug} projectSlug={projectSlug} from={from} to={to} />

      {queries.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-medium">Queries from metrics</h2>
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Query</th>
                  <th className="px-3 py-2 text-right font-medium">Calls</th>
                  <th className="px-3 py-2 text-right font-medium">Avg</th>
                  <th className="px-3 py-2 text-right font-medium">p95</th>
                  <th className="px-3 py-2 text-right font-medium">Max</th>
                  <th className="px-3 py-2 text-right font-medium">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {queries.map((query) => (
                  <tr key={query.query} className={isSlowQuery(query) ? 'bg-[#F59E0B]/5' : undefined}>
                    <td className="max-w-xl px-3 py-2"><code className="block truncate font-mono text-xs" title={query.query}>{query.query}</code></td>
                    <td className="px-3 py-2 text-right tabular-nums">{query.calls.toLocaleString()}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatMsValue(query.avgMs)} ms</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatMsValue(query.p95Ms)} ms</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatMsValue(query.maxMs)} ms</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatMsValue(query.totalMs)} ms</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

function PgStat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-xl font-semibold tabular-nums">{value}</dd>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
