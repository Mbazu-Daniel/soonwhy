import { deliveryKey, deliveryOutcome, formatDuration, signatureLabel, type WebhookDelivery } from '~/lib/webhook-deliveries';

interface DeliveryListProps {
  deliveries: WebhookDelivery[];
  onOpen: (delivery: WebhookDelivery) => void;
}

export function DeliveryList({ deliveries, onOpen }: DeliveryListProps) {
  return (
    <ul className="divide-y divide-border rounded-lg border border-border">
      {deliveries.map((delivery, index) => (
        <li key={deliveryKey(delivery, index)}>
          <button type="button" onClick={() => onOpen(delivery)} className="w-full space-y-1 px-4 py-3 text-left text-sm hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-2 font-medium">
                <span className={`h-2 w-2 rounded-full ${delivery.ok ? 'bg-emerald-500' : 'bg-red-500'}`} aria-hidden="true" />
                <span className="break-all">{delivery.endpoint}</span>
              </span>
              <span className="text-xs text-muted-foreground">{new Date(delivery.timestamp).toLocaleString()}</span>
            </div>
            <p className="text-xs text-muted-foreground">
              {[delivery.eventType, deliveryOutcome(delivery), formatDuration(delivery.durationMs), signatureLabel(delivery)].filter((part) => part && part !== '—').join(' · ')}
            </p>
            {delivery.error && <p className="break-words text-muted-foreground">{delivery.error}</p>}
          </button>
        </li>
      ))}
    </ul>
  );
}
