import { index, integer, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { generateId } from "../generate-id";
import { organizations } from "./organizations";
import { projects } from "./projects";

export const sourceMaps = pgTable(
  "source_maps",
  {
    id: text("id").primaryKey().$defaultFn(() => generateId()),
    orgId: text("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    projectId: text("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    release: text("release").notNull(),
    path: text("path").notNull(),
    content: text("content").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("source_maps_release_path_uidx").on(table.projectId, table.release, table.path),
    index("source_maps_project_created_idx").on(table.projectId, table.createdAt),
  ],
);

export type SourceMapRow = typeof sourceMaps.$inferSelect;
