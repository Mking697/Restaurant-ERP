CREATE TABLE "system_resets" (
	"id" text PRIMARY KEY NOT NULL,
	"performed_by" text NOT NULL,
	"performed_by_name" text NOT NULL,
	"reason" text NOT NULL,
	"tables_reset" integer NOT NULL,
	"backup_file_path" text NOT NULL,
	"performed_at" timestamp with time zone DEFAULT now() NOT NULL
);
