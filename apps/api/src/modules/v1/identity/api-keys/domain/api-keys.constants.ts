export const API_KEY_SCOPES = ["ingest", "mcp:read", "mcp:write", "sourcemaps:write"] as const;
export const KEY_ADMIN_ROLES: ReadonlySet<string> = new Set(["owner", "admin"]);
