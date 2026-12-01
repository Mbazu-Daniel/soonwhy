export type CacheRole = "requests" | "misses";

export type CacheRoles = (attributes: Record<string, unknown>) => CacheRole[];
