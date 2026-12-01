import type { SessionCredential, SessionRequest } from "./session-credential.types";

const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const SESSION_COOKIE = /(?:^|;\s*)(?:__Secure-)?[\w.-]*session_token=/;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function originOf(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const { origin } = new URL(value);
    return origin === "null" ? null : origin;
  } catch {
    return null;
  }
}

function fromDashboard(request: SessionRequest, allowed: readonly string[]): boolean {
  const sender = originOf(first(request.headers.origin)) ?? originOf(first(request.headers.referer));
  return sender !== null && allowed.some((origin) => originOf(origin) === sender);
}

export function sessionCredential(request: SessionRequest, dashboardOrigins: readonly string[]): SessionCredential | null {
  const authorization = first(request.headers.authorization);
  if (authorization) return { headers: { authorization: `Bearer ${authorization.replace("Bearer ", "")}` }, viaCookie: false };

  const cookie = first(request.headers.cookie);
  if (!cookie || !SESSION_COOKIE.test(cookie)) return null;
  if (WRITE_METHODS.has(request.method.toUpperCase()) && !fromDashboard(request, dashboardOrigins)) return null;
  return { headers: { cookie }, viaCookie: true };
}
