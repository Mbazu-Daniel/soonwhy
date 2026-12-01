import { DATABASE_ATTRIBUTES, DEPENDENCY_ATTRIBUTES, SPAN_KIND_CONSUMER, SPAN_KIND_SERVER } from "./trace-insights.constants";
import type { CriticalPathStep, PathEntry, SpanNode, TraceContributions } from "./trace-insights.types";

function byEndThenLongest(left: SpanNode, right: SpanNode): number {
  return right.end - left.end || left.start - right.start || left.spanId.localeCompare(right.spanId);
}

function selfWithin(node: SpanNode, from: number, to: number): number {
  let covered = 0;
  let cursor = from;
  for (const child of node.children) {
    const start = Math.max(child.start, cursor, from);
    const end = Math.min(child.end, to);
    if (end > start) {
      covered += end - start;
      cursor = end;
    }
  }
  return Math.max(0, to - from - covered);
}

function blockingChain(node: SpanNode, from: number, to: number): Array<{ node: SpanNode; from: number; to: number }> {
  const chain: Array<{ node: SpanNode; from: number; to: number }> = [];
  const candidates = [...node.children].sort(byEndThenLongest);
  let cursor = to;
  for (;;) {
    const next = candidates.find((child) => child.start < cursor && child.end > from && !chain.some((entry) => entry.node === child));
    if (!next) break;
    const windowFrom = Math.max(next.start, from);
    chain.unshift({ node: next, from: windowFrom, to: Math.min(next.end, cursor) });
    cursor = windowFrom;
  }
  return chain;
}

function walk(node: SpanNode, from: number, to: number, out: PathEntry[]): void {
  out.push({ node, from, to, selfMs: selfWithin(node, from, to) });
  for (const entry of blockingChain(node, from, to)) walk(entry.node, entry.from, entry.to, out);
}

export function criticalPathEntries(root: SpanNode): PathEntry[] {
  const path: PathEntry[] = [];
  walk(root, root.start, root.end, path);
  return path;
}

export function toSteps(path: PathEntry[]): CriticalPathStep[] {
  return path.map(({ node, selfMs }) => ({ spanId: node.spanId, name: node.name, service: node.service, durationMs: node.duration, selfMs }));
}

function hasAny(node: SpanNode, keys: readonly string[]): boolean {
  return keys.some((key) => {
    const value = node.attributes?.[key];
    return value !== undefined && value !== null && value !== "";
  });
}

function callsOut(node: SpanNode): boolean {
  if (node.spanKind === SPAN_KIND_SERVER || node.spanKind === SPAN_KIND_CONSUMER) return false;
  return hasAny(node, DEPENDENCY_ATTRIBUTES);
}

export function contributionsOf(path: PathEntry[], totalMs: number): TraceContributions {
  let databaseMs = 0;
  let dependencyMs = 0;
  let applicationMs = 0;
  for (const { node, selfMs } of path) {
    if (hasAny(node, DATABASE_ATTRIBUTES)) databaseMs += selfMs;
    else if (callsOut(node)) dependencyMs += selfMs;
    else applicationMs += selfMs;
  }
  const total = Math.max(totalMs, 1);
  return { databaseMs, dependencyMs, applicationMs, databaseShare: databaseMs / total, dependencyShare: dependencyMs / total };
}
