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
import { metricsInterval } from '~/lib/metrics-interval';
import { RedisChart } from '~/components/redis/redis-chart';
import { SlowCommands } from '~/components/redis/slow-commands';
import { REDIS_HEALTH_DOT, REDIS_HEALTH_LABEL, formatBytes, redisHealth, redisPoints, type RedisInstance, type SlowCommand } from '~/lib/redis';

export const Route = createFileRoute('/$organizationSlug/p/$projectSlug/redis')({
  component: RedisPage,
});

interface RedisResponse {
  instances: RedisInstance[];
  slowCommands: SlowCommand[];
}

function percent(value: number | null): string {
  return value === null ? '—' : `${value.toFixed(0)}%`;
}

function RedisPage() {
  const { projectId } = useProject();
  const [range, setRange] = useState<TelemetryRange>('24h');
  const { from, to } = telemetryRangeParams(range);
  const interval = metricsInterval(new Date(to).getTime() - new Date(from).getTime());

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['redis-metrics', projectId, range],
    queryFn: () =>
      api.get<RedisResponse>(
        `/metrics/redis?projectId=${encodeURIComponent(projectId!)}&from=${from}&to=${to}&interval=${interval}`,
      ),
    enabled: !!projectId,
    refetchInterval: 15_000,
  });

  if (!projectId) return <EmptyProject />;
  if (isError) return <QueryErrorState onRetry={() => void refetch()} />;

  const instances = data?.instances ?? [];

  return (
    <div className="mx-auto w-full space-y-6 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg font-semibold">Redis</h1>
        <TimeRangeControl value={range} onChange={setRange} />
      </div>

      {isLoading && <Skeleton className="h-64 w-full" />}

      {!isLoading && instances.length === 0 && (
        <Card className="rounded-2xl border-dashed border-border bg-card shadow-none">
          <CardContent className="p-12 text-center">
            <p className="text-sm font-medium">No Redis data yet</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Call monitorRedis(redis, {'{ client, name }'}) from the Node SDK to report memory, keys, hit rate and slow commands.
            </p>
          </CardContent>
        </Card>
      )}

      {instances.map((instance) => {
        const health = redisHealth(instance);
        const { current } = instance;
        const points = redisPoints(instance.series);
        return (
          <Card key={instance.name} className="overflow-hidden border-border bg-card shadow-none">
            <CardContent className="space-y-5 p-5">
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm font-medium">{instance.name}</p>
                <span className="flex items-center gap-2 text-xs text-muted-foreground">
                  <span className={`h-2 w-2 rounded-full ${REDIS_HEALTH_DOT[health]}`} aria-hidden="true" />
                  {REDIS_HEALTH_LABEL[health]}
                </span>
              </div>
              <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                <Stat label="Memory" value={formatBytes(current.memoryUsed)} hint={current.memoryMax ? `of ${formatBytes(current.memoryMax)} (${percent(current.memoryPercent)})` : 'no limit set'} />
                <Stat label="Keys" value={current.keys.toLocaleString()} />
                <Stat label="Hit rate" value={percent(current.hitRate)} />
                <Stat label="Ops / sec" value={current.opsRate.toLocaleString()} />
                <Stat label="Clients" value={current.clients.toLocaleString()} hint={current.blocked > 0 ? `${current.blocked} blocked` : undefined} />
                <Stat label="Evicted" value={current.evictions.toLocaleString()} />
                <Stat label="Expired" value={current.expired.toLocaleString()} />
                <Stat label="Latency" value={current.latencyMs === null ? '—' : `${current.latencyMs.toFixed(1)} ms`} />
                <Stat label="Fragmentation" value={current.fragmentation === null ? '—' : current.fragmentation.toFixed(2)} />
              </dl>
              <div className="grid gap-4 lg:grid-cols-2">
                <div>
                  <p className="mb-1 text-xs text-muted-foreground">Memory used</p>
                  <RedisChart points={points} dataKey="memoryUsed" name="Memory" color="#3b82f6" format={formatBytes} />
                </div>
                <div>
                  <p className="mb-1 text-xs text-muted-foreground">Operations per second</p>
                  <RedisChart points={points} dataKey="opsRate" name="Ops/sec" color="#22c55e" />
                </div>
              </div>
            </CardContent>
          </Card>
        );
      })}

      {instances.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-medium">Slow commands</h2>
          <SlowCommands commands={data?.slowCommands ?? []} />
        </section>
      )}
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string | undefined }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-xl font-semibold tabular-nums">{value}</dd>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
