import { generateId } from "../generate-id";
import { boolean, index, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { organizations } from "./organizations";
import { projects } from "./projects";
import { notificationChannels } from "./notification_channels";

export const webhookAttempts = pgTable(
  "webhook_attempts",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => generateId()),
    orgId: text("org_id")
      .references(() => organizations.id, { onDelete: "cascade" })
      .notNull(),
    projectId: text("project_id")
      .references(() => projects.id, { onDelete: "cascade" })
      .notNull(),
    channelId: text("channel_id").references(() => notificationChannels.id, {
      onDelete: "set null",
    }),
    urlHost: text("url_host").notNull(),
    eventType: text("event_type").notNull(),
    statusCode: integer("status_code"),
    ok: boolean("ok").notNull(),
    durationMs: integer("duration_ms").notNull(),
    error: text("error"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("webhook_attempts_project_created_idx").on(table.projectId, table.createdAt),
    index("webhook_attempts_channel_created_idx").on(table.channelId, table.createdAt),
  ],
);
