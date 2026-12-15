CREATE TYPE "public"."tracker_command_status" AS ENUM('sent', 'applied', 'no_response');--> statement-breakpoint
CREATE TYPE "public"."tracker_mode" AS ENUM('tracking', 'stow');--> statement-breakpoint
CREATE TABLE "tracker_commands" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"author_id" uuid NOT NULL,
	"mode" "tracker_mode" NOT NULL,
	"status" "tracker_command_status" DEFAULT 'sent' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"responded_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "tracker_commands" ADD CONSTRAINT "tracker_commands_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tracker_commands" ADD CONSTRAINT "tracker_commands_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tracker_commands_site_created_idx" ON "tracker_commands" USING btree ("site_id","created_at" DESC NULLS LAST);