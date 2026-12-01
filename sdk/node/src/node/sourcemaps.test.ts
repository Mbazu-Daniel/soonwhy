import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { collectSourceMaps, uploadSourceMaps } from "./sourcemaps.js";

interface Received {
  authorization: string | undefined;
  url: string | undefined;
  release: string;
  paths: string[];
  contents: string[];
}

const MAP = JSON.stringify({ version: 3, sources: ["a.ts"], names: [], mappings: "AAAA" });

let dir = "";
let server: http.Server;
let base = "";
let received: Received[] = [];
let statuses: number[] = [];

async function parse(request: http.IncomingMessage): Promise<Received> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  const form = await new Request("http://local/upload", {
    method: "POST",
    headers: { "content-type": request.headers["content-type"] ?? "" },
    body: Buffer.concat(chunks),
  }).formData();
  const files = form.getAll("files") as File[];
  return {
    authorization: request.headers.authorization,
    url: request.url,
    release: String(form.get("release")),
    paths: form.getAll("paths").map(String),
    contents: await Promise.all(files.map((file) => file.text())),
  };
}

async function put(path: string, content: string | Buffer = MAP): Promise<void> {
  const file = join(dir, path);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, content);
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "soonwhy-upload-"));
  received = [];
  statuses = [];
  server = http.createServer((request, response) => {
    void parse(request).then((body) => {
      received.push(body);
      const status = statuses.shift() ?? 200;
      response.writeHead(status, { "content-type": "application/json" });
      response.end(status < 300 ? '{"stored":1}' : '{"message":"nope"}');
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  await rm(dir, { recursive: true, force: true });
});

const options = () => ({ apiKey: "key-1", apiUrl: base, release: "1.4.0", dir, retryDelayMs: 1 });

describe("collectSourceMaps", () => {
  it("keys each map by the bundle it belongs to, not by the map file", async () => {
    await put("assets/main.abc123.js.map");
    await put("server/index.mjs.map");
    const { maps } = await collectSourceMaps(dir);
    expect(maps.map((map) => map.bundlePath)).toEqual(["assets/main.abc123.js", "server/index.mjs"]);
  });

  it("adds the url prefix and ignores other files and node_modules", async () => {
    await put("a.js.map");
    await put("a.js", "code");
    await put("styles.css.map");
    await put("node_modules/pkg/x.js.map");
    const { maps } = await collectSourceMaps(dir, "/static/");
    expect(maps.map((map) => map.bundlePath)).toEqual(["static/a.js"]);
  });

  it("skips a map over the size limit and says so", async () => {
    await put("big.js.map", Buffer.alloc(21 * 1024 * 1024));
    await put("small.js.map");
    const { maps, skipped } = await collectSourceMaps(dir);
    expect(maps.map((map) => map.bundlePath)).toEqual(["small.js"]);
    expect(skipped).toEqual(["big.js.map"]);
  });
});

describe("uploadSourceMaps", () => {
  it("posts the release, bundle paths and map contents with the key", async () => {
    await put("assets/main.js.map");
    const result = await uploadSourceMaps(options());
    expect(result).toEqual({ uploaded: 1, skipped: [], deleted: 0 });
    expect(received).toHaveLength(1);
    expect(received[0]).toEqual({
      authorization: "Bearer key-1",
      url: "/api/v1/source-maps",
      release: "1.4.0",
      paths: ["assets/main.js"],
      contents: [MAP],
    });
  });

  it("splits a large build into batches of at most 20 files", async () => {
    for (let index = 0; index < 45; index += 1) await put(`chunks/c${String(index).padStart(2, "0")}.js.map`);
    const result = await uploadSourceMaps(options());
    expect(result.uploaded).toBe(45);
    expect(received.map((request) => request.paths.length)).toEqual([20, 20, 5]);
  });

  it("retries a server error and then succeeds", async () => {
    await put("a.js.map");
    statuses = [503, 200];
    await uploadSourceMaps(options());
    expect(received).toHaveLength(2);
  });

  it("retries a rate-limited upload instead of failing the build", async () => {
    await put("a.js.map");
    statuses = [429, 200];
    await uploadSourceMaps(options());
    expect(received).toHaveLength(2);
  });

  it("gives up after repeated server errors", async () => {
    await put("a.js.map");
    statuses = [500, 500, 500];
    await expect(uploadSourceMaps(options())).rejects.toThrow(/failed after 3 attempts/);
    expect(received).toHaveLength(3);
  });

  it("does not retry a rejected upload and shows the server's reason", async () => {
    await put("a.js.map");
    statuses = [403];
    await expect(uploadSourceMaps(options())).rejects.toThrow(/rejected \(403\).*nope/);
    expect(received).toHaveLength(1);
  });

  it("keeps the map files when the upload fails, and deletes them only after success", async () => {
    await put("a.js.map");
    statuses = [403];
    await expect(uploadSourceMaps({ ...options(), deleteAfterUpload: true })).rejects.toThrow();
    expect(await readdir(dir)).toEqual(["a.js.map"]);
    const result = await uploadSourceMaps({ ...options(), deleteAfterUpload: true });
    expect(result.deleted).toBe(1);
    expect(await readdir(dir)).toEqual([]);
  });

  it("retries when the server cannot be reached", async () => {
    await put("a.js.map");
    await new Promise((resolve) => server.close(resolve));
    await expect(uploadSourceMaps(options())).rejects.toThrow(/failed after 3 attempts/);
    server = http.createServer();
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  });

  it.each([
    ["apiKey", { apiKey: "" }],
    ["API url", { apiUrl: "" }],
    ["release", { release: "  " }],
  ])("refuses to run without a %s", async (_name, override) => {
    await expect(uploadSourceMaps({ ...options(), ...override })).rejects.toThrow(/needs/);
    expect(received).toHaveLength(0);
  });

  it("sends nothing when there are no maps", async () => {
    await put("a.js", "code");
    expect(await uploadSourceMaps(options())).toEqual({ uploaded: 0, skipped: [], deleted: 0 });
    expect(received).toHaveLength(0);
  });
});
