import { readdir, readFile, rm, stat } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import {
  BUNDLE_MAP_PATTERN,
  MAX_BYTES_PER_REQUEST,
  MAX_FILES_PER_REQUEST,
  MAX_MAP_BYTES,
  RETRY_DELAY_MS,
  SKIPPED_DIRECTORIES,
  SOURCE_MAP_UPLOAD_PATH,
  RETRYABLE_CLIENT_STATUSES,
  UPLOAD_RETRIES,
} from "./sourcemaps.constants.js";
import type { CollectedMap, SourceMapUploadOptions, SourceMapUploadResult } from "./sourcemaps.types.js";

async function walk(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return SKIPPED_DIRECTORIES.has(entry.name) ? [] : walk(path);
      return entry.isFile() && BUNDLE_MAP_PATTERN.test(entry.name) ? [path] : [];
    }),
  );
  return nested.flat();
}

function bundlePathOf(dir: string, file: string, urlPrefix: string): string {
  const relativePath = relative(dir, file).split(sep).join("/").replace(/\.map$/, "");
  const prefix = urlPrefix.replace(/^\/+|\/+$/g, "");
  return prefix ? `${prefix}/${relativePath}` : relativePath;
}

export async function collectSourceMaps(
  dir: string,
  urlPrefix = "",
): Promise<{ maps: CollectedMap[]; skipped: string[] }> {
  const maps: CollectedMap[] = [];
  const skipped: string[] = [];
  for (const file of (await walk(dir)).sort()) {
    const { size } = await stat(file);
    if (size > MAX_MAP_BYTES) {
      skipped.push(relative(dir, file));
      continue;
    }
    maps.push({ file, bundlePath: bundlePathOf(dir, file, urlPrefix), size });
  }
  return { maps, skipped };
}

function batchesOf(maps: CollectedMap[]): CollectedMap[][] {
  const batches: CollectedMap[][] = [];
  let current: CollectedMap[] = [];
  let bytes = 0;
  for (const map of maps) {
    const full = current.length >= MAX_FILES_PER_REQUEST || bytes + map.size > MAX_BYTES_PER_REQUEST;
    if (full && current.length > 0) {
      batches.push(current);
      current = [];
      bytes = 0;
    }
    current.push(map);
    bytes += map.size;
  }
  if (current.length > 0) batches.push(current);
  return batches;
}

async function formOf(release: string, batch: CollectedMap[]): Promise<FormData> {
  const form = new FormData();
  form.append("release", release);
  for (const map of batch) {
    form.append("paths", map.bundlePath);
    form.append("files", new Blob([await readFile(map.file)]), "map.json");
  }
  return form;
}

async function sendBatch(options: SourceMapUploadOptions, batch: CollectedMap[]): Promise<void> {
  const send = options.fetch ?? fetch;
  const url = `${options.apiUrl.replace(/\/+$/, "")}${SOURCE_MAP_UPLOAD_PATH}`;
  const delay = options.retryDelayMs ?? RETRY_DELAY_MS;
  let lastError = "";
  for (let attempt = 0; attempt <= UPLOAD_RETRIES; attempt += 1) {
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, delay * attempt));
    try {
      const response = await send(url, {
        method: "POST",
        headers: { authorization: `Bearer ${options.apiKey}` },
        body: await formOf(options.release, batch),
      });
      if (response.ok) return;
      const detail = (await response.text()).slice(0, 300);
      if (response.status < 500 && !RETRYABLE_CLIENT_STATUSES.has(response.status)) throw new Error(`Source map upload rejected (${response.status}): ${detail}`);
      lastError = `server responded ${response.status}: ${detail}`;
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("Source map upload rejected")) throw error;
      lastError = error instanceof Error ? error.message : String(error);
    }
  }
  throw new Error(`Source map upload failed after ${UPLOAD_RETRIES + 1} attempts: ${lastError}`);
}

export async function uploadSourceMaps(options: SourceMapUploadOptions): Promise<SourceMapUploadResult> {
  if (!options.apiKey) throw new Error("uploadSourceMaps needs an apiKey");
  if (!options.apiUrl) throw new Error("uploadSourceMaps needs the API url");
  if (!options.release.trim()) throw new Error("uploadSourceMaps needs a release");
  const { maps, skipped } = await collectSourceMaps(options.dir, options.urlPrefix);
  for (const batch of batchesOf(maps)) await sendBatch(options, batch);
  let deleted = 0;
  if (options.deleteAfterUpload) {
    await Promise.all(maps.map((map) => rm(map.file, { force: true })));
    deleted = maps.length;
  }
  return { uploaded: maps.length, skipped, deleted };
}
