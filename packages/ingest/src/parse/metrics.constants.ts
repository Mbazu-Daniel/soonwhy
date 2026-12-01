import type { AggregationTemporality } from "../interfaces";

export const TEMPORALITY: AggregationTemporality[] = [
  "unspecified",
  "delta",
  "cumulative",
];

export const MAX_EXEMPLARS_PER_POINT = 5;
