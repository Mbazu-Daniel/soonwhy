import { and, count, eq, inArray, sql } from "drizzle-orm";
import { db } from "../../../../../common/db";
import { sourceMaps } from "../../../../../common/db/schema/source-maps";
import { decodeMap, encodeMap } from "../domain/source-map.codec";
import type { PreparedMap, SourceMapScope } from "../domain/source-map.types";

export async function countReleaseMaps(scope: SourceMapScope, release: string): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(sourceMaps)
    .where(releaseWhere(scope, release));
  return row?.total ?? 0;
}

export async function saveMaps(scope: SourceMapScope, release: string, maps: PreparedMap[]): Promise<void> {
  await db
    .insert(sourceMaps)
    .values(maps.map((map) => ({ ...scope, release, path: map.path, content: encodeMap(map.json), sizeBytes: map.size })))
    .onConflictDoUpdate({
      target: [sourceMaps.projectId, sourceMaps.release, sourceMaps.path],
      set: { content: sql`excluded.content`, sizeBytes: sql`excluded.size_bytes`, createdAt: new Date() },
    });
}

function releaseWhere(scope: SourceMapScope, release: string) {
  return and(eq(sourceMaps.projectId, scope.projectId), eq(sourceMaps.orgId, scope.orgId), eq(sourceMaps.release, release));
}

export async function listMapPaths(scope: SourceMapScope, release: string): Promise<string[]> {
  const rows = await db.select({ path: sourceMaps.path }).from(sourceMaps).where(releaseWhere(scope, release));
  return rows.map((row) => row.path);
}

export async function loadMaps(scope: SourceMapScope, release: string, paths: string[]): Promise<Map<string, string>> {
  if (paths.length === 0) return new Map();
  const rows = await db
    .select({ path: sourceMaps.path, content: sourceMaps.content })
    .from(sourceMaps)
    .where(and(releaseWhere(scope, release), inArray(sourceMaps.path, paths)));
  return new Map(rows.map((row) => [row.path, decodeMap(row.content)]));
}
