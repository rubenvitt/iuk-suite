CREATE TABLE `api_schluessel` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`hash` text NOT NULL,
	`anfang` text NOT NULL,
	`recht` text NOT NULL,
	`bereich_ids` text DEFAULT '[]' NOT NULL,
	`angelegt_am` integer NOT NULL,
	`zuletzt_am` integer,
	`widerrufen_am` integer,
	CONSTRAINT "api_schluessel_bereich_ids_json" CHECK(json_valid(bereich_ids))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `api_schluessel_hash_idx` ON `api_schluessel` (`hash`);--> statement-breakpoint
CREATE TABLE `audit_outbox` (
	`id` text PRIMARY KEY NOT NULL,
	`occurred_at` integer NOT NULL,
	`module` text NOT NULL,
	`action` text NOT NULL,
	`object_type` text NOT NULL,
	`object_ref` text,
	`actor` text NOT NULL,
	`result` text NOT NULL,
	`origin` text NOT NULL,
	`correlation_id` text,
	CONSTRAINT "audit_outbox_actor_json" CHECK(json_valid("audit_outbox"."actor"))
);
--> statement-breakpoint
CREATE INDEX `audit_outbox_occurred_idx` ON `audit_outbox` (`occurred_at`,`id`);--> statement-breakpoint
CREATE TABLE `bereiche` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`slug` text NOT NULL,
	`sortierung` integer DEFAULT 0 NOT NULL,
	`lesen` text DEFAULT '[]' NOT NULL,
	`schreiben` text DEFAULT '[]' NOT NULL,
	`freigabe_an` integer DEFAULT false NOT NULL,
	`freigabe_token` text,
	`freigabe_hash` text,
	`freigabe_gueltig_tage` integer,
	`freigabe_ablauf_am` integer,
	`angelegt_am` integer NOT NULL,
	`geaendert_am` integer NOT NULL,
	CONSTRAINT "bereiche_lesen_json" CHECK(json_valid(lesen)),
	CONSTRAINT "bereiche_schreiben_json" CHECK(json_valid(schreiben))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bereiche_slug_idx` ON `bereiche` (`slug`);--> statement-breakpoint
CREATE UNIQUE INDEX `bereiche_freigabe_hash_idx` ON `bereiche` (`freigabe_hash`);--> statement-breakpoint
CREATE TABLE `seiten_dateien` (
	`id` text PRIMARY KEY NOT NULL,
	`seite_id` text NOT NULL,
	`name` text NOT NULL,
	`mime` text NOT NULL,
	`art` text NOT NULL,
	`groesse` integer NOT NULL,
	`angelegt_am` integer NOT NULL,
	`angelegt_von_sub` text,
	`angelegt_von_name` text,
	FOREIGN KEY (`seite_id`) REFERENCES `seiten`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `seiten_dateien_seite_idx` ON `seiten_dateien` (`seite_id`);--> statement-breakpoint
CREATE TABLE `freigabe_aufrufe` (
	`bereich_id` text NOT NULL,
	`tag` text NOT NULL,
	`anzahl` integer DEFAULT 0 NOT NULL,
	`zuletzt_am` integer NOT NULL,
	PRIMARY KEY(`bereich_id`, `tag`),
	FOREIGN KEY (`bereich_id`) REFERENCES `bereiche`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `revisionen` (
	`id` text PRIMARY KEY NOT NULL,
	`seite_id` text NOT NULL,
	`nr` integer NOT NULL,
	`titel` text NOT NULL,
	`inhalt` text NOT NULL,
	`notiz` text DEFAULT '' NOT NULL,
	`am` integer NOT NULL,
	`von_sub` text,
	`von_name` text,
	FOREIGN KEY (`seite_id`) REFERENCES `seiten`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `revisionen_seite_nr_idx` ON `revisionen` (`seite_id`,`nr`);--> statement-breakpoint
CREATE TABLE `seiten` (
	`id` text PRIMARY KEY NOT NULL,
	`bereich_id` text NOT NULL,
	`eltern_id` text,
	`titel` text NOT NULL,
	`slug` text NOT NULL,
	`inhalt` text DEFAULT '' NOT NULL,
	`sortierung` integer DEFAULT 0 NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	`angelegt_am` integer NOT NULL,
	`geaendert_am` integer NOT NULL,
	`geaendert_von_sub` text,
	`geaendert_von_name` text,
	`geloescht_am` integer,
	FOREIGN KEY (`bereich_id`) REFERENCES `bereiche`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `seiten_bereich_slug_idx` ON `seiten` (`bereich_id`,`slug`);--> statement-breakpoint
CREATE INDEX `seiten_baum_idx` ON `seiten` (`bereich_id`,`eltern_id`,`sortierung`);
--> statement-breakpoint
CREATE TRIGGER audit_bereiche_create AFTER INSERT ON "bereiche"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wiki', 'create', 'bereiche', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_bereiche_update AFTER UPDATE ON "bereiche"
WHEN OLD."id" IS NOT NEW."id" OR OLD."name" IS NOT NEW."name" OR OLD."slug" IS NOT NEW."slug" OR OLD."sortierung" IS NOT NEW."sortierung" OR OLD."lesen" IS NOT NEW."lesen" OR OLD."schreiben" IS NOT NEW."schreiben" OR OLD."freigabe_an" IS NOT NEW."freigabe_an" OR OLD."freigabe_token" IS NOT NEW."freigabe_token" OR OLD."freigabe_hash" IS NOT NEW."freigabe_hash" OR OLD."freigabe_gueltig_tage" IS NOT NEW."freigabe_gueltig_tage" OR OLD."freigabe_ablauf_am" IS NOT NEW."freigabe_ablauf_am" OR OLD."angelegt_am" IS NOT NEW."angelegt_am" OR OLD."geaendert_am" IS NOT NEW."geaendert_am"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wiki', 'update', 'bereiche', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_bereiche_delete AFTER DELETE ON "bereiche"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wiki', 'delete', 'bereiche', suite_audit_reference(OLD.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_seiten_create AFTER INSERT ON "seiten"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wiki', 'create', 'seiten', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_seiten_update AFTER UPDATE ON "seiten"
WHEN OLD."id" IS NOT NEW."id" OR OLD."bereich_id" IS NOT NEW."bereich_id" OR OLD."eltern_id" IS NOT NEW."eltern_id" OR OLD."titel" IS NOT NEW."titel" OR OLD."slug" IS NOT NEW."slug" OR OLD."inhalt" IS NOT NEW."inhalt" OR OLD."sortierung" IS NOT NEW."sortierung" OR OLD."revision" IS NOT NEW."revision" OR OLD."angelegt_am" IS NOT NEW."angelegt_am" OR OLD."geaendert_am" IS NOT NEW."geaendert_am" OR OLD."geaendert_von_sub" IS NOT NEW."geaendert_von_sub" OR OLD."geaendert_von_name" IS NOT NEW."geaendert_von_name" OR OLD."geloescht_am" IS NOT NEW."geloescht_am"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wiki', 'update', 'seiten', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_seiten_delete AFTER DELETE ON "seiten"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wiki', 'delete', 'seiten', suite_audit_reference(OLD.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_revisionen_create AFTER INSERT ON "revisionen"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wiki', 'create', 'revisionen', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_revisionen_update AFTER UPDATE ON "revisionen"
WHEN OLD."id" IS NOT NEW."id" OR OLD."seite_id" IS NOT NEW."seite_id" OR OLD."nr" IS NOT NEW."nr" OR OLD."titel" IS NOT NEW."titel" OR OLD."inhalt" IS NOT NEW."inhalt" OR OLD."notiz" IS NOT NEW."notiz" OR OLD."am" IS NOT NEW."am" OR OLD."von_sub" IS NOT NEW."von_sub" OR OLD."von_name" IS NOT NEW."von_name"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wiki', 'update', 'revisionen', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_revisionen_delete AFTER DELETE ON "revisionen"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wiki', 'delete', 'revisionen', suite_audit_reference(OLD.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_seiten_dateien_create AFTER INSERT ON "seiten_dateien"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wiki', 'create', 'seiten_dateien', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_seiten_dateien_update AFTER UPDATE ON "seiten_dateien"
WHEN OLD."id" IS NOT NEW."id" OR OLD."seite_id" IS NOT NEW."seite_id" OR OLD."name" IS NOT NEW."name" OR OLD."mime" IS NOT NEW."mime" OR OLD."art" IS NOT NEW."art" OR OLD."groesse" IS NOT NEW."groesse" OR OLD."angelegt_am" IS NOT NEW."angelegt_am" OR OLD."angelegt_von_sub" IS NOT NEW."angelegt_von_sub" OR OLD."angelegt_von_name" IS NOT NEW."angelegt_von_name"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wiki', 'update', 'seiten_dateien', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_seiten_dateien_delete AFTER DELETE ON "seiten_dateien"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wiki', 'delete', 'seiten_dateien', suite_audit_reference(OLD.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_api_schluessel_create AFTER INSERT ON "api_schluessel"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wiki', 'create', 'api_schluessel', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_api_schluessel_update AFTER UPDATE ON "api_schluessel"
WHEN OLD."id" IS NOT NEW."id" OR OLD."name" IS NOT NEW."name" OR OLD."hash" IS NOT NEW."hash" OR OLD."anfang" IS NOT NEW."anfang" OR OLD."recht" IS NOT NEW."recht" OR OLD."bereich_ids" IS NOT NEW."bereich_ids" OR OLD."angelegt_am" IS NOT NEW."angelegt_am" OR OLD."widerrufen_am" IS NOT NEW."widerrufen_am"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wiki', 'update', 'api_schluessel', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_api_schluessel_delete AFTER DELETE ON "api_schluessel"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wiki', 'delete', 'api_schluessel', suite_audit_reference(OLD.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
-- Volltextsuche (von Hand, Drizzle kennt keine virtuellen Tabellen). Eigener Inhalt statt `content=seiten`:
-- `seiten` hat eine Text-Kennung, und deren implizite rowid darf VACUUM neu vergeben.
CREATE VIRTUAL TABLE `seiten_suche` USING fts5(seite_id UNINDEXED, bereich_id UNINDEXED, titel, inhalt, tokenize = 'unicode61 remove_diacritics 2');
--> statement-breakpoint
CREATE TRIGGER suche_seiten_create AFTER INSERT ON "seiten" WHEN NEW."geloescht_am" IS NULL
BEGIN
  INSERT INTO seiten_suche (seite_id, bereich_id, titel, inhalt) VALUES (NEW.id, NEW.bereich_id, NEW.titel, NEW.inhalt);
END;
--> statement-breakpoint
CREATE TRIGGER suche_seiten_update AFTER UPDATE ON "seiten"
WHEN OLD."titel" IS NOT NEW."titel" OR OLD."inhalt" IS NOT NEW."inhalt" OR OLD."bereich_id" IS NOT NEW."bereich_id" OR OLD."geloescht_am" IS NOT NEW."geloescht_am" OR OLD."id" IS NOT NEW."id"
BEGIN
  DELETE FROM seiten_suche WHERE seite_id = OLD.id;
  INSERT INTO seiten_suche (seite_id, bereich_id, titel, inhalt) SELECT NEW.id, NEW.bereich_id, NEW.titel, NEW.inhalt WHERE NEW."geloescht_am" IS NULL;
END;
--> statement-breakpoint
CREATE TRIGGER suche_seiten_delete AFTER DELETE ON "seiten"
BEGIN
  DELETE FROM seiten_suche WHERE seite_id = OLD.id;
END;
