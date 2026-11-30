import { quantile } from "@soonwhy/shared";

export function percentile(
  values: number[],
  percentileRank: number,
): number | undefined {
  return quantile(
    values.filter((value) => Number.isFinite(value) && value >= 0),
    percentileRank,
  );
}
