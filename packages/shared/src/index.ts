export { NatsService } from "./nats/service";
export { type NatsMessageHandler, type NatsServiceOptions } from "./nats/service.types";
export { generateEventId } from "./telemetry-identity/event-id";
export { DASHBOARD_OVERVIEW_CACHE_TTL_SECONDS, TELEMETRY_HISTOGRAM_MAX_RANGE_MS } from "./telemetry/constants";
export { requiredEnvInProduction } from "./env";
export { RateLimiter } from "./redis/rate-limit";
export { createRedisClient, type RedisClient } from "./redis/client";
export { resolveCaptureSettings } from "./capture-settings";
export { type CaptureSettings } from "./capture-settings.types";
export { DEFAULT_CAPTURE_SETTINGS } from "./capture-settings.constants";
export {
  encryptPii,
  decryptPii,
  isPiiKey,
  isPiiValue,
  isPiiAttribute,
  encryptPiiInText,
  PII_CIPHERTEXT_PREFIX,
} from "./privacy/pii";
export { redactSecrets, SENSITIVE_TEXT_PATTERNS } from "./privacy/secret-text";
export {
  apiKeys,
  deadLetterQueue,
  deadLetterQueueAttempts,
  hosts,
  ingestEventReceipts,
  organizations,
  platformSettings,
  projects,
  projectSettings,
  serviceAccounts,
} from "./db/schema";
export { generateId } from "./db/generate-id";
export { createDb, dbPoolOptions, type Db, DB, schema } from "./db";
export { ApiKeyAuthenticator, apiKeyFromAuthorization } from "./auth/api-keys";
export type { ApiKeyAuthentication, ValidatedApiKey } from "./auth/api-keys.types";
export { HostMetricsTarget } from "./auth/host-metrics-target";
export { HOST_METRICS_PROJECT_SETTING } from "./auth/host-metrics-target.constants";
export { HostRegistry, normalizeHostName } from "./auth/host-registry";
export {
  QuickwitService,
  type QuickwitHit,
  type QuickwitSearchInput,
  type QuickwitSearchResponse,
  type QuickwitIndexDescription,
  type QuickwitSplit,
  QUICKWIT_WRITE_STATE,
  QuickwitIngestError,
  type QuickwitIngestResult,
  type QuickwitRejectedDocument,
  type QuickwitWriteState,
  QUICKWIT_DEFAULT_COMMIT_TIMEOUT_SECS,
  type EventLookupRange,
  type DuplicateReport,
} from "./quickwit";
export { QUICKWIT_INDEXES, QUICKWIT_INDEX_CONFIG } from "./quickwit/config";
export {
  WeeklySummaryService,
  type WeeklySummaryServiceDeps,
} from "./weekly-summary";
export * from "./telemetry-identity";
export { NATS_DEFAULT_DUPLICATE_WINDOW_NS, resolveDuplicateWindowNs } from "./nats/stream-config";
export * from "./aggregation";
