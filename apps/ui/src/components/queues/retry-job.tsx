import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '~/components/ui/button';
import { api } from '~/lib/api';
import { COMMAND_STATUS_LABEL, isSettled, latestCommandFor, type QueueCommand } from '~/lib/queue-commands';

interface RetryJobProps {
  projectId: string;
  queue: string;
  jobId: string;
  failedAt: string;
}

export function RetryJob({ projectId, queue, jobId, failedAt }: RetryJobProps) {
  const client = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const key = ['queue-commands', projectId];

  const { data } = useQuery({
    queryKey: key,
    queryFn: () => api.get<{ commands: QueueCommand[] }>(`/queues/commands?projectId=${encodeURIComponent(projectId)}&limit=50`),
    refetchInterval: (query) => {
      const latest = latestCommandFor(query.state.data?.commands ?? [], queue, jobId, failedAt);
      return latest && !isSettled(latest.status) ? 3_000 : false;
    },
  });

  const request = useMutation({
    mutationFn: () => api.post<QueueCommand>('/queues/commands', { projectId, queue, jobId, action: 'retry' }),
    onSuccess: () => {
      setConfirming(false);
      void client.invalidateQueries({ queryKey: key });
    },
  });

  const latest = latestCommandFor(data?.commands ?? [], queue, jobId, failedAt);
  const busy = latest !== undefined && !isSettled(latest.status);

  return (
    <div className="space-y-2 rounded border p-3">
      {latest && (
        <p className="text-xs">
          <span className="font-medium">{COMMAND_STATUS_LABEL[latest.status]}</span>
          {latest.result && <span className="text-muted-foreground"> · {latest.result}</span>}
        </p>
      )}
      {confirming ? (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">This asks your service to move the job back to waiting. It runs again with its original data.</p>
          <div className="flex gap-2">
            <Button size="sm" disabled={request.isPending} onClick={() => request.mutate()}>Retry job</Button>
            <Button size="sm" variant="outline" onClick={() => setConfirming(false)}>Cancel</Button>
          </div>
          {request.isError && <p className="text-xs text-red-600">{request.error instanceof Error ? request.error.message : 'Could not queue the retry'}</p>}
        </div>
      ) : (
        <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirming(true)}>Retry job</Button>
      )}
    </div>
  );
}
