import { causeChain } from "../../../../../common/error-cause";
function httpStatusOf(error: unknown): number | undefined {
  for (const link of causeChain(error)) {
    const candidate = link as { statusCode?: unknown; status?: unknown };
    for (const value of [candidate.statusCode, candidate.status]) {
      if (typeof value === "number" && value >= 100 && value <= 599) return value;
    }
  }
  return undefined;
}

export async function generateStructured<T>(
  run: (jsonPromptInjection: boolean) => Promise<T>,
): Promise<T> {
  try {
    return await run(false);
  } catch (error) {
    if (httpStatusOf(error) !== 400) throw error;
    return run(true);
  }
}
