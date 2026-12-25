ALTER TABLE "messages" DROP CONSTRAINT "messages_sender_guest_id_guest_sessions_id_fk";
--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_sender_guest_id_guest_sessions_id_fk" FOREIGN KEY ("sender_guest_id") REFERENCES "public"."guest_sessions"("id") ON DELETE cascade ON UPDATE no action;