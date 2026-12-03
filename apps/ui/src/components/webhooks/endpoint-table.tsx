import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { HEALTH_DOT, HEALTH_LABEL, endpointHealth, formatDuration, formatSuccessRate, type WebhookEndpointSummary } from '~/lib/webhook-deliveries';

interface EndpointTableProps {
  endpoints: WebhookEndpointSummary[];
  selected: string | null;
  onSelect: (endpoint: string | null) => void;
}

export function EndpointTable({ endpoints, selected, onSelect }: EndpointTableProps) {
  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead>Endpoint</TableHead>
          <TableHead>Health</TableHead>
          <TableHead className="text-right">Deliveries</TableHead>
          <TableHead className="text-right">Failed</TableHead>
          <TableHead className="text-right">Success</TableHead>
          <TableHead className="text-right">p95</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {endpoints.map((endpoint) => {
          const health = endpointHealth(endpoint);
          const active = selected === endpoint.endpoint;
          return (
            <TableRow key={`${endpoint.direction}-${endpoint.endpoint}`} data-state={active ? 'selected' : undefined} className="cursor-pointer" onClick={() => onSelect(active ? null : endpoint.endpoint)}>
              <TableCell>
                <button type="button" className="text-left font-medium focus-visible:underline focus-visible:outline-none" aria-pressed={active} onClick={(event) => { event.stopPropagation(); onSelect(active ? null : endpoint.endpoint); }}>
                  {endpoint.endpoint}
                </button>
                <span className="ml-2 text-xs text-muted-foreground">{endpoint.direction === 'outbound' ? 'sent' : 'received'}</span>
              </TableCell>
              <TableCell>
                <span className="flex items-center gap-2 text-xs text-muted-foreground">
                  <span className={`h-2 w-2 rounded-full ${HEALTH_DOT[health]}`} aria-hidden="true" />
                  {HEALTH_LABEL[health]}
                </span>
              </TableCell>
              <TableCell className="text-right tabular-nums">{endpoint.attempts.toLocaleString()}</TableCell>
              <TableCell className="text-right tabular-nums">{endpoint.failed.toLocaleString()}</TableCell>
              <TableCell className="text-right tabular-nums">{formatSuccessRate(endpoint.successRate)}</TableCell>
              <TableCell className="text-right tabular-nums">{formatDuration(endpoint.p95Ms)}</TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
