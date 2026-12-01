import {
  BUNDLER_SCHEME_PATTERN,
  FILE_SCHEME_PATTERN,
  LEADING_PATH_PATTERN,
  ORIGIN_PATTERN,
  RELATIVE_PREFIX_PATTERN,
  URL_SUFFIX_PATTERN,
} from "./source-map.constants";
import type { SourceMapFiles } from "./source-map.types";

export function normalizeBundlePath(value: string): string {
  return value
    .replace(URL_SUFFIX_PATTERN, "")
    .replace(FILE_SCHEME_PATTERN, "")
    .replace(ORIGIN_PATTERN, "")
    .replace(/\\/g, "/")
    .replace(LEADING_PATH_PATTERN, "");
}

export function cleanSourcePath(source: string): string {
  return source.replace(BUNDLER_SCHEME_PATTERN, "").replace(RELATIVE_PREFIX_PATTERN, "").replace(LEADING_PATH_PATTERN, "");
}

export function findMapPath(generatedUrl: string, files: SourceMapFiles): string | null {
  const path = normalizeBundlePath(generatedUrl);
  if (files.has(path)) return path;
  let best: string | null = null;
  for (const candidate of files.keys()) {
    if (!path.endsWith(`/${candidate}`)) continue;
    if (!best || candidate.length > best.length) best = candidate;
  }
  return best;
}
