import { gunzipSync, gzipSync } from "node:zlib";

export function encodeMap(json: string): string {
  return gzipSync(Buffer.from(json, "utf8")).toString("base64");
}

export function decodeMap(content: string): string {
  return gunzipSync(Buffer.from(content, "base64")).toString("utf8");
}
