CREATE TABLE `candidates` (
	`task_id` integer NOT NULL,
	`item_id` text NOT NULL,
	`rule_score` real,
	`llm_score` real,
	`final_score` real,
	`level` text,
	`reasons` text,
	`concerns` text,
	`user_verdict` text,
	`judged_at` integer,
	`notified_at` integer,
	PRIMARY KEY(`task_id`, `item_id`),
	FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`item_id`) REFERENCES `found_items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `found_items` (
	`id` text PRIMARY KEY NOT NULL,
	`source_id` text NOT NULL,
	`external_id` text NOT NULL,
	`title` text NOT NULL,
	`description` text,
	`category` text,
	`found_at` integer,
	`place_text` text,
	`city` text,
	`district` text,
	`custodian` text,
	`custodian_phone` text,
	`url` text,
	`raw` text,
	`first_seen_at` integer NOT NULL,
	`last_seen_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `found_items_source_found_idx` ON `found_items` (`source_id`,`found_at`);--> statement-breakpoint
CREATE INDEX `found_items_first_seen_idx` ON `found_items` (`first_seen_at`);--> statement-breakpoint
CREATE TABLE `source_state` (
	`source_id` text PRIMARY KEY NOT NULL,
	`status` text,
	`last_run_at` integer,
	`last_success_at` integer,
	`last_error` text,
	`last_item_count` integer,
	`last_seen_found_at` integer,
	`covered_from` integer
);
--> statement-breakpoint
CREATE TABLE `tasks` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`title` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`category` text,
	`lost_from` integer NOT NULL,
	`lost_to` integer,
	`places` text DEFAULT '[]' NOT NULL,
	`source_ids` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`expires_at` integer NOT NULL,
	`ended_at` integer,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `tasks_status_idx` ON `tasks` (`status`);