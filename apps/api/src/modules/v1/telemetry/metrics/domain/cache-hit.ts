import { attributesOf, intervalMs } from "./redis-counters";
import type { CacheRole, CacheRoles } from "./cache-hit.types";
import type { CounterSource } from "./redis-counters.types";

export function cacheHitFromGrowth(sources: CounterSource[], range: { from: string; interval: string }, rolesOf: CacheRoles): Map<string, number> {
  const step = intervalMs(range.interval);
  const start = Date.parse(range.from);
  const series = new Map<string, { instance: string; roles: CacheRole[]; points: Array<{ at: number; value: number }> }>();
  for (const source of sources) {
    const at = Date.parse(source.timestamp ?? "");
    if (!Number.isFinite(at) || typeof source.value !== "number" || !Number.isFinite(source.value)) continue;
    const attributes = attributesOf(source.attributes);
    const instance = typeof attributes.instance === "string" ? attributes.instance : "";
    const roles = instance ? rolesOf(attributes) : [];
    if (roles.length === 0) continue;
    const key = `${instance}|${roles.join(",")}`;
    const entry = series.get(key) ?? { instance, roles, points: [] };
    entry.points.push({ at, value: source.value });
    series.set(key, entry);
  }

  const totals = new Map<string, { bucket: number; requests: number; misses: number }>();
  for (const { instance, roles, points } of series.values()) {
    points.sort((left, right) => left.at - right.at);
    for (let index = 1; index < points.length; index += 1) {
      const current = points[index]!;
      const previous = points[index - 1]!;
      if (current.at < start) continue;
      const growth = current.value >= previous.value ? current.value - previous.value : current.value;
      const bucket = Math.floor(current.at / step) * step;
      const entry = totals.get(`${instance}|${bucket}`) ?? { bucket, requests: 0, misses: 0 };
      if (roles.includes("requests")) entry.requests += growth;
      if (roles.includes("misses")) entry.misses += growth;
      totals.set(`${instance}|${bucket}`, entry);
    }
  }

  const latest = new Map<string, { bucket: number; percent: number }>();
  for (const [id, entry] of totals) {
    if (entry.requests <= 0) continue;
    const instance = id.slice(0, id.lastIndexOf("|"));
    const percent = Math.min(100, Math.max(0, (1 - entry.misses / entry.requests) * 100));
    const seen = latest.get(instance);
    if (!seen || entry.bucket > seen.bucket) latest.set(instance, { bucket: entry.bucket, percent });
  }
  return new Map([...latest].map(([instance, value]) => [instance, value.percent]));
}
