import type { Breadcrumb } from "./error.types";

const MAX_BREADCRUMBS = 50;
const MAX_TEXT_LENGTH = 500;

function textOf(value: unknown): string {
  return typeof value === "string" ? value.slice(0, MAX_TEXT_LENGTH) : "";
}

function dataOf(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export function breadcrumbsOf(attributes: Record<string, unknown>): Breadcrumb[] {
  const raw = attributes.breadcrumbs;
  if (!Array.isArray(raw)) return [];
  return raw.slice(-MAX_BREADCRUMBS).flatMap((item): Breadcrumb[] => {
    if (!item || typeof item !== "object") return [];
    const crumb = item as Record<string, unknown>;
    const type = textOf(crumb.type);
    if (!type) return [];
    return [{ type, message: textOf(crumb.message), timestamp: textOf(crumb.timestamp), data: dataOf(crumb.data) }];
  });
}

export function withoutBreadcrumbs(attributes: Record<string, unknown>): Record<string, unknown> {
  const { breadcrumbs: _breadcrumbs, ...rest } = attributes;
  return rest;
}
