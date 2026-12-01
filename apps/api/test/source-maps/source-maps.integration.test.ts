import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "../../src/common/db";
import { projects, sourceMaps } from "../../src/common/db/schema";
import { SourceMapsService } from "../../src/modules/v1/telemetry/source-maps/application/source-maps.service";
import { resolveStack } from "../../src/modules/v1/telemetry/source-maps/domain/source-map-resolver";
import { createOrganization, createProject } from "../support/fixtures";
import { closeDatabase, databaseTestsEnabled, resetDatabase } from "../support/test-database";

const MAP = JSON.stringify({ version: 3, sources: ["src/a.ts"], sourcesContent: ["const x = 1;"], names: [], mappings: "AAAA" });
const file = (content: string) => ({ buffer: Buffer.from(content), size: Buffer.byteLength(content) });

describe.skipIf(!databaseTestsEnabled)("source maps against Postgres", () => {
  const service = new SourceMapsService();

  beforeEach(resetDatabase);
  afterAll(closeDatabase);

  async function scopeOf() {
    const organization = await createOrganization();
    const project = await createProject(organization!.id);
    return { orgId: organization!.id, projectId: project!.id };
  }

  it("stores a map gzipped and reads it back identical", async () => {
    const scope = await scopeOf();
    await service.upload(scope, "1.0", ["assets/main.js.map"], [file(MAP)]);
    const [row] = await db.select().from(sourceMaps).where(eq(sourceMaps.projectId, scope.projectId));
    expect(row!.content).not.toContain("sourcesContent");
    const loaded = await service.forRelease(scope, "1.0", ["https://cdn.example.com/assets/main.js.map"]);
    expect(loaded.get("assets/main.js.map")).toBe(MAP);
  });

  it("resolves a real stack end to end through the store", async () => {
    const scope = await scopeOf();
    await service.upload(scope, "1.0", ["assets/main.js"], [file(MAP)]);
    const stack = "Error: x\n    at a (https://cdn.example.com/assets/main.js:1:1)";
    const files = await service.forRelease(scope, "1.0", ["https://cdn.example.com/assets/main.js"]);
    expect(resolveStack(stack, files).frames[0]).toMatchObject({ source: "src/a.ts", line: 1 });
  });

  it("replaces a map uploaded again for the same release and path", async () => {
    const scope = await scopeOf();
    const next = JSON.stringify({ version: 3, sources: ["src/b.ts"], names: [], mappings: "AAAA" });
    await service.upload(scope, "1.0", ["assets/main.js"], [file(MAP)]);
    await service.upload(scope, "1.0", ["assets/main.js"], [file(next)]);
    const rows = await db.select().from(sourceMaps).where(eq(sourceMaps.projectId, scope.projectId));
    expect(rows).toHaveLength(1);
    expect((await service.forRelease(scope, "1.0", ["assets/main.js"])).get("assets/main.js")).toBe(next);
  });

  it("keeps releases apart", async () => {
    const scope = await scopeOf();
    await service.upload(scope, "1.0", ["assets/main.js"], [file(MAP)]);
    expect((await service.forRelease(scope, "2.0", ["assets/main.js"])).size).toBe(0);
  });

  it("never serves another project's maps, even for the same release and path", async () => {
    const owner = await scopeOf();
    const other = await scopeOf();
    await service.upload(owner, "1.0", ["assets/main.js"], [file(MAP)]);
    expect((await service.forRelease(other, "1.0", ["assets/main.js"])).size).toBe(0);
    await service.upload(other, "1.0", ["assets/main.js"], [file(JSON.stringify({ version: 3, sources: ["theirs.ts"], names: [], mappings: "AAAA" }))]);
    expect((await service.forRelease(owner, "1.0", ["assets/main.js"])).get("assets/main.js")).toBe(MAP);
  });

  it("loads only the maps a stack points at", async () => {
    const scope = await scopeOf();
    await service.upload(scope, "1.0", ["assets/a.js", "assets/b.js"], [file(MAP), file(MAP)]);
    const loaded = await service.forRelease(scope, "1.0", ["https://cdn.example.com/assets/a.js"]);
    expect([...loaded.keys()]).toEqual(["assets/a.js"]);
  });

  it("removes a project's maps when the project is deleted", async () => {
    const scope = await scopeOf();
    await service.upload(scope, "1.0", ["assets/a.js"], [file(MAP)]);
    await db.delete(projects).where(eq(projects.id, scope.projectId));
    expect(await db.select().from(sourceMaps).where(eq(sourceMaps.projectId, scope.projectId))).toHaveLength(0);
  });
});
