import type { TraceContributions } from '@soonwhy/shared/contracts';
import { CONTRIBUTION_LABELS } from './trace-insights.constants';

export interface ContributionSegment {
  key: keyof typeof CONTRIBUTION_LABELS;
  label: string;
  ms: number;
  percent: number;
}

export function contributionSegments(contributions: TraceContributions | undefined): ContributionSegment[] {
  if (!contributions) return [];
  const keys = Object.keys(CONTRIBUTION_LABELS) as Array<keyof typeof CONTRIBUTION_LABELS>;
  const total = keys.reduce((sum, key) => sum + Math.max(0, contributions[key]), 0);
  if (total <= 0) return [];
  return keys
    .filter((key) => contributions[key] > 0)
    .map((key) => ({ key, label: CONTRIBUTION_LABELS[key], ms: contributions[key], percent: (contributions[key] / total) * 100 }));
}
