
import type { ScoringWeights, SignalScores } from "./root-cause.types";

type SignalKey = keyof SignalScores;

const usableWeight = (weight: number | undefined) => (weight !== undefined && Number.isFinite(weight) && weight > 0 ? weight : 0);

export function calculateScoreWithMissingSignals(
  signalScores: Partial<SignalScores>,
  weights: ScoringWeights,
): { score: number; availableSignals: string[] } {
  const availableSignals: SignalKey[] = [];

  if (signalScores.anomalySeverity !== undefined) {
    availableSignals.push("anomalySeverity");
  }
  if (signalScores.graphPosition !== undefined) {
    availableSignals.push("graphPosition");
  }
  if (signalScores.criticalPathContribution !== undefined) {
    availableSignals.push("criticalPathContribution");
  }
  if (signalScores.errorPropagation !== undefined) {
    availableSignals.push("errorPropagation");
  }

  const totalWeight = availableSignals.reduce(
    (sum, signal) => sum + usableWeight(weights[signal]),
    0,
  );

  if (totalWeight === 0) {
    return { score: 0, availableSignals };
  }

  let score = 0;
  for (const signal of availableSignals) {
    const signalScore = signalScores[signal];
    if (signalScore === undefined) {
      continue;
    }
    score += (usableWeight(weights[signal]) / totalWeight) * signalScore;
  }

  return { score: Math.min(1, Math.max(0, score)), availableSignals };
}

export function weightedCoverage(availableSignals: string[], weights: ScoringWeights): number {
  const total = Object.values(weights).reduce((sum, weight) => sum + usableWeight(weight), 0);
  if (total === 0) return 0;
  const measured = availableSignals.reduce((sum, signal) => sum + usableWeight(weights[signal as SignalKey]), 0);
  return measured / total;
}
