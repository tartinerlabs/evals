CREATE TABLE "runs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"experiment_run_id" uuid NOT NULL,
	"experiment_id" text NOT NULL,
	"task_id" text NOT NULL,
	"setup_id" text NOT NULL,
	"model" text NOT NULL,
	"status" text NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"record" jsonb NOT NULL
);
--> statement-breakpoint
CREATE INDEX "runs_experiment_run_id_index" ON "runs" USING btree ("experiment_run_id");--> statement-breakpoint
CREATE INDEX "runs_started_at_index" ON "runs" USING btree ("started_at" DESC NULLS LAST);