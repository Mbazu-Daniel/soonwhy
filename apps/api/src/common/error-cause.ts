const MAX_CAUSE_DEPTH = 32;

export function* causeChain(error: unknown): Generator<object> {
  const seen = new Set<object>();
  let current: unknown = error;
  while (current && typeof current === "object" && !seen.has(current) && seen.size < MAX_CAUSE_DEPTH) {
    seen.add(current);
    yield current;
    current = (current as { cause?: unknown }).cause;
  }
}
