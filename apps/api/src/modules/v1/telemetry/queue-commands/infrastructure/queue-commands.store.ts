import { and, desc, eq, inArray, lt, sql } from "drizzle-orm";
import { db } from "../../../../../common/db";
import { queueCommands, type QueueCommandRow } from "../../../../../common/db/schema/queue-commands";
import type { QueueCommandAction, QueueCommandScope, QueueCommandStatus } from "../domain/queue-commands.types";

const scopeWhere = (scope: QueueCommandScope) => and(eq(queueCommands.orgId, scope.orgId), eq(queueCommands.projectId, scope.projectId));

export async function expireStale(scope: QueueCommandScope, cutoff: Date): Promise<void> {
  await db
    .update(queueCommands)
    .set({ status: "expired", completedAt: new Date(), result: "Not picked up before it expired" })
    .where(and(scopeWhere(scope), inArray(queueCommands.status, ["pending", "claimed"]), lt(queueCommands.requestedAt, cutoff)));
}

export async function countPending(scope: QueueCommandScope): Promise<number> {
  const [row] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(queueCommands)
    .where(and(scopeWhere(scope), inArray(queueCommands.status, ["pending", "claimed"])));
  return row?.total ?? 0;
}

export async function findOpen(scope: QueueCommandScope, queue: string, jobId: string, action: QueueCommandAction): Promise<QueueCommandRow | undefined> {
  const [row] = await db
    .select()
    .from(queueCommands)
    .where(and(scopeWhere(scope), eq(queueCommands.queue, queue), eq(queueCommands.jobId, jobId), eq(queueCommands.action, action), inArray(queueCommands.status, ["pending", "claimed"])))
    .limit(1);
  return row;
}

export async function insertCommand(scope: QueueCommandScope, input: { queue: string; jobId: string; action: QueueCommandAction; requestedBy: string }): Promise<QueueCommandRow> {
  const [row] = await db.insert(queueCommands).values({ ...scope, ...input }).returning();
  return row!;
}

export async function listCommands(scope: QueueCommandScope, limit: number): Promise<QueueCommandRow[]> {
  return db.select().from(queueCommands).where(scopeWhere(scope)).orderBy(desc(queueCommands.requestedAt)).limit(limit);
}

export async function claimPending(scope: QueueCommandScope, limit: number): Promise<QueueCommandRow[]> {
  return db.transaction(async (tx) => {
    const pending = await tx
      .select({ id: queueCommands.id })
      .from(queueCommands)
      .where(and(scopeWhere(scope), eq(queueCommands.status, "pending")))
      .orderBy(queueCommands.requestedAt)
      .limit(limit)
      .for("update", { skipLocked: true });
    if (pending.length === 0) return [];
    return tx
      .update(queueCommands)
      .set({ status: "claimed", claimedAt: new Date() })
      .where(inArray(queueCommands.id, pending.map((row) => row.id)))
      .returning();
  });
}

export async function completeCommand(scope: QueueCommandScope, id: string, status: QueueCommandStatus, result: string | null): Promise<boolean> {
  const rows = await db
    .update(queueCommands)
    .set({ status, result, completedAt: new Date() })
    .where(and(scopeWhere(scope), eq(queueCommands.id, id), eq(queueCommands.status, "claimed")))
    .returning({ id: queueCommands.id });
  return rows.length > 0;
}
