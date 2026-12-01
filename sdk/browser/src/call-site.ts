const FRAME_LIKE = /^\s*at |@/;
const OWN_FRAMES = 2;

const callSites = new WeakMap<object, string>();

export function captureCallSite(): string | undefined {
  const stack = new Error().stack;
  if (!stack) return undefined;
  const lines = stack.split("\n");
  const header = FRAME_LIKE.test(lines[0] ?? "") ? 0 : 1;
  const frames = lines.slice(header + OWN_FRAMES).join("\n");
  return frames.trim() ? frames : undefined;
}

export function rememberCallSite(error: unknown, callSite: string | undefined): void {
  if (callSite && error && typeof error === "object" && !callSites.has(error)) callSites.set(error, callSite);
}

export function callSiteFor(error: unknown): string | undefined {
  return error && typeof error === "object" ? callSites.get(error) : undefined;
}
