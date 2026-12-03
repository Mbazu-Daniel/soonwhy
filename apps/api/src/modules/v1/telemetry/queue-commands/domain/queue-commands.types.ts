import type { QUEUE_COMMAND_ACTIONS } from "./queue-commands.constants";

export type QueueCommandAction = (typeof QUEUE_COMMAND_ACTIONS)[number];

export type QueueCommandStatus = "pending" | "claimed" | "succeeded" | "failed" | "expired";

export interface QueueCommand {
  id: string;
  queue: string;
  jobId: string;
  action: QueueCommandAction;
  status: QueueCommandStatus;
  requestedBy: string;
  requestedAt: string;
  claimedAt: string | null;
  completedAt: string | null;
  result: string | null;
}

export interface QueueCommandScope {
  orgId: string;
  projectId: string;
}
