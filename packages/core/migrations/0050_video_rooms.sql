-- Built-in video rooms (plan 12:00 PM design). Add-only: new columns with defaults, no row touched.
ALTER TABLE `club_meetings` ADD `kind` text DEFAULT 'meeting' NOT NULL;--> statement-breakpoint
ALTER TABLE `club_meetings` ADD `video_room` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `club_meetings` ADD `room_id` text;--> statement-breakpoint
ALTER TABLE `club_meetings` ADD `room_opened_at` integer;--> statement-breakpoint
ALTER TABLE `club_meetings` ADD `room_closed_at` integer;--> statement-breakpoint
ALTER TABLE `club_meeting_rsvps` ADD `room_participant_id` text;--> statement-breakpoint
ALTER TABLE `club_meeting_rsvps` ADD `room_removed_at` integer;--> statement-breakpoint
ALTER TABLE `profiles` ADD `video_removed_at` integer;
