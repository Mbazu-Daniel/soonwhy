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
import { WebSocketChart } from '~/components/websockets/websocket-chart';
import {
  WEBSOCKET_HEALTH_DOT,
  WEBSOCKET_HEALTH_LABEL,
  abnormalRate,
  websocketHealth,
  websocketPoints,
  type WebSocketServerSummary,
} from '~/lib/websockets';

export const Route = createFileRoute('/$organizationSlug/p/$projectSlug/websockets')({
  component: WebSocketsPage,
});

interface WebSocketsResponse {
  servers: WebSocketServerSummary[];
}

function WebSocketsPage() {
  const { projectId } = useProject();
  const [range, setRange] = useState<TelemetryRange>('24h');
  const { from, to } = telemetryRangeParams(range);
  const interval = metricsInterval(new Date(to).getTime() - new Date(from).getTime());

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['websocket-metrics', projectId, range],
    queryFn: () =>
      api.get<WebSocketsResponse>(
        `/metrics/websockets?projectId=${encodeURIComponent(projectId!)}&from=${from}&to=${to}&interval=${interval}`,
      ),
    enabled: !!projectId,
    refetchInterval: 15_000,
  });

  if (!projectId) return <EmptyProject />;
  if (isError) return <QueryErrorState onRetry={() => void refetch()} />;

  const servers = data?.servers ?? [];

  return (
    <div className="mx-auto w-full space-y-6 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg font-semibold">WebSockets</h1>
        <TimeRangeControl value={range} onChange={setRange} />
      </div>

      {isLoading && <Skeleton className="h-64 w-full" />}

      {!isLoading && servers.length === 0 && (
        <Card className="rounded-2xl border-dashed border-border bg-card shadow-none">
          <CardContent className="p-12 text-center">
            <p className="text-sm font-medium">No WebSocket data yet</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Call monitorWebSocketServer(wss, {'{ client }'}) from the Node SDK to start reporting connections.
            </p>
          </CardContent>
        </Card>
      )}

      {servers.map((server) => {
        const health = websocketHealth(server);
        return (
          <Card key={`${server.service}-${server.server}`} className="overflow-hidden border-border bg-card shadow-none">
            <CardContent className="space-y-5 p-5">
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm font-medium">{server.server} <span className="text-muted-foreground">{server.service}</span></p>
                <span className="flex items-center gap-2 text-xs text-muted-foreground">
                  <span className={`h-2 w-2 rounded-full ${WEBSOCKET_HEALTH_DOT[health]}`} aria-hidden="true" />
                  {WEBSOCKET_HEALTH_LABEL[health]}
                </span>
              </div>
              <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
                {[
                  ['Avg connections', server.connections],
                  ['Opened', server.opened],
                  ['Closed', server.closed],
                  ['Abnormal closes', `${server.abnormalCloses} (${(abnormalRate(server) * 100).toFixed(0)}%)`],
                  ['Errors', server.errors],
                  ['Messages', server.messages],
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-xs text-muted-foreground">{label}</dt>
                    <dd className="text-xl font-semibold tabular-nums">{typeof value === 'number' ? value.toLocaleString() : value}</dd>
                  </div>
                ))}
              </dl>
              <WebSocketChart points={websocketPoints(server.series)} />
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
