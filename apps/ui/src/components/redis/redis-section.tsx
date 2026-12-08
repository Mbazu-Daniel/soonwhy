import { useQuery } from '@tanstack/react-query';
import { Card, CardContent } from '~/components/ui/card';
import { Skeleton } from '~/components/ui/skeleton';
import { QueryErrorState } from '~/components/query-error-state';
import { RedisChart } from '~/components/redis/redis-chart';
import { SlowCommands } from '~/components/redis/slow-commands';
import { telemetryRangeParams, type TelemetryRange } from '~/components/telemetry/time-range-control';
import { api } from '~/lib/api';
import { metricsInterval } from '~/lib/metrics-interval';
import { REDIS_HEALTH_DOT, REDIS_HEALTH_LABEL, formatBytes, redisHealth, redisPoints, type RedisInstance, type SlowCommand } from '~/lib/redis';

interface RedisResponse {
  instances: RedisInstance[];
  slowCommands: SlowCommand[];
}

function percent(value: number | null): string {
  return value === null ? '—' : `${value.toFixed(0)}%`;
}

export function RedisSection({ projectId, range }: { projectId: string; range: TelemetryRange }) {
  const { from, to } = telemetryRangeParams(range);
  const interval = metricsInterval(new Date(to).getTime() - new Date(from).getTime());

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['redis-metrics', projectId, range],
    queryFn: () =>
      api.get<RedisResponse>(
        `/metrics/redis?projectId=${encodeURIComponent(projectId)}&from=${from}&to=${to}&interval=${interval}`,
      ),
    refetchInterval: 15_000,
  });

  const instances = data?.instances ?? [];

  return (
    <section className="space-y-4">
      <h2 className="text-sm font-medium">Redis server</h2>
      {isLoading && <Skeleton className="h-40 w-full" />}
      {isError && <QueryErrorState onRetry={() => void refetch()} />}
      {!isLoading && !isError && instances.length === 0 && (
        <p className="text-sm text-muted-foreground">
          Add monitorRedis(redis, {'{ client, name }'}) to see memory, keys, hit rate and slow commands for the Redis behind your queues.
        </p>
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
        <div className="space-y-2">
          <h3 className="text-sm font-medium">Slow commands</h3>
          <SlowCommands commands={data?.slowCommands ?? []} />
        </div>
      )}
    </section>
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
