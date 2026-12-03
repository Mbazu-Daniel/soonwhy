import { index, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { generateId } from "../generate-id";
import { organizations } from "./organizations";
import { projects } from "./projects";

export const queueCommands = pgTable(
  "queue_commands",
  {
    id: text("id").primaryKey().$defaultFn(() => generateId()),
    orgId: text("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    projectId: text("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    queue: text("queue").notNull(),
    jobId: text("job_id").notNull(),
    action: text("action").notNull(),
    status: text("status").notNull().default("pending"),
    requestedBy: text("requested_by").notNull(),
    requestedAt: timestamp("requested_at").defaultNow().notNull(),
    claimedAt: timestamp("claimed_at"),
    completedAt: timestamp("completed_at"),
    result: text("result"),
  },
  (table) => [
    index("queue_commands_project_status_idx").on(table.projectId, table.status, table.requestedAt),
  ],
);

export type QueueCommandRow = typeof queueCommands.$inferSelect;
