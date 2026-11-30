import "reflect-metadata";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { NodeAdapter, type NestNodeApplication } from "@nestjs/platform-node";
import { ApiKeyAuthenticator } from "@soonwhy/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SourceMapsService } from "../application/source-maps.service";
import { SourceMapsController } from "./source-maps.controller";
import { SourceMapUploadGuard } from "./source-map-upload.guard";

const upload = vi.fn(async (_scope: unknown, _release: string, paths: string[]) => ({ stored: paths.length }));

const KEYS: Record<string, string[]> = {
  "Bearer full": ["ingest", "sourcemaps:write"],
  "Bearer ingest-only": ["ingest"],
};

const authenticate = vi.fn(async (header: string | undefined, options: { scope?: string } = {}) => {
  const scopes = header ? KEYS[header] : undefined;
  if (!scopes) return { ok: false, reason: header ? "invalid" : "missing", message: "bad key" };
  if (options.scope && !scopes.includes(options.scope)) return { ok: false, reason: "scope", message: "needs scope" };
  return { ok: true, key: { organizationId: "org-1", projectId: "project-1", scopes } };
});

Reflect.defineMetadata("design:paramtypes", [SourceMapsService], SourceMapsController);
Reflect.defineMetadata("design:paramtypes", [ApiKeyAuthenticator], SourceMapUploadGuard);

@Module({
  controllers: [SourceMapsController],
  providers: [
    SourceMapUploadGuard,
    { provide: SourceMapsService, useValue: { upload } },
    { provide: ApiKeyAuthenticator, useValue: { authenticate } },
  ],
})
class TestModule {}

let app: NestNodeApplication;
let base = "";

beforeAll(async () => {
  app = await NestFactory.create<NestNodeApplication>(TestModule, new NodeAdapter(), { logger: false });
  await app.listen(0);
  base = (await app.getUrl()).replace("[::1]", "localhost");
});

afterAll(async () => {
  await app.close();
});

beforeEach(() => {
  upload.mockClear();
  authenticate.mockClear();
});

const MAP = JSON.stringify({ version: 3, sources: [], names: [], mappings: "" });

function form(release: string | null, entries: Array<[path: string, content: string | Uint8Array]>): FormData {
  const data = new FormData();
  if (release !== null) data.append("release", release);
  for (const [path, content] of entries) {
    data.append("paths", path);
    data.append("files", new Blob([content as BlobPart]), "map.json");
  }
  return data;
}

const post = (body: FormData, auth?: string) =>
  fetch(`${base}/source-maps`, { method: "POST", body, headers: auth ? { authorization: auth } : {} });

describe("POST /source-maps", () => {
  it("stores uploaded maps with their paths and the key's project", async () => {
    const response = await post(form("1.4.0", [["assets/a.js", MAP], ["assets/b.js", MAP]]), "Bearer full");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ stored: 2 });
    const [scope, release, paths, files] = upload.mock.calls[0] as unknown as [unknown, string, string[], Array<{ buffer: Buffer }>];
    expect(scope).toEqual({ orgId: "org-1", projectId: "project-1" });
    expect(release).toBe("1.4.0");
    expect(paths).toEqual(["assets/a.js", "assets/b.js"]);
    expect(files.map((file) => file.buffer.toString())).toEqual([MAP, MAP]);
  });

  it("accepts a single file with a single path", async () => {
    const response = await post(form("1.4.0", [["assets/a.js", MAP]]), "Bearer full");
    expect(response.status).toBe(200);
    expect(upload.mock.calls[0]![2]).toEqual(["assets/a.js"]);
  });

  it("rejects a missing key before reading the upload", async () => {
    const response = await post(form("1", [["a.js", MAP]]));
    expect(response.status).toBe(401);
    expect(upload).not.toHaveBeenCalled();
  });

  it("rejects an ingest-only key, which is public in browsers", async () => {
    const response = await post(form("1", [["a.js", MAP]]), "Bearer ingest-only");
    expect(response.status).toBe(403);
    expect(upload).not.toHaveBeenCalled();
  });

  it("rejects a map over the size limit", async () => {
    const response = await post(form("1", [["a.js", new Uint8Array(21 * 1024 * 1024)]]), "Bearer full");
    expect(response.status).toBe(413);
    expect(upload).not.toHaveBeenCalled();
  });

  it("rejects more files than one upload may carry", async () => {
    const entries: Array<[string, string]> = Array.from({ length: 21 }, (_, index) => [`a${index}.js`, MAP]);
    const response = await post(form("1", entries), "Bearer full");
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.status).toBeLessThan(500);
    expect(upload).not.toHaveBeenCalled();
  });
});
