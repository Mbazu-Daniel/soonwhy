import { Link, useParams } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { api } from '~/lib/api';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '~/components/ui/dialog';
import { maskProtectedValues } from '~/lib/protected-values';
import { attemptsInOrder, deliveryOutcome, formatDuration, retrySummary, signatureLabel, type WebhookDeliveriesResponse, type WebhookDelivery } from '~/lib/webhook-deliveries';

interface DeliveryDetailDialogProps {
  delivery: WebhookDelivery | null;
  projectId: string;
  from: string;
  to: string;
  onClose: () => void;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}

function AttemptTimeline({ delivery, projectId, from, to }: { delivery: WebhookDelivery; projectId: string; from: string; to: string }) {
  const deliveryId = delivery.deliveryId!;
  const { data, isLoading } = useQuery({
    queryKey: ['webhook-attempts', projectId, deliveryId, from, to],
    queryFn: () => {
      const params = new URLSearchParams({ projectId, from, to, deliveryId, limit: '50' });
      return api.get<WebhookDeliveriesResponse>(`/metrics/webhooks/deliveries?${params.toString()}`);
    },
  });
  const attempts = attemptsInOrder(data?.deliveries ?? []);
  if (isLoading) return <p className="text-xs text-muted-foreground">Loading attempts…</p>;
  if (attempts.length === 0) return null;
  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">{retrySummary(attempts)}</p>
      <ol className="space-y-1">
        {attempts.map((attempt, index) => (
          <li key={`${attempt.timestamp}-${index}`} className="flex items-center justify-between gap-3 rounded border px-2 py-1 text-xs">
            <span className="flex items-center gap-2">
              <span className={`h-2 w-2 rounded-full ${attempt.ok ? 'bg-green-500' : 'bg-red-500'}`} />
              {deliveryOutcome(attempt)}
            </span>
            <span className="text-muted-foreground">{new Date(attempt.timestamp).toLocaleTimeString()} · {formatDuration(attempt.durationMs)}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function DeliveryDetailDialog({ delivery, projectId, from, to, onClose }: DeliveryDetailDialogProps) {
  const params = useParams({ strict: false }) as { organizationSlug?: string; projectSlug?: string };
  return (
    <Dialog open={delivery !== null} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[85vh] max-w-xl overflow-y-auto">
        {delivery && (
          <>
            <DialogHeader>
              <DialogTitle className="break-all">{delivery.endpoint}</DialogTitle>
              <DialogDescription>
                {delivery.direction === 'outbound' ? 'Sent' : 'Received'} · {delivery.ok ? 'Succeeded' : 'Failed'} · {new Date(delivery.timestamp).toLocaleString()}
              </DialogDescription>
            </DialogHeader>
            <dl className="min-w-0 space-y-4">
              <Field label="Outcome">{deliveryOutcome(delivery)}</Field>
              {delivery.eventType && <Field label="Event type">{delivery.eventType}</Field>}
              <Field label="Duration">{formatDuration(delivery.durationMs)}</Field>
              {signatureLabel(delivery) && <Field label="Signature">{signatureLabel(delivery)}</Field>}
              {delivery.deliveryId && (
                <Field label="Attempts">
                  <AttemptTimeline delivery={delivery} projectId={projectId} from={from} to={to} />
                </Field>
              )}
              {delivery.traceId && params.organizationSlug && params.projectSlug && (
                <Field label="Trace">
                  <Link
                    to="/$organizationSlug/p/$projectSlug/trace/$traceId"
                    params={{ organizationSlug: params.organizationSlug, projectSlug: params.projectSlug, traceId: delivery.traceId }}
                    className="font-mono text-xs text-[#16931F] hover:underline"
                  >
                    {delivery.traceId}
                  </Link>
                </Field>
              )}
              {delivery.error && (
                <Field label="Error">
                  <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded bg-muted p-3 text-xs">{maskProtectedValues(delivery.error)}</pre>
                </Field>
              )}
            </dl>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
