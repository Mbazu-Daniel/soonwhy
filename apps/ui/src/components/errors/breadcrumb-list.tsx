import { Badge } from '~/components/ui/badge';
import type { Breadcrumb } from '~/lib/error-groups';

const DETAIL_KEYS = ['url', 'to', 'from', 'status', 'method', 'selector'] as const;

function detailOf(crumb: Breadcrumb): string {
  const parts = DETAIL_KEYS.flatMap((key) => {
    const value = crumb.data[key];
    return typeof value === 'string' || typeof value === 'number' ? [`${key} ${value}`] : [];
  });
  return parts.join(' · ');
}

function timeOf(timestamp: string): string {
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleTimeString();
}

export function BreadcrumbList({ breadcrumbs }: { breadcrumbs: Breadcrumb[] }) {
  return (
    <ol aria-label="What happened before the error" className="max-h-96 divide-y divide-border overflow-auto text-xs">
      {breadcrumbs.map((crumb, index) => {
        const detail = detailOf(crumb);
        const last = index === breadcrumbs.length - 1;
        return (
          <li key={`${crumb.timestamp}-${index}`} className={`flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2 ${last ? 'font-medium' : ''}`}>
            <span className="w-20 shrink-0 text-muted-foreground">{timeOf(crumb.timestamp)}</span>
            <Badge variant="outline">{crumb.type}</Badge>
            {crumb.message && <span className="break-all font-mono">{crumb.message}</span>}
            {detail && <span className="break-all text-muted-foreground">{detail}</span>}
          </li>
        );
      })}
    </ol>
  );
}
