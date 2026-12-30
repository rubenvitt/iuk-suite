CREATE TABLE `mcp_anmeldung` (
	`hash` text PRIMARY KEY NOT NULL,
	`sub` text NOT NULL,
	`angemeldet_seit` integer NOT NULL,
	`laeuft_ab` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `totes_refresh_token` (
	`hash` text PRIMARY KEY NOT NULL,
	`gestorben_am` integer NOT NULL
);
