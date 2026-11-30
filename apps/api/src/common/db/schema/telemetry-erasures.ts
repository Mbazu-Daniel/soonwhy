import { index, integer, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

export const telemetryErasures = pgTable(
  "telemetry_erasures",
  {
    id: text("id").primaryKey(),
    orgId: text("org_id").notNull(),
    projectId: text("project_id").notNull().default(""),
    status: text("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    requestedBy: text("requested_by"),
    requestedAt: timestamp("requested_at").notNull().defaultNow(),
    notBefore: timestamp("not_before").notNull().defaultNow(),
    nextAttemptAt: timestamp("next_attempt_at").notNull().defaultNow(),
    submittedAt: timestamp("submitted_at"),
    completedAt: timestamp("completed_at"),
  },
  (table) => [
    uniqueIndex("telemetry_erasures_scope_uidx").on(table.orgId, table.projectId),
    index("telemetry_erasures_status_next_idx").on(table.status, table.nextAttemptAt),
  ],
);
