import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ResolvedConfig } from "vite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { soonwhySourceMaps } from "./sourcemaps.js";

const MAP = JSON.stringify({ version: 3, sources: [], names: [], mappings: "" });

let root = "";
let server: http.Server;
let base = "";
let requests: Array<{ authorization: string | undefined; bytes: number }> = [];
let status = 200;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "soonwhy-vite-"));
  await mkdir(join(root, "dist", "assets"), { recursive: true });
  await writeFile(join(root, "dist", "assets", "main.js.map"), MAP);
  requests = [];
  status = 200;
  server = http.createServer((request, response) => {
    let bytes = 0;
    request.on("data", (chunk: Buffer) => (bytes += chunk.length));
    request.on("end", () => {
      requests.push({ authorization: request.headers.authorization, bytes });
      response.writeHead(status);
      response.end("{}");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  await rm(root, { recursive: true, force: true });
});

const logger = () => ({ warn: vi.fn() });

function boot(options: Partial<Parameters<typeof soonwhySourceMaps>[0]> = {}, log = logger()) {
  const plugin = soonwhySourceMaps({ apiKey: "k", apiUrl: base, release: "1.4.0", ...options });
  (plugin.configResolved as (config: ResolvedConfig) => void)({ root, build: { outDir: "dist" }, logger: log } as unknown as ResolvedConfig);
  return { plugin, log, close: () => (plugin.closeBundle as () => Promise<void>)() };
}

describe("soonwhySourceMaps", () => {
  it("turns on hidden source maps when the build has not chosen", () => {
    const { plugin } = boot();
    const config = plugin.config as (config: unknown) => unknown;
    expect(config({})).toEqual({ build: { sourcemap: "hidden" } });
    expect(config({ build: { sourcemap: true } })).toBeUndefined();
    expect(config({ build: { sourcemap: "inline" } })).toBeUndefined();
  });

  it("uploads the built maps with the key after the build", async () => {
    await boot().close();
    expect(requests).toHaveLength(1);
    expect(requests[0]!.authorization).toBe("Bearer k");
  });

  it("deletes the map files after upload when asked", async () => {
    await boot({ deleteAfterUpload: true }).close();
    expect(await readdir(join(root, "dist", "assets"))).toEqual([]);
  });

  it("warns instead of failing the build when the upload fails", async () => {
    status = 403;
    const { close, log } = boot();
    await expect(close()).resolves.toBeUndefined();
    expect(log.warn).toHaveBeenCalledWith(expect.stringContaining("will stay minified"));
  });

  it("fails the build on upload errors when failOnError is set", async () => {
    status = 403;
    await expect(boot({ failOnError: true }).close()).rejects.toThrow(/\[Soonwhy\].*403/);
  });

  it("does nothing when disabled", async () => {
    const { plugin, close } = boot({ enabled: false });
    expect((plugin.config as (config: unknown) => unknown)({})).toBeUndefined();
    await close();
    expect(requests).toHaveLength(0);
  });
});
