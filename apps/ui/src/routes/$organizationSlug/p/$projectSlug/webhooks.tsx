import { createFileRoute } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Card, CardContent } from '~/components/ui/card';
import { Skeleton } from '~/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '~/components/ui/tabs';
import { api } from '~/lib/api';
import { QueryErrorState } from '~/components/query-error-state';
import { EmptyProject } from '~/components/empty-state';
import { useProject } from '~/lib/project-context';
import { TimeRangeControl, telemetryRangeParams, type TelemetryRange } from '~/components/telemetry/time-range-control';
import { EndpointTable } from '~/components/webhooks/endpoint-table';
import { DeliveryList } from '~/components/webhooks/delivery-list';
import { DeliveryDetailDialog } from '~/components/webhooks/delivery-detail-dialog';
import type { WebhookDeliveriesResponse, WebhookDelivery, WebhookDirection, WebhookStatusFilter } from '~/lib/webhook-deliveries';

export const Route = createFileRoute('/$organizationSlug/p/$projectSlug/webhooks')({
  component: WebhooksPage,
});

type DirectionFilter = WebhookDirection | 'all';

function WebhooksPage() {
  const { projectId } = useProject();
  const [range, setRange] = useState<TelemetryRange>('24h');
  const [direction, setDirection] = useState<DirectionFilter>('all');
  const [status, setStatus] = useState<WebhookStatusFilter>('all');
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [selected, setSelected] = useState<WebhookDelivery | null>(null);
  const { from, to } = telemetryRangeParams(range);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['webhook-deliveries', projectId, range, direction, status, endpoint],
    queryFn: () => {
      const params = new URLSearchParams({ projectId: projectId!, from, to, status, limit: '50' });
      if (direction !== 'all') params.set('direction', direction);
      if (endpoint) params.set('endpoint', endpoint);
      return api.get<WebhookDeliveriesResponse>(`/metrics/webhooks/deliveries?${params.toString()}`);
    },
    enabled: !!projectId,
    refetchInterval: 15_000,
  });

  if (!projectId) return <EmptyProject />;
  if (isError) return <QueryErrorState onRetry={() => void refetch()} />;

  const endpoints = data?.endpoints ?? [];
  const deliveries = data?.deliveries ?? [];
  const hasAny = (data?.sampled ?? 0) > 0;

  return (
    <div className="mx-auto w-full space-y-6 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg font-semibold">Webhooks</h1>
        <div className="flex flex-wrap items-center gap-3">
          <Tabs value={direction} onValueChange={(value) => { setDirection(value as DirectionFilter); setEndpoint(null); }}>
            <TabsList>
              <TabsTrigger value="all">All</TabsTrigger>
              <TabsTrigger value="outbound">Sent</TabsTrigger>
              <TabsTrigger value="inbound">Received</TabsTrigger>
            </TabsList>
          </Tabs>
          <TimeRangeControl value={range} onChange={setRange} />
        </div>
      </div>

      {isLoading && <Skeleton className="h-64 w-full" />}

      {!isLoading && !hasAny && (
        <Card className="rounded-2xl border-dashed border-border bg-card shadow-none">
          <CardContent className="p-12 text-center">
            <p className="text-sm font-medium">No webhook deliveries yet</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Call recordWebhookDelivery(client, {'{ direction, url, statusCode, durationMs }'}) from the Node SDK each time your app sends or receives a webhook.
            </p>
          </CardContent>
        </Card>
      )}

      {hasAny && (
        <>
          <Card className="overflow-hidden border-border bg-card shadow-none">
            <CardContent className="p-0">
              <EndpointTable endpoints={endpoints} selected={endpoint} onSelect={setEndpoint} />
            </CardContent>
          </Card>
          {data?.truncated && <p className="text-xs text-muted-foreground">Showing the most recent {data.sampled.toLocaleString()} deliveries in this range.</p>}

          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-medium">{endpoint ? `Deliveries for ${endpoint}` : 'Recent deliveries'}</h2>
              <Tabs value={status} onValueChange={(value) => setStatus(value as WebhookStatusFilter)}>
                <TabsList>
                  <TabsTrigger value="all">All</TabsTrigger>
                  <TabsTrigger value="failed">Failed</TabsTrigger>
                  <TabsTrigger value="succeeded">Succeeded</TabsTrigger>
                </TabsList>
              </Tabs>
            </div>
            {deliveries.length === 0 ? (
              <p className="text-sm text-muted-foreground">No {status === 'all' ? '' : `${status} `}deliveries match.</p>
            ) : (
              <DeliveryList deliveries={deliveries} onOpen={setSelected} />
            )}
          </div>
        </>
      )}

      <DeliveryDetailDialog delivery={selected} projectId={projectId} from={from} to={to} onClose={() => setSelected(null)} />
    </div>
  );
}
