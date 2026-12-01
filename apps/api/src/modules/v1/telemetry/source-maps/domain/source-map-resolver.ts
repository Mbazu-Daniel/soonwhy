import { originalPositionFor, sourceContentFor, TraceMap } from "@jridgewell/trace-mapping";
import { cleanSourcePath, findMapPath } from "./bundle-path";
import { CONTEXT_LINES, MAX_CONTEXT_LINE_LENGTH, MAX_RESOLVED_FRAMES } from "./source-map.constants";
import type { FrameContext, RawFrame, ResolvedFrame, ResolvedStack, SourceMapFiles } from "./source-map.types";
import { formatFrame, parseFrame } from "./stack-frames";

function trimLine(text: string): string {
  return text.slice(0, MAX_CONTEXT_LINE_LENGTH);
}

function contextOf(content: string | null, line: number): FrameContext | null {
  if (!content) return null;
  const lines = content.split(/\r?\n/);
  const text = lines[line - 1];
  if (text === undefined) return null;
  return {
    line,
    before: lines.slice(Math.max(0, line - 1 - CONTEXT_LINES), line - 1).map(trimLine),
    text: trimLine(text),
    after: lines.slice(line, line + CONTEXT_LINES).map(trimLine),
  };
}

class MapCache {
  private readonly maps = new Map<string, TraceMap | null>();

  constructor(private readonly files: SourceMapFiles) {}

  get(path: string): TraceMap | null {
    if (this.maps.has(path)) return this.maps.get(path) ?? null;
    let map: TraceMap | null = null;
    try {
      map = new TraceMap(this.files.get(path) ?? "");
    } catch {
      map = null;
    }
    this.maps.set(path, map);
    return map;
  }
}

interface Located {
  frame: ResolvedFrame;
  calleeName: string | null;
}

function resolveFrame(frame: RawFrame, files: SourceMapFiles, cache: MapCache): Located | null {
  const path = findMapPath(frame.url, files);
  const map = path ? cache.get(path) : null;
  if (!map) return null;
  const original = originalPositionFor(map, { line: frame.line, column: Math.max(0, frame.column - 1) });
  if (!original.source || original.line === null) return null;
  return {
    calleeName: original.name ?? null,
    frame: {
      name: frame.name,
      source: cleanSourcePath(original.source),
      line: original.line,
      column: (original.column ?? 0) + 1,
      generatedUrl: frame.url,
      context: contextOf(sourceContentFor(map, original.source), original.line),
    },
  };
}

function nameFrames(located: Array<Located | null | undefined>): void {
  let next: Located | null | undefined;
  for (let index = located.length - 1; index >= 0; index -= 1) {
    const entry = located[index];
    if (entry === undefined) continue;
    if (entry && next?.calleeName) entry.frame.name = next.calleeName;
    next = entry;
  }
}

export function resolveStack(stack: string, files: SourceMapFiles): ResolvedStack {
  if (files.size === 0) return { stack, frames: [] };
  const cache = new MapCache(files);
  const rows = stack.split("\n");
  let resolvedCount = 0;
  const located = rows.map((row): Located | null | undefined => {
    const parsed = parseFrame(row);
    if (!parsed) return undefined;
    if (resolvedCount >= MAX_RESOLVED_FRAMES) return null;
    const found = resolveFrame(parsed, files, cache);
    if (found) resolvedCount += 1;
    return found;
  });
  nameFrames(located);
  const frames: ResolvedFrame[] = [];
  const lines = rows.map((row, index) => {
    const entry = located[index];
    if (!entry) return row;
    frames.push(entry.frame);
    return formatFrame(entry.frame.name, entry.frame.source, entry.frame.line, entry.frame.column);
  });
  return { stack: lines.join("\n"), frames };
}
