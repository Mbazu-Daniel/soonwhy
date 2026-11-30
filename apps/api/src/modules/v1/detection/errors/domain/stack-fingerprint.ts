import {
  FINGERPRINT_FRAME_COUNT,
  FRAME_FILE_HASH_PATTERN,
  FRAME_NAME_PREFIX_PATTERN,
  FRAME_PATTERN,
  FRAME_POSITION_PATTERN,
  FRAME_QUERY_PATTERN,
} from "./error.constants";
import { summarizeStack } from "./stack-summary";

function frameKey(frame: string): string {
  const match = FRAME_PATTERN.exec(frame);
  if (!match) return frame;
  const [, rawName = "", location = ""] = match;
  const name = rawName.replace(FRAME_NAME_PREFIX_PATTERN, "");
  const file = (location.replace(FRAME_POSITION_PATTERN, "").replace(FRAME_QUERY_PATTERN, "").split(/[\\/]/).pop() ?? "")
    .replace(FRAME_FILE_HASH_PATTERN, "");
  return `${name}@${file}`;
}

export function stackFingerprintBasis(stack: string | undefined): string | null {
  const frames = summarizeStack(stack)?.applicationFrames ?? [];
  if (frames.length === 0) return null;
  return frames.slice(0, FINGERPRINT_FRAME_COUNT).map(frameKey).join(">");
}
