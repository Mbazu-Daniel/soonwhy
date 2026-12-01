import {
  DOMINANT_CRITICAL_SHARE, DOMINANT_MIN_MS, DOMINANT_SELF_SHARE, REPEATED_MIN_CALLS, REPEATED_MIN_TOTAL_MS,
  SEQUENTIAL_GAP_MS, SEQUENTIAL_MIN_CALLS, SEQUENTIAL_MIN_TOTAL_MS, SERVER_ERROR_STATUS, DATABASE_CONNECTION_SPAN_NAMES, N_PLUS_ONE_MAX_OVERLAP_SHARE, N_PLUS_ONE_MIN_CALLS, N_PLUS_ONE_WARNING_MS, SLOW_CHILD_MIN_MS, SLOW_CHILD_SHARE,
  SLOW_DEPENDENCY_MIN_MS, SLOW_DEPENDENCY_SHARE, SPAN_ERROR_STATUS, DATABASE_ATTRIBUTES, DATABASE_STATEMENT_ATTRIBUTES,
} from "./trace-insights.constants";
import { fingerprintQuery } from "@soonwhy/shared";
import { contributionsOf, criticalPathEntries, toSteps } from "./trace-critical-path";
import type { InsightSpan, SpanNode, TraceInsight, TraceInsights } from "./trace-insights.types";

const ms = (value: number) => `${Math.round(value)} ms`;

function build(spans: InsightSpan[]): SpanNode[] {
  const nodes = new Map<string, SpanNode>();
  for (const span of spans) {
    const start = new Date(span.timestamp).getTime();
    nodes.set(span.spanId, { ...span, start, end: start + span.duration, children: [], selfMs: span.duration });
  }
  const roots: SpanNode[] = [];
  for (const node of nodes.values()) {
    const parent = node.parentSpanId ? nodes.get(node.parentSpanId) : undefined;
    if (parent) parent.children.push(node);
    else roots.push(node);
  }
  for (const node of nodes.values()) {
    node.children.sort((a, b) => a.start - b.start || b.end - a.end || a.spanId.localeCompare(b.spanId));
    node.selfMs = Math.max(0, node.duration - covered(node));
  }
  return roots;
}

function covered(node: SpanNode): number {
  let total = 0;
  let cursor = node.start;
  for (const child of node.children) {
    const from = Math.max(child.start, cursor, node.start);
    const to = Math.min(child.end, node.end);
    if (to > from) {
      total += to - from;
      cursor = to;
    }
  }
  return total;
}

function flatten(node: SpanNode, out: SpanNode[] = []): SpanNode[] {
  out.push(node);
  for (const child of node.children) flatten(child, out);
  return out;
}

function isError(node: SpanNode): boolean {
  const status = Number(node.statusCode);
  const http = Number(node.attributes?.["http.response.status_code"] ?? node.attributes?.["http.status_code"]);
  return status === SPAN_ERROR_STATUS || http >= SERVER_ERROR_STATUS;
}

function dominant(nodes: SpanNode[], total: number): TraceInsight[] {
  const top = nodes.reduce((best, node) => (node.selfMs > best.selfMs || (node.selfMs === best.selfMs && node.spanId < best.spanId) ? node : best), nodes[0]!);
  if (top.selfMs < DOMINANT_MIN_MS || top.selfMs / total < DOMINANT_SELF_SHARE) return [];
  const share = Math.round((top.selfMs / total) * 100);
  return [{
    kind: "dominant_span",
    severity: top.selfMs / total >= DOMINANT_CRITICAL_SHARE ? "critical" : "warning",
    title: `${top.name} holds ${share}% of this request`,
    detail: `${top.service} spent ${ms(top.selfMs)} inside ${top.name} itself, not waiting on other calls. Profile this step first.`,
    spanIds: [top.spanId],
    impactMs: top.selfMs,
  }];
}

function slowDependencies(nodes: SpanNode[], total: number): TraceInsight[] {
  return nodes
    .filter((node) => node.children.length === 0 && node.parentSpanId && node.duration >= SLOW_DEPENDENCY_MIN_MS && node.duration / total >= SLOW_DEPENDENCY_SHARE)
    .map((node) => ({
      kind: "slow_dependency" as const,
      severity: "warning" as const,
      title: `Waiting on ${node.name}`,
      detail: `${node.name} took ${ms(node.duration)}, ${Math.round((node.duration / total) * 100)}% of the request. Check that call, add a timeout or cache it.`,
      spanIds: [node.spanId],
      impactMs: node.duration,
    }));
}

function sequentialCalls(nodes: SpanNode[]): TraceInsight[] {
  const found: TraceInsight[] = [];
  for (const parent of nodes) {
    const leaves = parent.children.filter((child) => child.children.length === 0);
    let run: SpanNode[] = [];
    const flush = () => {
      const total = run.reduce((sum, call) => sum + call.duration, 0);
      if (run.length >= SEQUENTIAL_MIN_CALLS && total >= SEQUENTIAL_MIN_TOTAL_MS) {
        const saved = total - Math.max(...run.map((call) => call.duration));
        found.push({
          kind: "sequential_calls",
          severity: saved >= total / 2 ? "warning" : "info",
          title: `${run.length} calls in ${parent.name} run one after another`,
          detail: `They took ${ms(total)} in a row. If they do not depend on each other, run them together to save up to ${ms(saved)}.`,
          spanIds: run.map((call) => call.spanId),
          impactMs: saved,
        });
      }
      run = [];
    };
    for (const call of leaves) {
      const last = run[run.length - 1];
      if (last && call.start - last.end > SEQUENTIAL_GAP_MS) flush();
      if (last && call.start < last.end) flush();
      run.push(call);
    }
    flush();
  }
  return found;
}

function attributeOf(node: SpanNode, keys: readonly string[]): string | undefined {
  for (const key of keys) {
    const value = node.attributes?.[key];
    if (typeof value === "string" && value) return value;
  }
  return undefined;
}

function repeatKey(node: SpanNode): string {
  const statement = attributeOf(node, DATABASE_STATEMENT_ATTRIBUTES);
  if (!statement) return `${node.service}|${node.name}`;
  return `db|${node.service}|${fingerprintQuery(statement, attributeOf(node, DATABASE_ATTRIBUTES))}`;
}

function slowChildren(path: SpanNode[]): TraceInsight[] {
  return path.flatMap((parent) => {
    const heavy = parent.children
      .filter((child) => child.children.length > 0 && child.duration >= SLOW_CHILD_MIN_MS && child.duration / Math.max(parent.duration, 1) >= SLOW_CHILD_SHARE)
      .sort((a, b) => b.duration - a.duration || a.spanId.localeCompare(b.spanId))[0];
    if (!heavy) return [];
    return [{
      kind: "slow_child" as const,
      severity: "info" as const,
      title: `${heavy.name} holds ${Math.round((heavy.duration / Math.max(parent.duration, 1)) * 100)}% of ${parent.name}`,
      detail: `${ms(heavy.duration)} of ${parent.name}'s ${ms(parent.duration)} is spent inside ${heavy.name}. Look inside it before the other steps.`,
      spanIds: [heavy.spanId],
      impactMs: heavy.duration,
    }];
  });
}

function isConnectionSpan(node: SpanNode): boolean {
  return DATABASE_CONNECTION_SPAN_NAMES.has(node.name.trim().toLowerCase());
}

function isSerial(calls: SpanNode[]): boolean {
  const ordered = [...calls].sort((a, b) => a.start - b.start || a.spanId.localeCompare(b.spanId));
  let overlapping = 0;
  for (let index = 1; index < ordered.length; index += 1) if (ordered[index]!.start < ordered[index - 1]!.end) overlapping += 1;
  return overlapping / Math.max(ordered.length - 1, 1) <= N_PLUS_ONE_MAX_OVERLAP_SHARE;
}

function isNPlusOne(key: string, calls: SpanNode[]): boolean {
  return key.startsWith("db|") && calls.length >= N_PLUS_ONE_MIN_CALLS && !calls.some(isConnectionSpan) && isSerial(calls);
}

function nPlusOne(nodes: SpanNode[]): TraceInsight[] {
  const found: TraceInsight[] = [];
  for (const parent of nodes) {
    for (const [key, calls] of repeatGroups(parent)) {
      if (!isNPlusOne(key, calls)) continue;
      const total = calls.reduce((sum, call) => sum + call.duration, 0);
      found.push({
        kind: "n_plus_one",
        severity: total >= N_PLUS_ONE_WARNING_MS ? "warning" : "info",
        title: `Same query runs ${calls.length} times inside ${parent.name}`,
        detail: `${ms(total)} in total under ${parent.name}, one after another. Load the rows in one query (a join or an IN list) instead of one query per row.`,
        spanIds: calls.map((call) => call.spanId),
        impactMs: total,
        count: calls.length,
        parentSpanId: parent.spanId,
      });
    }
  }
  return found;
}

function repeatGroups(parent: SpanNode): Map<string, SpanNode[]> {
  const groups = new Map<string, SpanNode[]>();
  for (const child of parent.children) {
    if (child.children.length) continue;
    const key = repeatKey(child);
    groups.set(key, [...(groups.get(key) ?? []), child]);
  }
  return groups;
}

function repeatedCalls(nodes: SpanNode[]): TraceInsight[] {
  const found: TraceInsight[] = [];
  for (const parent of nodes) {
    for (const [key, calls] of repeatGroups(parent)) {
      if (isNPlusOne(key, calls)) continue;
      const total = calls.reduce((sum, call) => sum + call.duration, 0);
      if (calls.length < REPEATED_MIN_CALLS || total < REPEATED_MIN_TOTAL_MS) continue;
      found.push({
        kind: "repeated_calls",
        severity: "warning",
        title: `${calls[0]!.name} is called ${calls.length} times in one request`,
        detail: `${ms(total)} in total. Batch the calls, cache the result, or fetch once and reuse it.`,
        spanIds: calls.map((call) => call.spanId),
        impactMs: total,
      });
    }
  }
  return found;
}

function errorOrigin(nodes: SpanNode[]): TraceInsight[] {
  const origin = nodes
    .filter((node) => isError(node) && !node.children.some(isError))
    .sort((a, b) => a.start - b.start)[0];
  if (!origin) return [];
  const reason = origin.exceptionMessage || origin.statusMessage;
  return [{
    kind: "error_origin",
    severity: "critical",
    title: `The failure starts in ${origin.name}`,
    detail: `${origin.service} reported the error${reason ? `: ${reason}` : ""}. Spans above it failed because of it.`,
    spanIds: [origin.spanId],
    impactMs: origin.duration,
  }];
}

const ORDER = { critical: 0, warning: 1, info: 2 } as const;

export function analyzeTraceInsights(spans: InsightSpan[]): TraceInsights {
  const roots = build(spans);
  if (roots.length === 0) return { durationMs: 0, criticalPath: [], findings: [] };
  const ordered = [...roots].sort((a, b) => b.duration - a.duration || a.start - b.start || a.spanId.localeCompare(b.spanId));
  const root = ordered[0]!;
  const nodes = ordered.flatMap((entry) => flatten(entry));
  const durationMs = ordered.length > 1 ? Math.max(...ordered.map((entry) => entry.end)) - Math.min(...ordered.map((entry) => entry.start)) : root.duration;
  const total = Math.max(durationMs, 1);
  const path = criticalPathEntries(root);
  const findings = [
    ...errorOrigin(nodes),
    ...dominant(nodes, total),
    ...slowDependencies(nodes, total),
    ...sequentialCalls(nodes),
    ...repeatedCalls(nodes),
    ...nPlusOne(nodes),
    ...slowChildren(path.map((entry) => entry.node)),
  ].sort((a, b) => ORDER[a.severity] - ORDER[b.severity] || b.impactMs - a.impactMs || (a.spanIds[0] ?? "").localeCompare(b.spanIds[0] ?? ""));
  return { durationMs, rootCount: ordered.length, criticalPath: toSteps(path), contributions: contributionsOf(path, durationMs), findings };
}
