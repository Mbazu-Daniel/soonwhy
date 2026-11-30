export type ChainConfidence = 'high' | 'medium' | 'low';

export interface ChainLink {
  confidence: ChainConfidence;
  basis: string;
  reason: string;
}

export interface ChainHop {
  findingId: string;
  type: string;
  serviceName: string;
  title: string;
  severity: string;
  startedAt: string;
  leadsTo: ChainLink | null;
}

export interface CausalChain {
  findingId: string;
  hops: ChainHop[];
  confidence: ChainConfidence | null;
}

export const CHAIN_CONFIDENCE_LABEL: Record<ChainConfidence, string> = {
  high: 'Strong link',
  medium: 'Probable link',
  low: 'Possible link',
};

export function hasChain(chain: CausalChain | undefined): chain is CausalChain {
  return !!chain && chain.hops.length > 1;
}

export function hopOffsetLabel(hop: ChainHop, root: ChainHop): string {
  const minutes = Math.round((Date.parse(hop.startedAt) - Date.parse(root.startedAt)) / 60_000);
  if (hop.findingId === root.findingId) return 'first seen';
  if (minutes === 0) return 'same time';
  return minutes > 0 ? `+${minutes} min` : `${minutes} min`;
}
