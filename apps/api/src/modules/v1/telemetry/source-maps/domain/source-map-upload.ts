import { BadRequestException } from "@nestjs/common";
import { normalizeBundlePath } from "./bundle-path";
import { MAX_MAP_BYTES, MAX_RELEASE_LENGTH, MAX_UPLOAD_FILES } from "./source-map.constants";
import type { PreparedMap, UploadedMapFile } from "./source-map.types";

const SOURCE_MAP_VERSION = 3;

function isSourceMap(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const map = value as { version?: unknown; mappings?: unknown; sections?: unknown };
  return map.version === SOURCE_MAP_VERSION && (typeof map.mappings === "string" || Array.isArray(map.sections));
}

export function prepareUpload(release: string, paths: string[], files: UploadedMapFile[]): PreparedMap[] {
  const name = release.trim();
  if (!name || name.length > MAX_RELEASE_LENGTH) throw new BadRequestException("release is required and must be short");
  if (files.length === 0) throw new BadRequestException("no source maps were uploaded");
  if (files.length > MAX_UPLOAD_FILES) throw new BadRequestException(`at most ${MAX_UPLOAD_FILES} source maps per upload`);
  if (paths.length !== files.length) throw new BadRequestException("each source map needs a matching path");
  const seen = new Set<string>();
  return files.map((file, index) => {
    const path = normalizeBundlePath(paths[index] ?? "");
    if (!path) throw new BadRequestException(`source map ${index + 1} has no path`);
    if (seen.has(path)) throw new BadRequestException(`duplicate path ${path}`);
    seen.add(path);
    if (file.size > MAX_MAP_BYTES) throw new BadRequestException(`${path} is larger than ${MAX_MAP_BYTES} bytes`);
    const json = file.buffer.toString("utf8");
    let parsed: unknown;
    try {
      parsed = JSON.parse(json);
    } catch {
      throw new BadRequestException(`${path} is not valid JSON`);
    }
    if (!isSourceMap(parsed)) throw new BadRequestException(`${path} is not a version 3 source map`);
    return { path, json, size: file.size };
  });
}
