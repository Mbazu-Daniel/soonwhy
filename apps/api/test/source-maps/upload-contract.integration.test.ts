import "reflect-metadata";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { NodeAdapter, type NestNodeApplication } from "@nestjs/platform-node";
import { ApiKeyAuthenticator } from "@soonwhy/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { uploadSourceMaps } from "../../../../sdk/node/src/node/sourcemaps";
import { SourceMapsService } from "../../src/modules/v1/telemetry/source-maps/application/source-maps.service";
import { resolveStack } from "../../src/modules/v1/telemetry/source-maps/domain/source-map-resolver";
import { SourceMapsController } from "../../src/modules/v1/telemetry/source-maps/presentation/source-maps.controller";
import { SourceMapUploadGuard } from "../../src/modules/v1/telemetry/source-maps/presentation/source-map-upload.guard";
import { createOrganization, createProject } from "../support/fixtures";
import { closeDatabase, databaseTestsEnabled, resetDatabase } from "../support/test-database";

const MAP = JSON.stringify({ version: 3, sources: ["src/cart.ts"], sourcesContent: ["const x = 1;"], names: [], mappings: "AAAA" });

const target = { organizationId: "", projectId: "" };

Reflect.defineMetadata("design:paramtypes", [SourceMapsService], SourceMapsController);
Reflect.defineMetadata("design:paramtypes", [ApiKeyAuthenticator], SourceMapUploadGuard);

const authenticator = {
  authenticate: async (header: string | undefined, options: { scope?: string } = {}) => {
    if (header !== "Bearer upload-key") return { ok: false, reason: "invalid", message: "bad key" };
    const scopes = ["sourcemaps:write"];
    if (options.scope && !scopes.includes(options.scope)) return { ok: false, reason: "scope", message: "scope" };
    return { ok: true, key: { ...target, scopes } };
  },
};

@Module({
  controllers: [SourceMapsController],
  providers: [SourceMapUploadGuard, SourceMapsService, { provide: ApiKeyAuthenticator, useValue: authenticator }],
})
class ContractModule {}

describe.skipIf(!databaseTestsEnabled)("SDK upload client against the real endpoint", () => {
  let app: NestNodeApplication;
  let apiUrl = "";
  let dir = "";
  const service = new SourceMapsService();

  beforeAll(async () => {
    if (!databaseTestsEnabled) return;
    app = await NestFactory.create<NestNodeApplication>(ContractModule, new NodeAdapter(), { logger: false });
    app.setGlobalPrefix("api/v1");
    await app.listen(0);
    apiUrl = (await app.getUrl()).replace("[::1]", "localhost");
  });

  beforeEach(async () => {
    await resetDatabase();
    const organization = await createOrganization();
    const project = await createProject(organization!.id);
    target.organizationId = organization!.id;
    target.projectId = project!.id;
    dir = await mkdtemp(join(tmpdir(), "soonwhy-contract-"));
    await mkdir(join(dir, "assets"), { recursive: true });
    await writeFile(join(dir, "assets", "main.abc123.js.map"), MAP);
  });

  afterAll(async () => {
    await app?.close();
    await closeDatabase();
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  it("uploads from a build directory and resolves a browser stack from what was stored", async () => {
    const result = await uploadSourceMaps({ apiKey: "upload-key", apiUrl, release: "1.4.0", dir, retryDelayMs: 1 });
    expect(result.uploaded).toBe(1);

    const stack = "Error: boom\n    at a (https://cdn.example.com/assets/main.abc123.js:1:1)";
    const files = await service.forRelease({ orgId: target.organizationId, projectId: target.projectId }, "1.4.0", [
      "https://cdn.example.com/assets/main.abc123.js",
    ]);
    const resolved = resolveStack(stack, files);
    expect(resolved.frames[0]).toMatchObject({ source: "src/cart.ts", line: 1 });
    expect(resolved.frames[0]!.context!.text).toBe("const x = 1;");
  });

  it("is refused with a clear message when the key is wrong", async () => {
    await expect(uploadSourceMaps({ apiKey: "wrong", apiUrl, release: "1.4.0", dir, retryDelayMs: 1 })).rejects.toThrow(/rejected \(401\)/);
  });
});
