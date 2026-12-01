import { CONFIDENCE_RANK, MAX_CHAIN_DEPTH } from "./finding-chain.constants";
import type { CausalChain, ChainConfidence, ChainHop, ChainLink, ChainRow } from "./finding-chain.types";

interface Cause {
  findingId: string;
  link: ChainLink;
}

function isConfidence(value: unknown): value is ChainConfidence {
  return value === "high" || value === "medium" || value === "low";
}

export function strongestCause(row: ChainRow): Cause | undefined {
  let best: Cause | undefined;
  for (const item of row.evidence) {
    if (item.kind !== "correlation") continue;
    const context = item.context ?? {};
    if (typeof context.findingId !== "string" || !context.findingId || !isConfidence(context.confidence)) continue;
    const candidate: Cause = {
      findingId: context.findingId,
      link: {
        confidence: context.confidence,
        basis: String(context.basis ?? ""),
        reason: String(context.reason ?? ""),
      },
    };
    if (!best || CONFIDENCE_RANK[candidate.link.confidence] > CONFIDENCE_RANK[best.link.confidence]) best = candidate;
  }
  return best;
}

function hop(row: ChainRow, leadsTo: ChainLink | null): ChainHop {
  return {
    findingId: row.id,
    type: row.type,
    serviceName: row.serviceName,
    title: row.title,
    severity: row.severity,
    startedAt: row.windowStart.toISOString(),
    leadsTo,
  };
}

export async function buildCausalChain(
  start: ChainRow,
  load: (findingId: string) => Promise<ChainRow | undefined>,
): Promise<CausalChain> {
  const seen = new Set([start.id]);
  const upstream: ChainHop[] = [];
  let effect = start;
  const links: ChainLink[] = [];

  for (let depth = 0; depth < MAX_CHAIN_DEPTH; depth++) {
    const cause = strongestCause(effect);
    if (!cause || seen.has(cause.findingId)) break;
    const row = await load(cause.findingId);
    if (!row) break;
    seen.add(row.id);
    links.push(cause.link);
    upstream.push(hop(row, cause.link));
    effect = row;
  }

  const hops = [...upstream.reverse(), hop(start, null)];
  const weakest = links.reduce<ChainConfidence | null>(
    (lowest, link) => (lowest === null || CONFIDENCE_RANK[link.confidence] < CONFIDENCE_RANK[lowest] ? link.confidence : lowest),
    null,
  );
  return { findingId: start.id, hops, confidence: weakest };
}
