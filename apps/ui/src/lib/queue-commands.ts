export type QueueCommandStatus = 'pending' | 'claimed' | 'succeeded' | 'failed' | 'expired';

export interface QueueCommand {
  id: string;
  queue: string;
  jobId: string;
  action: 'retry';
  status: QueueCommandStatus;
  requestedAt: string;
  result: string | null;
}

export const COMMAND_STATUS_LABEL: Record<QueueCommandStatus, string> = {
  pending: 'Waiting for your service to pick it up',
  claimed: 'Running',
  succeeded: 'Retried',
  failed: 'Failed',
  expired: 'Expired before your service picked it up',
};

export function isSettled(status: QueueCommandStatus): boolean {
  return status === 'succeeded' || status === 'failed' || status === 'expired';
}

export function latestCommandFor(commands: QueueCommand[], queue: string, jobId: string, failedAt?: string): QueueCommand | undefined {
  const since = failedAt ? new Date(failedAt).getTime() : 0;
  return commands
    .filter((command) => command.queue === queue && command.jobId === jobId)
    .filter((command) => !isSettled(command.status) || new Date(command.requestedAt).getTime() >= since)
    .sort((a, b) => b.requestedAt.localeCompare(a.requestedAt))[0];
}
