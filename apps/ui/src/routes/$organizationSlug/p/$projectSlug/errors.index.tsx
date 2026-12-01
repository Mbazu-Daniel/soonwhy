import { createFileRoute, Link } from '@tanstack/react-router';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Clock3, FileSearch, GitBranch, Loader2, Plus, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Card, CardContent } from '~/components/ui/card';
import { Skeleton } from '~/components/ui/skeleton';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { api } from '~/lib/api';
import { QueryErrorState } from '~/components/query-error-state';
import { useProject } from '~/lib/project-context';
import { TimeRangeControl, telemetryRangeParams, type TelemetryRange } from '~/components/telemetry/time-range-control';
import { usersLabel, type ErrorGroup, type FindingResult } from '~/lib/error-groups';
import { IssueStatusBadge } from '~/components/errors/issue-status';
import { STATUS_FILTERS, countByFilter, matchesFilter } from '~/lib/error-status';
import type { StatusFilter } from '~/lib/error-status.types';

export const Route = createFileRoute('/$organizationSlug/p/$projectSlug/errors/')({ component: ProjectErrors });

function ProjectErrors() {
  const { organizationSlug, projectSlug } = Route.useParams();
  const { projectId } = useProject();
  const [range, setRange] = useState<TelemetryRange>('24h');
  const [filter, setFilter] = useState<StatusFilter>('open');
  const [showProbes, setShowProbes] = useState(false);
  const [environment, setEnvironment] = useState('');
  const [knownEnvironments, setKnownEnvironments] = useState<string[]>([]);
  const [activeFingerprint, setActiveFingerprint] = useState<string | null>(null);
  const rangeQuery = new URLSearchParams(telemetryRangeParams(range)).toString();
  const queryClient = useQueryClient();

  const { data: errors, isLoading, isError, refetch } = useQuery({
    queryKey: ['project-errors', projectId, range, showProbes, environment],
    queryFn: () => api.get<ErrorGroup[]>(`/projects/${projectId}/dashboard/errors?${rangeQuery}${showProbes ? '&includeProbes=true' : ''}${environment ? `&environment=${encodeURIComponent(environment)}` : ''}`),
    enabled: !!projectId,
    placeholderData: keepPreviousData,
  });

  const { data: inventory } = useQuery({
    queryKey: ['project-errors-inventory', projectId, range, showProbes],
    queryFn: () => api.get<ErrorGroup[]>(`/projects/${projectId}/dashboard/errors?${rangeQuery}${showProbes ? '&includeProbes=true' : ''}`),
    enabled: !!projectId && !!environment,
    placeholderData: keepPreviousData,
  });

  const environmentSource = environment ? inventory : errors;

  useEffect(() => {
    const seen = (environmentSource ?? []).flatMap((error) => error.environments ?? []);
    if (!seen.length) return;
    setKnownEnvironments((current) => (seen.every((item) => current.includes(item)) ? current : [...new Set([...current, ...seen])].sort()));
  }, [environmentSource]);

  const createFinding = useMutation({
    mutationFn: (error: ErrorGroup) =>
      api.post<FindingResult>(`/projects/${projectId}/dashboard/errors/${error.fingerprint}/finding?${rangeQuery}`, {}),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['detections', projectId] }),
  });

  const counts = countByFilter((errors ?? []).map((error) => error.issue.status));
  const visible = (errors ?? []).filter((error) => matchesFilter(error.issue.status, filter));

  if (!projectId) return <Card><CardContent className="p-10 text-center"><p className="font-medium">Choose a project</p></CardContent></Card>;
  if (isError && !errors) return <QueryErrorState onRetry={() => void refetch()} />;

  return (
    <div className="mx-auto w-full space-y-6 pb-10">
      <h1 className="sr-only">Errors</h1>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div role="tablist" aria-label="Status" className="flex gap-1 rounded-lg border border-border p-1">
          {STATUS_FILTERS.map((item) => (
            <button key={item.value} type="button" role="tab" aria-selected={filter === item.value} onClick={() => setFilter(item.value)} className={`rounded-md px-3 py-1 text-xs font-medium ${filter === item.value ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:text-foreground'}`}>
              {item.label} <span className="text-muted-foreground">{counts[item.value]}</span>
            </button>
          ))}
        </div>
        <div className="flex items-center gap-4">
          {knownEnvironments.length > 0 && (
            <select aria-label="Environment" value={environment} onChange={(event) => setEnvironment(event.target.value)} className="h-8 rounded-md border border-border bg-transparent px-2 text-xs">
              <option value="">All environments</option>
              {knownEnvironments.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          )}
          <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
            <input type="checkbox" checked={showProbes} onChange={(event) => setShowProbes(event.target.checked)} className="h-3.5 w-3.5" />
            Show scanner probes
          </label>
          <TimeRangeControl value={range} onChange={setRange} />
        </div>
      </div>
      {isError && errors && (
        <div className="rounded-xl border border-[#5A4A1C] bg-[#2A220F] px-4 py-3 text-xs text-[#D8C68A]">
          Showing the last successful error data. <button type="button" className="font-medium underline" onClick={() => void refetch()}>Retry</button>
        </div>
      )}
      <Card className="overflow-hidden border-[#242426] bg-[#0B0B0C] shadow-none">
        <div className="border-b bg-[#151517] px-5 py-4"><p className="text-sm font-semibold">Error groups</p></div>
        <CardContent className="p-0">
          {isLoading && !errors ? (
            <div className="space-y-2 p-5">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-16" />)}</div>
          ) : !visible.length ? (
            <div className="p-12 text-center">
              <AlertCircle className="mx-auto h-8 w-8 text-[#16931F]" />
              <p className="mt-3 font-medium">{errors?.length ? 'Nothing in this view' : 'No errors found'}</p>
              <p className="mt-1 text-sm text-[#989898]">{errors?.length ? 'Try another status filter.' : 'No errors in this time range.'}</p>
            </div>
          ) : (
            <div className="divide-y divide-[#1B1B1D]">
              {visible.map((error) => {
                const creating = createFinding.isPending && activeFingerprint === error.fingerprint;
                return (
                  <article key={error.fingerprint} className="flex flex-col gap-4 p-5 transition-colors hover:bg-[#151517] lg:flex-row lg:items-center">
                    <Link
                      to="/$organizationSlug/p/$projectSlug/errors/$fingerprint"
                      params={{ organizationSlug, projectSlug, fingerprint: error.fingerprint }}
                      search={{ range, environment: environment || undefined }}
                      className="flex min-w-0 flex-1 items-start gap-4"
                    >
                      <div className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[#FDE8E6]"><AlertCircle className="h-4 w-4 text-[#8A1C13]" /></div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="truncate font-mono text-sm font-medium">{error.errorMessage}</h2>
                          <Badge variant="outline">{error.errorType}</Badge>
                          {error.scannerProbe ? <Badge variant="outline" className="text-muted-foreground">scanner probe</Badge> : null}
                          <IssueStatusBadge status={error.issue.status} />
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#989898]">
                          <span className="font-medium text-foreground">{error.service}</span>
                          <span>{error.count.toLocaleString()} occurrences</span>
                          <span className="inline-flex items-center gap-1"><GitBranch className="h-3 w-3" />{error.traceCount.toLocaleString()} traces</span>
                          {error.userCount > 0 && <span className="inline-flex items-center gap-1"><Users className="h-3 w-3" />{usersLabel(error.userCount)}</span>}
                          <span className="inline-flex items-center gap-1"><Clock3 className="h-3 w-3" />Last seen {new Date(error.lastSeen).toLocaleString()}</span>
                        </div>
                      </div>
                    </Link>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={createFinding.isPending}
                      onClick={() => { setActiveFingerprint(error.fingerprint); createFinding.mutate(error); }}
                    >
                      {creating ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : <Plus className="mr-2 h-3.5 w-3.5" />}Create finding
                    </Button>
                  </article>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
      {createFinding.isSuccess && (
        <div className="flex items-center justify-between rounded-xl border border-border bg-secondary px-4 py-3 text-sm">
          <span>{createFinding.data.status === 'created' ? 'Finding created.' : 'Existing finding updated.'}</span>
          <Link to="/$organizationSlug/p/$projectSlug/intelligence/findings" params={{ organizationSlug, projectSlug }} className="inline-flex items-center gap-2 font-medium text-[#16931F] hover:underline">
            <FileSearch className="h-4 w-4" />View findings
          </Link>
        </div>
      )}
      {createFinding.isError && <p className="text-sm text-[#8A1C13]">{createFinding.error instanceof Error ? createFinding.error.message : 'Could not create finding.'}</p>}
    </div>
  );
}
