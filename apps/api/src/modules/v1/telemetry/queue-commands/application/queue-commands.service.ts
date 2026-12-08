import { ConflictException, HttpException, HttpStatus, Injectable, NotFoundException } from "@nestjs/common";
import { ProjectsRepository } from "../../../identity/projects/infrastructure/projects.repository";
import { expiryCutoff, hasRoomForCommand, outcomeStatus, trimResult } from "../domain/queue-commands";
import { DEFAULT_COMMAND_LIST_LIMIT, MAX_CLAIMED_COMMANDS } from "../domain/queue-commands.constants";
import { claimPending, completeCommand, countPending, expireStale, findOpen, insertCommand, listCommands } from "../infrastructure/queue-commands.store";
import type { QueueCommandRow } from "../../../../../common/db/schema/queue-commands";
import type { QueueCommand, QueueCommandAction, QueueCommandScope, QueueCommandStatus } from "../domain/queue-commands.types";

function toCommand(row: QueueCommandRow): QueueCommand {
  return {
    id: row.id,
    queue: row.queue,
    jobId: row.jobId,
    action: row.action as QueueCommandAction,
    status: row.status as QueueCommandStatus,
    requestedBy: row.requestedBy,
    requestedAt: row.requestedAt.toISOString(),
    claimedAt: row.claimedAt?.toISOString() ?? null,
    completedAt: row.completedAt?.toISOString() ?? null,
    result: row.result,
  };
}

@Injectable()
export class QueueCommandsService {
  constructor(private readonly projects: ProjectsRepository) {}

  async request(scope: QueueCommandScope, input: { queue: string; jobId: string; action: QueueCommandAction }, userId: string): Promise<QueueCommand> {
    const project = await this.projects.getProjectById(scope.projectId, scope.orgId);
    if (!project) throw new NotFoundException("Project not found");
    await expireStale(scope, expiryCutoff(new Date()));
    if (await findOpen(scope, input.queue, input.jobId, input.action)) throw new ConflictException("This command is already waiting to run");
    if (!hasRoomForCommand(await countPending(scope))) throw new HttpException("Too many commands are waiting. Try again once they run.", HttpStatus.TOO_MANY_REQUESTS);
    return toCommand(await insertCommand(scope, { ...input, requestedBy: userId }));
  }

  async list(scope: QueueCommandScope, limit = DEFAULT_COMMAND_LIST_LIMIT): Promise<{ commands: QueueCommand[] }> {
    const project = await this.projects.getProjectById(scope.projectId, scope.orgId);
    if (!project) throw new NotFoundException("Project not found");
    await expireStale(scope, expiryCutoff(new Date()));
    return { commands: (await listCommands(scope, limit)).map(toCommand) };
  }

  async claim(scope: QueueCommandScope): Promise<{ commands: Pick<QueueCommand, "id" | "queue" | "jobId" | "action">[] }> {
    await expireStale(scope, expiryCutoff(new Date()));
    const rows = await claimPending(scope, MAX_CLAIMED_COMMANDS);
    return { commands: rows.map(({ id, queue, jobId, action }) => ({ id, queue, jobId, action: action as QueueCommandAction })) };
  }

  async report(scope: QueueCommandScope, id: string, input: { ok: boolean; message?: string }): Promise<{ recorded: true }> {
    const recorded = await completeCommand(scope, id, outcomeStatus(input.ok), trimResult(input.message));
    if (!recorded) throw new NotFoundException("No claimed command with that id");
    return { recorded: true };
  }
}
