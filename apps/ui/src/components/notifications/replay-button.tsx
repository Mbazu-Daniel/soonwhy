import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '~/components/ui/button';
import { api } from '~/lib/api';

interface ReplayOutcome {
  status: 'sent' | 'failed';
  error?: string;
}

export function ReplayButton({ projectId, logId }: { projectId: string; logId: string }) {
  const queryClient = useQueryClient();
  const replay = useMutation({
    mutationFn: () => api.post<ReplayOutcome>(`/projects/${projectId}/notifications/logs/${logId}/replay`),
    onSuccess: (outcome) => {
      if (outcome.status === 'sent') toast.success('Notification delivered');
      else toast.error(outcome.error ? `Replay failed: ${outcome.error}` : 'Replay failed');
      void queryClient.invalidateQueries({ queryKey: ['notification-logs', projectId] });
      void queryClient.invalidateQueries({ queryKey: ['webhook-health', projectId] });
    },
    onError: () => toast.error('Could not replay the notification'),
  });

  return (
    <Button variant="outline" size="sm" disabled={replay.isPending} onClick={() => replay.mutate()}>
      {replay.isPending ? 'Replaying…' : 'Replay'}
    </Button>
  );
}
