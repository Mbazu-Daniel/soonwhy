import { COMMAND_TTL_MS, MAX_COMMAND_RESULT_LENGTH, MAX_PENDING_COMMANDS } from "./queue-commands.constants";
import type { QueueCommandStatus } from "./queue-commands.types";

export function isExpired(requestedAt: Date, now: Date): boolean {
  return now.getTime() - requestedAt.getTime() > COMMAND_TTL_MS;
}

export function expiryCutoff(now: Date): Date {
  return new Date(now.getTime() - COMMAND_TTL_MS);
}

export function hasRoomForCommand(pendingCount: number): boolean {
  return pendingCount < MAX_PENDING_COMMANDS;
}

export function outcomeStatus(ok: boolean): QueueCommandStatus {
  return ok ? "succeeded" : "failed";
}

export function trimResult(message: string | undefined): string | null {
  const trimmed = message?.trim();
  return trimmed ? trimmed.slice(0, MAX_COMMAND_RESULT_LENGTH) : null;
}
