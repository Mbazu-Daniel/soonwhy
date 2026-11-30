import { describe, expect, it } from 'vitest';
import { hasChain, hopOffsetLabel, type CausalChain, type ChainHop } from './causal-chain';

const hop = (id: string, startedAt: string): ChainHop => ({ findingId: id, type: 'latency', serviceName: 's', title: 't', severity: 'warning', startedAt, leadsTo: null });

describe('hasChain', () => {
  it('needs at least two hops', () => {
    const single: CausalChain = { findingId: 'a', hops: [hop('a', '2026-11-23T10:00:00Z')], confidence: null };
    expect(hasChain(single)).toBe(false);
    expect(hasChain(undefined)).toBe(false);
    expect(hasChain({ ...single, hops: [...single.hops, hop('b', '2026-11-23T10:05:00Z')] })).toBe(true);
  });
});

describe('hopOffsetLabel', () => {
  const root = hop('root', '2026-11-23T10:00:00Z');
  it('labels the root as first seen', () => expect(hopOffsetLabel(root, root)).toBe('first seen'));
  it('shows minutes after the root', () => expect(hopOffsetLabel(hop('x', '2026-11-23T10:07:00Z'), root)).toBe('+7 min'));
  it('shows the same moment', () => expect(hopOffsetLabel(hop('x', '2026-11-23T10:00:10Z'), root)).toBe('same time'));
  it('shows a hop that started before the root', () => expect(hopOffsetLabel(hop('x', '2026-11-23T09:58:00Z'), root)).toBe('-2 min'));
});
