import { outsideQuotes, parenthesesBalanced } from "./user-query";

export function quickwitTerm(field: string, value: string): string {
  const escaped = value.replace(/[+\-=&|><!(){}[\]^"~*?:\\/]/g, "\\$&");
  return `${field}:"${escaped}"`;
}

function scoped(tenant: string, extra: string): string {
  if (extra === "*") return tenant;
  const { text, balanced } = outsideQuotes(extra);
  if (!balanced || !parenthesesBalanced(text)) {
    throw new Error("A telemetry filter must have balanced quotes and parentheses so it cannot escape its tenant");
  }
  if (text.includes("'")) {
    throw new Error("A telemetry filter cannot use single quotes outside a quoted term, because they can hide parentheses from the tenant guard");
  }
  return `${tenant} AND (${extra})`;
}

export function quickwitTenantQuery(
  orgId: string,
  projectId: string,
  extra = "*",
): string {
  const tenant = `${quickwitTerm("org_id", orgId)} AND ${quickwitTerm("project_id", projectId)}`;
  return scoped(tenant, extra);
}

export function quickwitOrgQuery(orgId: string, extra = "*"): string {
  const tenant = quickwitTerm("org_id", orgId);
  return scoped(tenant, extra);
}

export function quickwitTimestamp(value: string): number {
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp))
    throw new Error(`Invalid telemetry timestamp: ${value}`);
  return Math.floor(timestamp / 1000);
}

export function sanitizeRequestUrl(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.pathname + parsed.search;
  } catch {
    return url;
  }
}

export function quickwitSource<T = Record<string, unknown>>(
  hit: unknown,
): T | undefined {
  return ((hit as { _source?: T } | undefined)?._source ??
    hit) as T | undefined;
}
