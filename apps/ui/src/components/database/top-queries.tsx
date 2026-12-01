import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Card, CardContent } from '~/components/ui/card';
import { Skeleton } from '~/components/ui/skeleton';
import { QueryErrorState } from '~/components/query-error-state';
import { api } from '~/lib/api';
import { changeText, changeTone, durationText, errorText, listedShareText, shareText, SORT_OPTIONS } from '~/lib/database-queries';
import type { QueriesResult, QueryDetail, QuerySort } from '~/lib/database-queries.types';

const TONE_CLASS = { worse: 'text-red-600', better: 'text-green-700', neutral: 'text-muted-foreground' } as const;
const LIMIT = 25;

interface Props {
  projectId: string;
  organizationSlug: string;
  projectSlug: string;
  from: string;
  to: string;
}

export function TopQueries({ projectId, organizationSlug, projectSlug, from, to }: Props) {
  const [sort, setSort] = useState<QuerySort>('total');
  const [system, setSystem] = useState('');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<string | null>(null);

  const params = new URLSearchParams({ projectId, from, to, sort, limit: String(LIMIT) });
  if (system) params.set('system', system);
  if (search.trim()) params.set('search', search.trim());

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['database-queries', projectId, from, to, sort, system, search.trim()],
    queryFn: () => api.get<QueriesResult>(`/database/queries?${params.toString()}`),
    refetchInterval: 30_000,
  });

  if (isError) return <QueryErrorState onRetry={() => void refetch()} />;
  const systems = [...new Set((data?.rows ?? []).map((row) => row.system).filter(Boolean))];
  const filtered = Boolean(system || search.trim());

  return (
    <section className="space-y-2" aria-label="Top queries">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-medium">Top queries</h2>
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search queries"
            aria-label="Search queries"
            className="h-8 w-44 rounded-md border border-border bg-background px-2 text-xs"
          />
          <select value={system} onChange={(event) => setSystem(event.target.value)} aria-label="Database" className="h-8 rounded-md border border-border bg-background px-2 text-xs">
            <option value="">All databases</option>
            {(system && !systems.includes(system) ? [system, ...systems] : systems).map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
          <select value={sort} onChange={(event) => setSort(event.target.value as QuerySort)} aria-label="Sort by" className="h-8 rounded-md border border-border bg-background px-2 text-xs">
            {SORT_OPTIONS.map((option) => <option key={option.value} value={option.value}>Sort: {option.label}</option>)}
          </select>
        </div>
      </div>

      {isLoading && <Skeleton className="h-40 w-full" />}

      {data && data.rows.length === 0 && (
        <Card className="rounded-2xl border-dashed border-border bg-card shadow-none">
          <CardContent className="p-8 text-center">
            <p className="text-sm font-medium">{filtered ? 'No queries match' : 'No query data in this range'}</p>
            <p className="mt-1 text-sm text-muted-foreground">
              {filtered ? 'Clear the search or the database filter.' : 'Queries appear once database spans with query text arrive. Older spans, from before this view existed, are not included.'}
            </p>
          </CardContent>
        </Card>
      )}

      {data && data.rows.length > 0 && (
        <>
          <p className="text-xs text-muted-foreground">
            {data.totalCalls.toLocaleString()} calls, {durationText(data.totalMs)} of database time. {listedShareText(data.shownShare, data.rows.length, data.queryCount)}
          </p>
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Query</th>
                  <th className="px-3 py-2 text-right font-medium">Calls</th>
                  <th className="px-3 py-2 text-right font-medium">Total</th>
                  <th className="px-3 py-2 text-right font-medium">Share</th>
                  <th className="px-3 py-2 text-right font-medium">Avg</th>
                  <th className="px-3 py-2 text-right font-medium">p95</th>
                  <th className="px-3 py-2 text-right font-medium">Errors</th>
                  <th className="px-3 py-2 text-right font-medium">vs. before</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.rows.map((row) => (
                  <QueryRows
                    key={row.fingerprint}
                    row={row}
                    expanded={open === row.fingerprint}
                    onToggle={() => setOpen(open === row.fingerprint ? null : row.fingerprint)}
                    detail={{ projectId, from, to, system, organizationSlug, projectSlug }}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

function QueryRows({ row, expanded, onToggle, detail }: {
  row: QueriesResult['rows'][number];
  expanded: boolean;
  onToggle: () => void;
  detail: { projectId: string; from: string; to: string; system: string; organizationSlug: string; projectSlug: string };
}) {
  const tone = changeTone(row.change.totalMs, row.isNew);
  return (
    <>
      <tr className="cursor-pointer hover:bg-muted/30" onClick={onToggle}>
        <td className="max-w-xl px-3 py-2">
          <button type="button" aria-expanded={expanded} onClick={onToggle} className="block w-full text-left">
            <code className="block truncate font-mono text-xs" title={row.shape}>{row.shape}</code>
            <span className="text-xs text-muted-foreground">{row.system}{row.services.length > 0 ? ` · ${row.services.join(', ')}` : ''}</span>
          </button>
        </td>
        <td className="px-3 py-2 text-right tabular-nums">{row.calls.toLocaleString()}</td>
        <td className="px-3 py-2 text-right tabular-nums">{durationText(row.totalMs)}</td>
        <td className="px-3 py-2 text-right tabular-nums">{shareText(row.shareOfDatabaseTime)}</td>
        <td className="px-3 py-2 text-right tabular-nums">{durationText(row.averageMs)}</td>
        <td className="px-3 py-2 text-right tabular-nums">{durationText(row.p95Ms)}</td>
        <td className="px-3 py-2 text-right tabular-nums">{errorText(row.errors, row.errorRate)}</td>
        <td className={`px-3 py-2 text-right tabular-nums ${TONE_CLASS[tone]}`}>{changeText(row.change.totalMs, row.isNew)}</td>
      </tr>
      {expanded && (
        <tr>
          <td colSpan={8} className="bg-muted/20 px-3 py-3"><QueryDetailPanel fingerprint={row.fingerprint} {...detail} /></td>
        </tr>
      )}
    </>
  );
}

function QueryDetailPanel({ fingerprint, projectId, from, to, system, organizationSlug, projectSlug }: {
  fingerprint: string; projectId: string; from: string; to: string; system: string; organizationSlug: string; projectSlug: string;
}) {
  const params = new URLSearchParams({ projectId, from, to });
  if (system) params.set('system', system);
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['database-query', projectId, fingerprint, from, to, system],
    queryFn: () => api.get<QueryDetail>(`/database/queries/${fingerprint}?${params.toString()}`),
  });
  if (isLoading) return <Skeleton className="h-24 w-full" />;
  if (isError || !data) return <QueryErrorState onRetry={() => void refetch()} />;
  const peak = Math.max(1, ...data.series.map((point) => point.totalMs));
  return (
    <div className="space-y-4">
      <pre className="overflow-x-auto whitespace-pre-wrap rounded-md border border-border bg-background p-3 font-mono text-xs">{data.sampleText || data.query.shape}</pre>
      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
        {[['p50', data.query.p50Ms], ['p95', data.query.p95Ms], ['p99', data.query.p99Ms], ['Slowest', data.query.slowestMs], ['Average', data.query.averageMs]].map(([label, value]) => (
          <div key={label as string}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="font-semibold tabular-nums">{durationText(value as number)}</dd></div>
        ))}
      </dl>
      {data.series.length > 0 && (
        <div>
          <p className="mb-1 text-xs text-muted-foreground">Database time over the range</p>
          <div className="flex h-16 items-end gap-px" role="img" aria-label="Database time per interval for this query">
            {data.series.map((point) => <div key={point.time} className="flex-1 bg-primary/70" style={{ height: `${Math.max(2, (point.totalMs / peak) * 100)}%` }} title={`${new Date(point.time).toLocaleTimeString()}: ${point.calls} calls, ${durationText(point.totalMs)}`} />)}
          </div>
        </div>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <p className="mb-1 text-xs font-medium">Called by</p>
          <ul className="divide-y divide-border rounded-md border border-border bg-background text-sm">
            {data.callers.map((caller) => (
              <li key={caller.service} className="flex items-center justify-between gap-3 px-3 py-1.5">
                <span>{caller.service}</span>
                <span className="text-xs text-muted-foreground tabular-nums">{caller.calls.toLocaleString()} calls · {durationText(caller.totalMs)}{caller.errors > 0 ? ` · ${caller.errors} errors` : ''}</span>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <p className="mb-1 text-xs font-medium">Slowest traces</p>
          <ul className="divide-y divide-border rounded-md border border-border bg-background text-sm">
            {data.slowestTraces.map((trace) => (
              <li key={trace.traceId} className="flex items-center justify-between gap-3 px-3 py-1.5">
                <Link to="/$organizationSlug/p/$projectSlug/trace/$traceId" params={{ organizationSlug, projectSlug, traceId: trace.traceId }} className="font-mono text-xs text-[#16931F] hover:underline">{trace.traceId.slice(0, 16)}…</Link>
                <span className="text-xs tabular-nums">{durationText(trace.durationMs)}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
