import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { QUICKWIT_INDEX_CONFIG, QUICKWIT_INDEXES, QuickwitService } from "@soonwhy/shared";
import { TelemetryQueryService } from "../../src/common/telemetry/telemetry-query.service";
import { LogsService } from "../../src/modules/v1/telemetry/logs/application/logs.service";
import { LogsRepository } from "../../src/modules/v1/telemetry/logs/infrastructure/logs.repository";

const enabled = process.env.RUN_QUICKWIT_TESTS === "1";
const baseUrl = (process.env.QUICKWIT_URL ?? "http://localhost:7280").replace(/\/$/, "");
const attackerOrg = `it-attacker-${randomUUID()}`;
const attackerProject = `it-attacker-project-${randomUUID()}`;
const victimOrg = `it-victim-${randomUUID()}`;
const victimProject = `it-victim-project-${randomUUID()}`;
const sameOrgOtherProject = `it-other-project-${randomUUID()}`;
const now = Date.now();
const window = { from: new Date(now - 3_600_000).toISOString(), to: new Date(now + 3_600_000).toISOString() };

function line(org: string, project: string, message: string) {
  return { org_id: org, project_id: project, timestamp: new Date(now).toISOString(), message, service: "api", level: "info", attributes: {} };
}

async function ingest(documents: Record<string, unknown>[]): Promise<void> {
  const response = await fetch(`${baseUrl}/api/v1/${QUICKWIT_INDEXES.logs}/ingest?commit=force`, {
    method: "POST",
    headers: { "content-type": "application/x-ndjson" },
    body: documents.map((document) => JSON.stringify(document)).join("\n"),
  });
  if (!response.ok) throw new Error(`ingest failed: ${response.status}`);
}

describe.skipIf(!enabled)("tenant isolation of log search against a real Quickwit", () => {
  const quickwit = new QuickwitService();
  const logs = new LogsRepository(new TelemetryQueryService(quickwit));
  const service = new LogsService(logs);

  beforeAll(async () => {
    for (const index of Object.values(QUICKWIT_INDEXES)) await quickwit.ensureIndex(index, { ...QUICKWIT_INDEX_CONFIG });
    await ingest([
      line(attackerOrg, attackerProject, "attacker own line"),
      line(victimOrg, victimProject, "victim secret line"),
      line(attackerOrg, sameOrgOtherProject, "same org other project line"),
    ]);
  }, 60_000);

  const search = async (q: string) => {
    const result = await logs.queryLogs({ orgId: attackerOrg, projectId: attackerProject, ...window, level: "all", service: "", q, limit: 50, offset: 0 });
    return result.rows.map((row) => row.message);
  };

  it("returns the attacker's own lines for a normal search", async () => {
    expect(await search("attacker")).toEqual(["attacker own line"]);
  });

  const payloads: Array<[string, string]> = [
    ["closing the group and ORing another org", `x)) OR ((org_id:"${victimOrg}"`],
    ["a wildcard on the tenant field", "org_id:*"],
    ["OR of everything", "* OR message:secret"],
    ["a negated own tenant", `NOT org_id:"${attackerOrg}"`],
    ["an OR of the victim project", `message:nothing OR project_id:"${victimProject}"`],
    ["another project in the same org", `project_id:"${sameOrgOtherProject}"`],
  ];

  const throughService = async (q: string) => {
    const result = await service.getLogs(attackerOrg, { projectId: attackerProject, ...window, level: "all", service: "", q, limit: 50 } as never);
    return result.data.map((row) => row.message);
  };

  for (const [name, q] of payloads) {
    it(`the service path never returns another tenant's lines: ${name}`, async () => {
      const messages = await throughService(q).catch(() => [] as Array<string | undefined>);
      expect(messages).not.toContain("victim secret line");
      expect(messages).not.toContain("same org other project line");
    });

    it(`never returns another tenant's lines: ${name}`, async () => {
      const messages = await search(q).catch(() => [] as Array<string | undefined>);
      expect(messages).not.toContain("victim secret line");
      expect(messages).not.toContain("same org other project line");
    });
  }
});
