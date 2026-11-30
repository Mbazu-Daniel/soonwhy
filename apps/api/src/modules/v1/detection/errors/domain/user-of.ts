import { parseAttributes } from "./error-fingerprint";
import type { ErrorLogSource } from "./error.types";

const USER_KEYS = ["enduser.id", "user.id", "user_id"] as const;
const MAX_USER_ID_LENGTH = 200;

export function userOf(source: ErrorLogSource): string {
  if (source.user_id) return source.user_id.slice(0, MAX_USER_ID_LENGTH);
  const attributes = parseAttributes(source.attributes);
  for (const key of USER_KEYS) {
    const value = attributes[key];
    if (typeof value === "string" && value) return value.slice(0, MAX_USER_ID_LENGTH);
  }
  return "";
}
