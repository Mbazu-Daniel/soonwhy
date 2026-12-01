import type { ParsedResource } from "../interfaces/resource";

export type RawScope = { name?: string; version?: string };

export function withScope(resource: ParsedResource, scope: RawScope | undefined): ParsedResource {
  const name = scope?.name?.slice(0, 256);
  if (!name) return resource;
  const version = scope?.version?.slice(0, 64);
  return { ...resource, scopeName: name, ...(version ? { scopeVersion: version } : {}) };
}
