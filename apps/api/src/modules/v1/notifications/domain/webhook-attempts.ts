import { MAX_ATTEMPT_ERROR_LENGTH } from "./webhook-attempts.constants";

export function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "invalid-url";
  }
}

export function clipError(error: string | undefined): string | null {
  if (!error) return null;
  return error.slice(0, MAX_ATTEMPT_ERROR_LENGTH);
}

export function successRate(attempts: number, succeeded: number): number {
  return attempts > 0 ? succeeded / attempts : 1;
}

export function toNumber(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}
