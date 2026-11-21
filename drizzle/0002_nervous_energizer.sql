CREATE TABLE `job_runs` (
	`name` text PRIMARY KEY NOT NULL,
	`last_run_at` integer NOT NULL,
	`last_status` text NOT NULL,
	`last_error` text,
	`last_duration_ms` integer
);
