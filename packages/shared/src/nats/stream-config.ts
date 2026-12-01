const NANOSECONDS_PER_SECOND = 1_000_000_000;

export const NATS_DEFAULT_MAX_AGE_NS = 24 * 60 * 60 * NANOSECONDS_PER_SECOND;
export const NATS_DEFAULT_DUPLICATE_WINDOW_NS = 60 * 60 * NANOSECONDS_PER_SECOND;

export function resolveDuplicateWindowNs(configured: string | undefined, maxAgeNs: number): number {
  const requested = configured === undefined ? NATS_DEFAULT_DUPLICATE_WINDOW_NS : Number(configured);
  if (!Number.isFinite(requested) || requested <= 0) return NATS_DEFAULT_DUPLICATE_WINDOW_NS;
  return Math.min(requested, maxAgeNs);
}

export function positiveNumberFromEnv(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw.trim() === "") return fallback;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

export function isNatsNotFound(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const { code, status, message } = error as { code?: unknown; status?: unknown; message?: unknown };
  const api = (error as { apiError?: () => { code?: number } }).apiError?.call(error);
  return code === 404 || code === "404" || status === 404 || api?.code === 404 || (typeof message === "string" && /not found/i.test(message));
}
