import { describe, expect, it } from 'vitest';
import { evidenceObject, likelyCauses, splitEvidence } from './findings';
import type { DetectionFinding } from './findings.types';

function finding(evidence: DetectionFinding['evidence']): DetectionFinding {
  return { id: 'f1', serviceName: 'worker', observedValue: 1, threshold: 1, unit: '', evidence } as unknown as DetectionFinding;
}

const link = { kind: 'correlation', label: 'likely-cause', value: 'Redis slow', context: { findingId: 'f0', type: 'redis_degradation', service: 'api', confidence: 'medium', reason: 'both findings are on the same service' } };

describe('likelyCauses', () => {
  it('reads correlation evidence into causes', () => {
    expect(likelyCauses(finding([link]))).toEqual([{ findingId: 'f0', title: 'Redis slow', type: 'redis_degradation', service: 'api', confidence: 'medium', reason: 'both findings are on the same service' }]);
  });

  it('skips malformed correlation items', () => {
    expect(likelyCauses(finding([{ ...link, context: { confidence: 'medium' } }, { ...link, context: { findingId: 'x', confidence: 'bogus' } }]))).toEqual([]);
  });
});

describe('splitEvidence', () => {
  it('keeps correlation items out of facts so they are not shown twice', () => {
    const { facts } = splitEvidence(finding([link, { kind: 'metric', label: 'm', value: 1 }]));

    expect(facts.map((item) => item.label)).toEqual(['m']);
    expect(evidenceObject(finding([link]))).not.toHaveProperty('likely-cause');
  });
});
