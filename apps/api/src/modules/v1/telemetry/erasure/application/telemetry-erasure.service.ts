import { Injectable, Logger, Optional } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { QuickwitService } from "@soonwhy/shared";
import { and, asc, eq, inArray, lte } from "drizzle-orm";
import { recordAuditEvent } from "../../../../../common/audit-logs";
import { CronLeaseService } from "../../../../../common/cron/cron-lease.service";
import { db } from "../../../../../common/db";
import { telemetryErasures } from "../../../../../common/db/schema";
import {
  ERASURE_AUDIT,
  ERASURE_BATCH_SIZE,
  ERASURE_INDEXES,
  ERASURE_LEASE_MS,
  ERASURE_STATUS,
} from "../domain/erasure.constants";
import { erasureQuery } from "../domain/erasure.query";
import { failedAttempt, nextStep, submitted } from "../domain/erasure.rules";
import type { ErasureOutcome } from "../domain/erasure.types";

type ErasureRow = typeof telemetryErasures.$inferSelect;

@Injectable()
export class TelemetryErasureService {
  private readonly logger = new Logger(TelemetryErasureService.name);

  constructor(
    private readonly quickwit: QuickwitService,
    @Optional() private readonly lease?: CronLeaseService,
    @Optional() private readonly indexes: readonly string[] = ERASURE_INDEXES,
  ) {}

  @Cron(CronExpression.EVERY_5_MINUTES)
  async runScheduled(): Promise<void> {
    if (!this.lease) {
      await this.processDue();
      return;
    }
    await this.lease.runExclusive("telemetry-erasure", ERASURE_LEASE_MS, async () => {
      await this.processDue();
    });
  }

  async processDue(now = new Date()): Promise<ErasureRow[]> {
    const due = await db
      .select()
      .from(telemetryErasures)
      .where(
        and(
          inArray(telemetryErasures.status, [ERASURE_STATUS.pending, ERASURE_STATUS.submitted]),
          lte(telemetryErasures.notBefore, now),
          lte(telemetryErasures.nextAttemptAt, now),
        ),
      )
      .orderBy(asc(telemetryErasures.requestedAt))
      .limit(ERASURE_BATCH_SIZE);

    const processed: ErasureRow[] = [];
    for (const row of due) processed.push(await this.processOne(row, now));
    return processed;
  }

  async statusFor(orgId: string, projectId?: string | null): Promise<ErasureRow | undefined> {
    const [row] = await db
      .select()
      .from(telemetryErasures)
      .where(and(eq(telemetryErasures.orgId, orgId), eq(telemetryErasures.projectId, projectId ?? "")))
      .limit(1);
    return row;
  }

  async remainingFor(orgId: string, projectId?: string | null): Promise<number> {
    const query = erasureQuery(orgId, projectId);
    const counts = await Promise.all(
      this.indexes.map(async (indexId) => (await this.quickwit.search(indexId, { query, maxHits: 0 })).num_hits),
    );
    return counts.reduce((sum, count) => sum + count, 0);
  }

  private async processOne(row: ErasureRow, now: Date): Promise<ErasureRow> {
    try {
      const remaining = row.status === ERASURE_STATUS.submitted ? await this.remainingFor(row.orgId, row.projectId) : undefined;
      const step = nextStep(row, remaining, now);

      if (step.action === "complete") return await this.complete(row, now);
      if (step.action === "wait") return await this.save(row, { nextAttemptAt: step.nextAttemptAt });
      if (step.action === "give_up") return await this.fail(row, step.reason, now);

      await this.submit(row.orgId, row.projectId);
      return await this.save(row, { ...submitted(row, now), submittedAt: now });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Telemetry erasure for ${row.orgId} failed: ${message}`);
      const outcome = failedAttempt(row, message, now);
      if (outcome.failedForGood) return this.fail(row, message, now, outcome);
      return this.save(row, outcome);
    }
  }

  private async submit(orgId: string, projectId: string): Promise<void> {
    const query = erasureQuery(orgId, projectId);
    for (const indexId of this.indexes) await this.quickwit.purgeByQuery(indexId, query);
  }

  private async complete(row: ErasureRow, now: Date): Promise<ErasureRow> {
    const saved = await this.save(row, { status: ERASURE_STATUS.completed, completedAt: now, lastError: null });
    await recordAuditEvent({
      organizationId: row.orgId,
      action: ERASURE_AUDIT.completed,
      metadata: { projectId: row.projectId || null, attempts: row.attempts, requestedAt: row.requestedAt.toISOString() },
    });
    return saved;
  }

  private async fail(row: ErasureRow, message: string, now: Date, outcome?: ErasureOutcome): Promise<ErasureRow> {
    const saved = await this.save(row, {
      status: ERASURE_STATUS.failed,
      lastError: message,
      ...(outcome ? { attempts: outcome.attempts, nextAttemptAt: outcome.nextAttemptAt } : { nextAttemptAt: now }),
    });
    await recordAuditEvent({
      organizationId: row.orgId,
      action: ERASURE_AUDIT.failed,
      metadata: { projectId: row.projectId || null, attempts: saved.attempts, error: message },
    });
    return saved;
  }

  private async save(row: ErasureRow, changes: Partial<ErasureRow>): Promise<ErasureRow> {
    const [saved] = await db
      .update(telemetryErasures)
      .set(changes)
      .where(eq(telemetryErasures.id, row.id))
      .returning();
    return saved ?? row;
  }
}
