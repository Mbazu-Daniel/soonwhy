CREATE TABLE "telemetry_erasures" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"requested_by" text,
	"requested_at" timestamp DEFAULT now() NOT NULL,
	"not_before" timestamp DEFAULT now() NOT NULL,
	"next_attempt_at" timestamp DEFAULT now() NOT NULL,
	"submitted_at" timestamp,
	"completed_at" timestamp
);--> statement-breakpoint
CREATE UNIQUE INDEX "telemetry_erasures_org_uidx" ON "telemetry_erasures" USING btree ("org_id");--> statement-breakpoint
CREATE INDEX "telemetry_erasures_status_next_idx" ON "telemetry_erasures" USING btree ("status","next_attempt_at");
