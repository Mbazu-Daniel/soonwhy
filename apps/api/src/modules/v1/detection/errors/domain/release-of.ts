import { parseAttributes } from "./error-fingerprint";
import type { ErrorLogSource } from "./error.types";

const RELEASE_KEYS = ["release", "service.version", "app.version"] as const;

export function releaseOf(source: ErrorLogSource): string {
  if (source.release) return source.release;
  const attributes = parseAttributes(source.attributes);
  for (const key of RELEASE_KEYS) {
    const value = attributes[key];
    if (typeof value === "string" && value) return value;
  }
  return "";
}
