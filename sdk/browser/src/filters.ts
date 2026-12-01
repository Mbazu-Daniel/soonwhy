import { DEDUPE_WINDOW_MS, MAX_EVENTS_PER_MINUTE, RATE_WINDOW_MS } from "./constants.js";

export function isIgnored(message: string, patterns: ReadonlyArray<string | RegExp>): boolean {
  return patterns.some((pattern) => (typeof pattern === "string" ? message.includes(pattern) : pattern.test(message)));
}

export class EventGate {
  private readonly seen = new Map<string, number>();
  private recent: number[] = [];

  allow(key: string, now: number): boolean {
    const last = this.seen.get(key);
    if (last !== undefined && now - last < DEDUPE_WINDOW_MS) return false;
    this.recent = this.recent.filter((time) => now - time < RATE_WINDOW_MS);
    if (this.recent.length >= MAX_EVENTS_PER_MINUTE) return false;
    this.seen.set(key, now);
    this.recent.push(now);
    if (this.seen.size > 100) {
      for (const [entry, time] of this.seen) if (now - time >= DEDUPE_WINDOW_MS) this.seen.delete(entry);
    }
    return true;
  }
}
