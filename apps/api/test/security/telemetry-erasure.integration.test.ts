import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { QUICKWIT_INDEX_CONFIG, QuickwitService } from "@soonwhy/shared";
import { db } from "../../src/common/db";
import { auditLogs, telemetryErasures } from "../../src/common/db/schema";
import { ProjectsRepository } from "../../src/modules/v1/identity/projects/infrastructure/projects.repository";
import { OrganizationsRepository } from "../../src/modules/v1/identity/organizations/infrastructure/organizations.repository";
import { TelemetryErasureService } from "../../src/modules/v1/telemetry/erasure/application/telemetry-erasure.service";
import { closeDatabase, databaseTestsEnabled, resetDatabase } from "../support/test-database";
import { createOrganization, createProject } from "../support/fixtures";

const enabled = process.env.RUN_QUICKWIT_TESTS === "1" && databaseTestsEnabled;
const baseUrl = (process.env.QUICKWIT_URL ?? "http://localhost:7280").replace(/\/$/, "");

async function ingest(index: string, documents: Record<string, unknown>[]): Promise<void> {
  const response = await fetch(`${baseUrl}/api/v1/${index}/ingest?commit=force`, {
    method: "POST",
    headers: { "content-type": "application/x-ndjson" },
    body: documents.map((document) => JSON.stringify(document)).join("\n"),
  });
  if (!response.ok) throw new Error(`ingest failed: ${response.status}`);
}

const doc = (org: string, project: string) => ({ org_id: org, project_id: project, timestamp: new Date().toISOString(), message: "m", service: "api", level: "info", attributes: {} });

describe.skipIf(!enabled)("erasing a deleted organization's telemetry from a real Quickwit", () => {
  const quickwit = new QuickwitService();
  const run = randomUUID().slice(0, 8);
  const indexes = [`okt214-${run}-a`, `okt214-${run}-b`];
  const service = new TelemetryErasureService(quickwit, undefined, indexes);
  const organizations = new OrganizationsRepository();
  const projectsRepository = new ProjectsRepository();
  const shortMaturity = { ...QUICKWIT_INDEX_CONFIG, indexing_settings: { commit_timeout_secs: 5, merge_policy: { type: "stable_log", maturation_period: "10s" } } };

  beforeAll(async () => {
    await resetDatabase();
    for (const index of indexes) await quickwit.ensureIndex(index, { ...shortMaturity });
  });
  afterAll(closeDatabase);

  async function seed(orgId: string, projectId: string) {
    for (const index of indexes) await ingest(index, [doc(orgId, projectId), doc(orgId, projectId)]);
  }

  async function settle(orgId: string, projectId?: string, rounds = 60): Promise<void> {
    for (let round = 0; round < rounds; round += 1) {
      const row = await service.statusFor(orgId, projectId);
      if (row?.status === "completed" || row?.status === "failed") return;
      await db.update(telemetryErasures).set({ nextAttemptAt: new Date(0) }).where(eq(telemetryErasures.orgId, orgId));
      await service.processDue(new Date());
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  }

  it("removes every index for the deleted organization and leaves another organization alone", async () => {
    const gone = await createOrganization();
    const goneProject = await createProject(gone!.id);
    const kept = await createOrganization();
    const keptProject = await createProject(kept!.id);
    await seed(gone!.id, goneProject!.id);
    await seed(kept!.id, keptProject!.id);
    expect(await service.remainingFor(gone!.id)).toBe(indexes.length * 2);

    await organizations.deleteOrganization(gone!.id, "user-1");
    expect((await service.statusFor(gone!.id))?.status).toBe("pending");

    await settle(gone!.id);

    expect((await service.statusFor(gone!.id))?.status).toBe("completed");
    expect(await service.remainingFor(gone!.id)).toBe(0);
    expect(await service.remainingFor(kept!.id)).toBe(indexes.length * 2);
    expect(await service.statusFor(kept!.id)).toBeUndefined();
  }, 240_000);

  it("audits a completed erasure", async () => {
    const [row] = await db.select().from(telemetryErasures).where(eq(telemetryErasures.status, "completed")).limit(1);
    const events = await db.select().from(auditLogs).where(eq(auditLogs.organizationId, row!.orgId));

    expect(events.map((event) => event.action)).toContain("telemetry.erasure.completed");
  });

  it("does not start before the grace period is over", async () => {
    const org = await createOrganization();
    await seed(org!.id, `p-${randomUUID()}`);
    await organizations.deleteOrganization(org!.id);
    await db.update(telemetryErasures).set({ notBefore: new Date(Date.now() + 3_600_000) }).where(eq(telemetryErasures.orgId, org!.id));

    expect((await service.processDue(new Date())).map((row) => row.orgId)).not.toContain(org!.id);
    expect(await service.remainingFor(org!.id)).toBe(indexes.length * 2);
    expect((await service.statusFor(org!.id))?.status).toBe("pending");

    await db.update(telemetryErasures).set({ notBefore: new Date(Date.now() - 1000) }).where(eq(telemetryErasures.orgId, org!.id));
    const afterGrace = await service.processDue(new Date());
    expect(afterGrace.map((row) => row.orgId)).toContain(org!.id);
    expect((await service.statusFor(org!.id))?.status).toBe("submitted");
  }, 60_000);

  it("retries a failed purge, keeps the reason visible and gives up in the open", async () => {
    const org = await createOrganization();
    await organizations.deleteOrganization(org!.id);
    const broken = new TelemetryErasureService({ ...quickwit, purgeByQuery: async () => { throw new Error("quickwit unreachable"); }, search: quickwit.search.bind(quickwit) } as never);

    for (let round = 0; round < 6; round += 1) await broken.processDue(new Date(Date.now() + (round + 1) * 24 * 3_600_000));
    const row = await broken.statusFor(org!.id);
    const events = await db.select().from(auditLogs).where(eq(auditLogs.organizationId, org!.id));

    expect(row).toMatchObject({ status: "failed", attempts: 5, lastError: "quickwit unreachable" });
    expect(events.map((event) => event.action)).toContain("telemetry.erasure.failed");
  }, 60_000);

  it("does not let deleting the same organization twice request erasure twice", async () => {
    const org = await createOrganization();
    await organizations.deleteOrganization(org!.id);
    await organizations.deleteOrganization(org!.id);

    expect(await db.select().from(telemetryErasures).where(eq(telemetryErasures.orgId, org!.id))).toHaveLength(1);
  });

  it("erases one deleted project and leaves another project of the same organization alone", async () => {
    const org = await createOrganization();
    const gone = await createProject(org!.id);
    const kept = await createProject(org!.id);
    await seed(org!.id, gone!.id);
    await seed(org!.id, kept!.id);

    expect(await projectsRepository.deleteProject(gone!.id, org!.id, "user-1")).toBe(true);
    expect((await service.statusFor(org!.id, gone!.id))?.status).toBe("pending");
    expect(await service.statusFor(org!.id)).toBeUndefined();

    await settle(org!.id, gone!.id);

    expect((await service.statusFor(org!.id, gone!.id))?.status).toBe("completed");
    expect(await service.remainingFor(org!.id, gone!.id)).toBe(0);
    expect(await service.remainingFor(org!.id, kept!.id)).toBe(indexes.length * 2);
  }, 240_000);

  it("does not erase for a project that was not deleted, or twice for the same one", async () => {
    const org = await createOrganization();
    const project = await createProject(org!.id);

    expect(await projectsRepository.deleteProject(`missing-${randomUUID()}`, org!.id)).toBe(false);
    expect(await projectsRepository.deleteProject(project!.id, "another-org")).toBe(false);
    expect(await projectsRepository.deleteProject(project!.id, org!.id)).toBe(true);
    expect(await projectsRepository.deleteProject(project!.id, org!.id)).toBe(false);

    expect(await db.select().from(telemetryErasures).where(eq(telemetryErasures.orgId, org!.id))).toHaveLength(1);
  });

  it("keeps a project request and an organization request side by side", async () => {
    const org = await createOrganization();
    const project = await createProject(org!.id);
    await projectsRepository.deleteProject(project!.id, org!.id);
    await organizations.deleteOrganization(org!.id);

    const rows = await db.select().from(telemetryErasures).where(eq(telemetryErasures.orgId, org!.id));
    expect(rows.map((row) => row.projectId).sort()).toEqual(["", project!.id].sort());
  });
});
