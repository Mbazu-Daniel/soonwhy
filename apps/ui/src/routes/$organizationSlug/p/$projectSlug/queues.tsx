import { createFileRoute } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Card, CardContent } from '~/components/ui/card';
import { Skeleton } from '~/components/ui/skeleton';
import { api } from '~/lib/api';
import { RedisSection } from '~/components/redis/redis-section';
import { QueryErrorState } from '~/components/query-error-state';
import { EmptyProject } from '~/components/empty-state';
import { useProject } from '~/lib/project-context';
import { TimeRangeControl, telemetryRangeParams, type TelemetryRange } from '~/components/telemetry/time-range-control';
import { metricsInterval } from '~/lib/metrics-interval';
import { QueueChart } from '~/components/queues/queue-chart';
import { QueueJobs } from '~/components/queues/queue-jobs';
import { formatMsValue } from '~/lib/format-ms';
import { HEALTH_DOT, HEALTH_LABEL, queueHealth, queuePoints, type QueueSummary } from '~/lib/queues';

export const Route = createFileRoute('/$organizationSlug/p/$projectSlug/queues')({
  component: QueuesPage,
});

interface QueuesResponse {
  queues: QueueSummary[];
}

const COUNT_LABELS = [
  ['waiting', 'Waiting'],
  ['active', 'Active'],
  ['delayed', 'Delayed'],
  ['failed', 'Failed'],
  ['completed', 'Completed'],
] as const;

function QueuesPage() {
  const { projectId } = useProject();
  const [openQueue, setOpenQueue] = useState<string | null>(null);
  const [range, setRange] = useState<TelemetryRange>('24h');
  const { from, to } = telemetryRangeParams(range);
  const interval = metricsInterval(new Date(to).getTime() - new Date(from).getTime());

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['queue-metrics', projectId, range],
    queryFn: () =>
      api.get<QueuesResponse>(
        `/metrics/queues?projectId=${encodeURIComponent(projectId!)}&from=${from}&to=${to}&interval=${interval}`,
      ),
    enabled: !!projectId,
    refetchInterval: 15_000,
  });

  if (!projectId) return <EmptyProject />;
  if (isError) return <QueryErrorState onRetry={() => void refetch()} />;

  const queues = data?.queues ?? [];

  return (
    <div className="mx-auto w-full space-y-6 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg font-semibold">Queues</h1>
        <TimeRangeControl value={range} onChange={setRange} />
      </div>

      {isLoading && <Skeleton className="h-64 w-full" />}

      {!isLoading && queues.length === 0 && (
        <Card className="rounded-2xl border-dashed border-border bg-card shadow-none">
          <CardContent className="p-12 text-center">
            <p className="text-sm font-medium">No queue data yet</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Call monitorQueue(queue, {'{ client }'}) from the Node SDK to start reporting BullMQ queues.
            </p>
          </CardContent>
        </Card>
      )}

      {queues.map((queue) => {
        const health = queueHealth(queue);
        return (
          <Card key={queue.name} className="overflow-hidden border-border bg-card shadow-none">
            <CardContent className="space-y-5 p-5">
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm font-medium">{queue.name}</p>
                <span className="flex items-center gap-2 text-xs text-muted-foreground">
                  <span className={`h-2 w-2 rounded-full ${HEALTH_DOT[health]}`} aria-hidden="true" />
                  {HEALTH_LABEL[health]}
                </span>
              </div>
              <dl className="grid grid-cols-2 gap-4 sm:grid-cols-5">
                {COUNT_LABELS.map(([key, label]) => (
                  <div key={key}>
                    <dt className="text-xs text-muted-foreground">{label}</dt>
                    <dd className="text-xl font-semibold tabular-nums">{queue.current[key].toLocaleString()}</dd>
                  </div>
                ))}
              </dl>
              {queue.timings && queue.timings.jobs > 0 && (
                <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                  <div>
                    <dt className="text-xs text-muted-foreground">Jobs timed</dt>
                    <dd className="text-xl font-semibold tabular-nums">{queue.timings.jobs.toLocaleString()}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Processing p50</dt>
                    <dd className="text-xl font-semibold tabular-nums">{formatMsValue(queue.timings.durationP50)} ms</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Processing p95</dt>
                    <dd className="text-xl font-semibold tabular-nums">{formatMsValue(queue.timings.durationP95)} ms</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Wait p95</dt>
                    <dd className="text-xl font-semibold tabular-nums">{formatMsValue(queue.timings.waitP95)} ms</dd>
                  </div>
                </dl>
              )}
              <QueueChart points={queuePoints(queue.series)} />
              <div className="space-y-3">
                <button
                  type="button"
                  className="text-sm font-medium text-primary hover:underline"
                  aria-expanded={openQueue === queue.name}
                  onClick={() => setOpenQueue(openQueue === queue.name ? null : queue.name)}
                >
                  {openQueue === queue.name ? 'Hide jobs' : 'Show jobs'}
                </button>
                {openQueue === queue.name && <QueueJobs projectId={projectId} queue={queue.name} range={range} from={from} to={to} />}
              </div>
            </CardContent>
          </Card>
        );
      })}

      <RedisSection projectId={projectId} range={range} />
    </div>
  );
}
