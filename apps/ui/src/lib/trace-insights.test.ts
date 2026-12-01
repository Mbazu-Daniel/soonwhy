import { describe, expect, it } from 'vitest';
import { contributionSegments } from './trace-insights';

describe('contributionSegments', () => {
  it('splits the time into database, other services and your code with percentages that add up to 100', () => {
    const segments = contributionSegments({ databaseMs: 300, dependencyMs: 400, applicationMs: 300, databaseShare: 0.3, dependencyShare: 0.4 });

    expect(segments.map((segment) => [segment.label, segment.ms, segment.percent])).toEqual([['Database', 300, 30], ['Other services', 400, 40], ['Your code', 300, 30]]);
  });

  it('leaves out a part that took no time', () => {
    const segments = contributionSegments({ databaseMs: 0, dependencyMs: 0, applicationMs: 120, databaseShare: 0, dependencyShare: 0 });

    expect(segments.map((segment) => segment.key)).toEqual(['applicationMs']);
    expect(segments[0]!.percent).toBe(100);
  });

  it('shows nothing when there is no data or no time', () => {
    expect(contributionSegments(undefined)).toEqual([]);
    expect(contributionSegments({ databaseMs: 0, dependencyMs: 0, applicationMs: 0, databaseShare: 0, dependencyShare: 0 })).toEqual([]);
  });
});
