import { DASHBOARD_OVERVIEW_CACHE_TTL_SECONDS } from "@soonwhy/shared";

export const CACHE_KEY_PREFIX = "soonwhy";
export const CACHE_TTL_SECONDS = {
  dashboardOverview: DASHBOARD_OVERVIEW_CACHE_TTL_SECONDS,
  serviceMap: 60,
  queryCatalog: 300,
  detectionSearch: 30,
  detectorSettings: 60,
  summary: 3600,
} as const;
