import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '~/lib/api';
import { Skeleton } from '~/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '~/components/ui/tabs';
import { attemptSummary, jobKey, jobTitle, timingSummary, type JobRow } from '~/lib/queue-jobs';
import type { CompletedJob, FailedJob } from '~/lib/queues';
import { maskProtectedValues } from '~/lib/protected-values';
import { JobDetailDialog } from './job-detail-dialog';

type Outcome = JobRow['outcome'];

interface QueueJobsProps {
  projectId: string;
  queue: string;
  range: string;
  from: string;
  to: string;
}

const ENDPOINT: Record<Outcome, string> = {
  failed: '/metrics/queues/failed-jobs',
  completed: '/metrics/queues/completed-jobs',
};

const EMPTY_HINT: Record<Outcome, string> = {
  failed: 'No failed jobs reported. Call monitorWorker(worker, { client }) to capture them.',
  completed: 'No completed jobs recorded. Completed jobs are off by default; call monitorWorker(worker, { client, captureCompleted: true }).',
};

export function QueueJobs({ projectId, queue, range, from, to }: QueueJobsProps) {
  const [outcome, setOutcome] = useState<Outcome>('failed');
  const [selected, setSelected] = useState<JobRow | null>(null);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['queue-jobs', outcome, projectId, queue, range],
    queryFn: () =>
      api.get<{ jobs: Array<FailedJob | CompletedJob> }>(
        `${ENDPOINT[outcome]}?projectId=${encodeURIComponent(projectId)}&queue=${encodeURIComponent(queue)}&from=${from}&to=${to}&limit=25`,
      ),
  });

  const rows = (data?.jobs ?? []).map((job) => ({ outcome, job }) as JobRow);

  return (
    <div className="space-y-3">
      <Tabs value={outcome} onValueChange={(value) => setOutcome(value as Outcome)}>
        <TabsList>
          <TabsTrigger value="failed">Failed</TabsTrigger>
          <TabsTrigger value="completed">Completed</TabsTrigger>
        </TabsList>
      </Tabs>
      {isLoading && <Skeleton className="h-24 w-full" />}
      {isError && <p className="text-sm text-muted-foreground">Could not load {outcome} jobs.</p>}
      {!isLoading && !isError && rows.length === 0 && <p className="text-sm text-muted-foreground">{EMPTY_HINT[outcome]}</p>}
      {rows.length > 0 && (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {rows.map((row) => (
            <li key={jobKey(row)}>
              <button type="button" onClick={() => setSelected(row)} className="w-full space-y-1 px-4 py-3 text-left text-sm hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">{jobTitle(row)}</span>
                  <span className="text-xs text-muted-foreground">
                    {row.outcome === 'failed' ? `${attemptSummary(row.job)} · ` : ''}
                    {new Date(row.job.timestamp).toLocaleString()}
                  </span>
                </div>
                {row.outcome === 'failed' && <p className="break-words text-muted-foreground">{maskProtectedValues(row.job.failedReason || 'No reason recorded')}</p>}
                {timingSummary(row.job) && <p className="text-xs text-muted-foreground">{timingSummary(row.job)}</p>}
              </button>
            </li>
          ))}
        </ul>
      )}
      <JobDetailDialog row={selected} projectId={projectId} onClose={() => setSelected(null)} />
    </div>
  );
}
