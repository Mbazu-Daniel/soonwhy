import { useQuery } from '@tanstack/react-query';
import { Skeleton } from '~/components/ui/skeleton';
import { api } from '~/lib/api';
import { formatRate, webhookStatus, type WebhookHealthResponse, type WebhookStatus } from '~/lib/webhook-health';

const STATUS_DOT: Record<WebhookStatus, string> = {
  healthy: 'bg-[#16931F]',
  degraded: 'bg-[#F59E0B]',
  failing: 'bg-[#DC2626]',
};

const STATUS_LABEL: Record<WebhookStatus, string> = {
  healthy: 'Healthy',
  degraded: 'Degraded',
  failing: 'Failing',
};

export function WebhookHealth({ projectId }: { projectId: string }) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['webhook-health', projectId],
    queryFn: () => api.get<WebhookHealthResponse>(`/projects/${projectId}/notifications/webhook-health?hours=24`),
    refetchInterval: 30_000,
  });

  if (isLoading) return <Skeleton className="h-28 w-full" />;
  if (isError) return <p className="text-sm text-[#989898]">Could not load webhook delivery health.</p>;

  const endpoints = data?.endpoints ?? [];
  const failures = data?.recentFailures ?? [];
  if (endpoints.length === 0) return null;

  return (
    <section className="space-y-3" aria-label="Webhook delivery health">
      <h2 className="text-sm font-medium text-[#F6F6F6]">Webhook delivery, last 24 hours</h2>
      <div className="overflow-hidden rounded-lg border border-[#242426] bg-[#0B0B0C]">
        <table className="w-full text-left text-sm text-[#F6F6F6]">
          <thead className="border-b border-[#242426] text-xs text-[#989898]">
            <tr className="h-10">
              <th className="p-3">ENDPOINT</th>
              <th className="p-3">STATUS</th>
              <th className="p-3">SUCCESS</th>
              <th className="p-3">ATTEMPTS</th>
              <th className="p-3">P50</th>
              <th className="p-3">P95</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#242426]">
            {endpoints.map((endpoint) => {
              const status = webhookStatus(endpoint);
              return (
                <tr key={`${endpoint.channelId}-${endpoint.urlHost}`}>
                  <td className="p-3">{endpoint.urlHost}</td>
                  <td className="p-3">
                    <span className="flex items-center gap-2">
                      <span className={`h-2 w-2 rounded-full ${STATUS_DOT[status]}`} aria-hidden="true" />
                      {STATUS_LABEL[status]}
                    </span>
                  </td>
                  <td className="p-3 tabular-nums">{formatRate(endpoint.successRate)}</td>
                  <td className="p-3 tabular-nums">{endpoint.attempts}</td>
                  <td className="p-3 tabular-nums">{endpoint.p50Ms} ms</td>
                  <td className="p-3 tabular-nums">{endpoint.p95Ms} ms</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {failures.length > 0 && (
        <ul className="divide-y divide-[#242426] rounded-lg border border-[#242426] bg-[#0B0B0C] text-sm">
          {failures.slice(0, 5).map((failure) => (
            <li key={`${failure.createdAt}-${failure.urlHost}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
              <span>{failure.urlHost} <span className="text-[#989898]">{failure.eventType}</span></span>
              <span className="text-xs text-[#989898]">
                {failure.statusCode ?? 'no response'} · {failure.durationMs} ms · {failure.error ?? 'failed'} · {new Date(failure.createdAt).toLocaleString()}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
