ALTER TABLE "telemetry_erasures" ADD COLUMN "project_id" text DEFAULT '' NOT NULL;--> statement-breakpoint
DROP INDEX "telemetry_erasures_org_uidx";--> statement-breakpoint
CREATE UNIQUE INDEX "telemetry_erasures_scope_uidx" ON "telemetry_erasures" USING btree ("org_id","project_id");
