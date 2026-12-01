import { BROWSER_FRAME_PATTERN, CHROME_FRAME_PATTERN } from "./source-map.constants";
import type { RawFrame } from "./source-map.types";

export function parseFrame(rawLine: string): RawFrame | null {
  const line = rawLine.trim();
  const chrome = CHROME_FRAME_PATTERN.exec(line);
  if (chrome) {
    const [, name = "", url = "", row = "", column = ""] = chrome;
    return { name: name.replace(/^async\s+/, ""), url, line: Number(row), column: Number(column) };
  }
  const browser = BROWSER_FRAME_PATTERN.exec(line);
  if (!browser) return null;
  const [, name = "", url = "", row = "", column = ""] = browser;
  return { name, url, line: Number(row), column: Number(column) };
}

export function formatFrame(name: string, source: string, line: number, column: number): string {
  const location = `${source}:${line}:${column}`;
  return name ? `    at ${name} (${location})` : `    at ${location}`;
}
