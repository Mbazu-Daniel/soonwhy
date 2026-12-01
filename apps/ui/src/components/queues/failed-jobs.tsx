import { useQuery } from '@tanstack/react-query';
import { api } from '~/lib/api';
import { Skeleton } from '~/components/ui/skeleton';
import type { FailedJob } from '~/lib/queues';

interface FailedJobsResponse {
  jobs: FailedJob[];
}

interface FailedJobsProps {
  projectId: string;
  queue: string;
  range: string;
  from: string;
  to: string;
}

export function FailedJobs({ projectId, queue, range, from, to }: FailedJobsProps) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['queue-failed-jobs', projectId, queue, range],
    queryFn: () =>
      api.get<FailedJobsResponse>(
        `/metrics/queues/failed-jobs?projectId=${encodeURIComponent(projectId)}&queue=${encodeURIComponent(queue)}&from=${from}&to=${to}&limit=25`,
      ),
  });

  if (isLoading) return <Skeleton className="h-24 w-full" />;
  if (isError) return <p className="text-sm text-muted-foreground">Could not load failed jobs.</p>;

  const jobs = data?.jobs ?? [];
  if (jobs.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No failed jobs reported. Call monitorWorker(worker, {'{ client }'}) to capture them.
      </p>
    );
  }

  return (
    <ul className="divide-y divide-border rounded-lg border border-border">
      {jobs.map((job) => (
        <li key={`${job.timestamp}-${job.jobId}`} className="space-y-1 px-4 py-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium">{job.jobName || 'job'} <span className="text-muted-foreground">#{job.jobId}</span></span>
            <span className="text-xs text-muted-foreground">
              attempt {job.attemptsMade}/{job.maxAttempts} · {job.willRetry ? 'will retry' : 'gave up'} · {new Date(job.timestamp).toLocaleString()}
            </span>
          </div>
          <p className="break-words text-muted-foreground">{job.failedReason || 'No reason recorded'}</p>
          {job.jobData && <pre className="max-h-24 overflow-auto rounded bg-muted p-2 text-xs">{job.jobData}</pre>}
        </li>
      ))}
    </ul>
  );
}
