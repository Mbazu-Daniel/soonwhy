const MIN_VALID_NANOS = 946_684_800_000_000_000n;
const MAX_VALID_NANOS = 4_102_444_800_000_000_000n;

function validNanos(nano: string): bigint | null {
  try {
    const nanos = BigInt(nano);
    return nanos >= MIN_VALID_NANOS && nanos < MAX_VALID_NANOS ? nanos : null;
  } catch {
    return null;
  }
}

export function nanoTimestamp(nano: string): string | null {
  const nanos = validNanos(nano);
  if (nanos === null) return null;
  const date = new Date(Number(nanos / 1_000_000n));
  if (Number.isNaN(date.getTime())) return null;
  const frac = String(nanos % 1_000_000_000n).padStart(9, "0");
  return `${date.toISOString().slice(0, -5)}.${frac}Z`;
}

export function nanoToMs(nano: string): number {
  const nanos = validNanos(nano);
  return nanos === null ? 0 : Number(nanos / 1_000n) / 1_000;
}

export function spanDurationMs(startNano: string, endNano: string): number {
  const start = nanoToMs(startNano);
  const end = nanoToMs(endNano);
  return start > 0 && end >= start ? end - start : 0;
}
