import { MAX_ESCAPED_RATIO } from "./root-cause.constants";
import type { TraceSpan } from "./root-cause.ranker.types";
import type { ClockSkewCorrection } from "./root-cause.clock-skew.types";
import { measureTraceIntegrity } from "./root-cause.trace-integrity";

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
};

interface PairSamples {
  midpoints: number[];
  lower: number;
  upper: number;
}

function edgeSamples(traces: TraceSpan[][]): Map<string, Map<string, PairSamples>> {
  const edges = new Map<string, Map<string, PairSamples>>();
  for (const trace of traces) {
    const byId = new Map(trace.map((span) => [span.spanId, span]));
    for (const child of trace) {
      const parent = child.parentSpanId === undefined ? undefined : byId.get(child.parentSpanId);
      if (!parent || parent.serviceName === child.serviceName) continue;
      const lower = child.startTime + child.duration - (parent.startTime + parent.duration);
      const upper = child.startTime - parent.startTime;
      const toChildren = edges.get(parent.serviceName) ?? new Map<string, PairSamples>();
      const known = toChildren.get(child.serviceName) ?? { midpoints: [], lower: -Infinity, upper: Infinity };
      known.midpoints.push((lower + upper) / 2);
      known.lower = Math.max(known.lower, lower);
      known.upper = Math.min(known.upper, upper);
      toChildren.set(child.serviceName, known);
      edges.set(parent.serviceName, toChildren);
    }
  }
  return edges;
}

interface Bound {
  from: string;
  to: string;
  lo: number;
  hi: number;
}

const TOLERANCE = 1e-9;

function pairBounds(edges: Map<string, Map<string, PairSamples>>): Bound[] {
  const merged = new Map<string, Bound & { midpoints: number[] }>();
  for (const [parent, toChildren] of edges) {
    for (const [child, samples] of toChildren) {
      const flip = parent > child;
      const from = flip ? child : parent;
      const to = flip ? parent : child;
      const key = `${from}\u0000${to}`;
      const lo = flip ? -samples.upper : samples.lower;
      const hi = flip ? -samples.lower : samples.upper;
      const midpoints = flip ? samples.midpoints.map((value) => -value) : samples.midpoints;
      const known = merged.get(key);
      if (!known) merged.set(key, { from, to, lo, hi, midpoints: [...midpoints] });
      else {
        known.lo = Math.max(known.lo, lo);
        known.hi = Math.min(known.hi, hi);
        known.midpoints.push(...midpoints);
      }
    }
  }
  return [...merged.values()].map(({ from, to, lo, hi, midpoints }) => {
    if (lo <= hi) return { from, to, lo, hi };
    const estimate = median(midpoints);
    return { from, to, lo: estimate, hi: estimate };
  });
}

const satisfies = (bounds: Bound[], offsets: Map<string, number>) =>
  bounds.every(({ from, to, lo, hi }) => {
    const gap = offsets.get(to)! - offsets.get(from)!;
    return gap >= lo - TOLERANCE && gap <= hi + TOLERANCE;
  });

function feasibleOffsets(bounds: Bound[]): Map<string, number> | undefined {
  const distance = new Map<string, number>();
  for (const { from, to } of bounds) distance.set(from, 0).set(to, 0);
  const arcs = bounds.flatMap(({ from, to, lo, hi }) => [
    { source: from, target: to, weight: hi },
    { source: to, target: from, weight: -lo },
  ]);
  for (let round = 0; round <= distance.size; round++) {
    let changed = false;
    for (const { source, target, weight } of arcs) {
      const candidate = distance.get(source)! + weight;
      if (candidate < distance.get(target)! - TOLERANCE) {
        distance.set(target, candidate);
        changed = true;
      }
    }
    if (!changed) return distance;
  }
  return undefined;
}

function rootCounts(traces: TraceSpan[][]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const span of traces.flat()) if (span.parentSpanId === undefined) counts.set(span.serviceName, (counts.get(span.serviceName) ?? 0) + 1);
  return counts;
}

function solveOffsets(traces: TraceSpan[][]): Map<string, number> {
  const bounds = pairBounds(edgeSamples(traces));
  const neighbours = new Map<string, Array<[string, number]>>();
  for (const { from, to, lo, hi } of bounds) {
    const delta = (lo + hi) / 2;
    neighbours.set(from, [...(neighbours.get(from) ?? []), [to, delta]]);
    neighbours.set(to, [...(neighbours.get(to) ?? []), [from, -delta]]);
  }
  const roots = rootCounts(traces);
  const anchors = [...neighbours.keys()].sort((a, b) => (roots.get(b) ?? 0) - (roots.get(a) ?? 0) || a.localeCompare(b));
  const offsets = new Map<string, number>();
  const anchorOf = new Map<string, string>();
  for (const anchor of anchors) {
    if (offsets.has(anchor)) continue;
    offsets.set(anchor, 0);
    anchorOf.set(anchor, anchor);
    const queue = [anchor];
    for (let head = 0; head < queue.length; head++) {
      const service = queue[head]!;
      for (const [next, delta] of neighbours.get(service) ?? []) {
        if (offsets.has(next)) continue;
        offsets.set(next, offsets.get(service)! + delta);
        anchorOf.set(next, anchor);
        queue.push(next);
      }
    }
  }
  if (satisfies(bounds, offsets)) return offsets;
  const feasible = feasibleOffsets(bounds);
  if (!feasible) return offsets;
  const adjusted = new Map<string, number>();
  for (const [service, anchor] of anchorOf) adjusted.set(service, feasible.get(service)! - feasible.get(anchor)!);
  return adjusted;
}

export function correctClockSkew(traces: TraceSpan[][]): ClockSkewCorrection {
  const none = { traces, offsets: new Map<string, number>() };
  if (measureTraceIntegrity(traces).escapedRatio <= MAX_ESCAPED_RATIO) return none;
  const offsets = solveOffsets(traces);
  return {
    traces: traces.map((trace) => trace.map((span) => ({ ...span, startTime: span.startTime - (offsets.get(span.serviceName) ?? 0) }))),
    offsets,
  };
}
