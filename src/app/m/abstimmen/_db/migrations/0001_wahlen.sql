-- VON HAND NACHGEZOGEN (generiert von drizzle-kit, dann ergänzt): `WITHOUT ROWID` an `wahl_urne` und
-- `wahl_stimmzettel` (drizzle kann es nicht ausdrücken; der Snapshot bleibt davon unberührt) und die
-- Audit-Trigger.
--
-- Wahlgeheimnis: `wahl_codes`, `wahl_urne` und `wahl_stimmzettel` sind im Audit ANONYM (Vorbild
-- `feedback/_db/migrations/0004_ehrlich_gesagt.sql`): fester Akteur `{"kind":"anonymous"}`, kein
-- Objektbezug, keine Korrelation, und als Zeit nur der Tagesbeginn (UTC) der Wahlerstellung aus
-- `wahlen.erstellt` — nie der Tag oder die Uhrzeit einer Abgabe. Ist die Wahl schon gelöscht (Kaskade),
-- der heutige Tagesbeginn. Wahlen, Kandidierende und Ergebnis sind gewöhnlich auditiert: dort handelt
-- die angemeldete Wahlleitung.
CREATE TABLE `wahl_codes` (
	`wahl_id` text NOT NULL,
	`nummer` integer NOT NULL,
	`hash` text NOT NULL,
	`lesbar` text,
	`verbraucht` integer DEFAULT false NOT NULL,
	`ungueltig` integer DEFAULT false NOT NULL,
	PRIMARY KEY(`wahl_id`, `nummer`),
	FOREIGN KEY (`wahl_id`) REFERENCES `wahlen`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "wahl_codes_lesbar" CHECK(lesbar IS NULL OR (verbraucht = 0 AND ungueltig = 0))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `wahl_codes_hash_idx` ON `wahl_codes` (`hash`);--> statement-breakpoint
CREATE TABLE `wahl_ergebnis` (
	`wahl_id` text PRIMARY KEY NOT NULL,
	`inhalt` text NOT NULL,
	`ausgezaehlt_am` integer NOT NULL,
	FOREIGN KEY (`wahl_id`) REFERENCES `wahlen`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `wahl_kandidaten` (
	`id` text PRIMARY KEY NOT NULL,
	`wahl_id` text NOT NULL,
	`name` text NOT NULL,
	`zusatz` text,
	`position` integer NOT NULL,
	FOREIGN KEY (`wahl_id`) REFERENCES `wahlen`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `wahl_kandidaten_wahl_idx` ON `wahl_kandidaten` (`wahl_id`,`position`);--> statement-breakpoint
CREATE TABLE `wahl_stimmzettel` (
	`id` text PRIMARY KEY NOT NULL,
	`wahl_id` text NOT NULL,
	`inhalt` text NOT NULL,
	FOREIGN KEY (`wahl_id`) REFERENCES `wahlen`(`id`) ON UPDATE no action ON DELETE cascade
) WITHOUT ROWID;
--> statement-breakpoint
CREATE INDEX `wahl_stimmzettel_wahl_idx` ON `wahl_stimmzettel` (`wahl_id`);--> statement-breakpoint
CREATE TABLE `wahl_urne` (
	`id` text PRIMARY KEY NOT NULL,
	`wahl_id` text NOT NULL,
	`chiffre` text NOT NULL,
	FOREIGN KEY (`wahl_id`) REFERENCES `wahlen`(`id`) ON UPDATE no action ON DELETE cascade
) WITHOUT ROWID;
--> statement-breakpoint
CREATE INDEX `wahl_urne_wahl_idx` ON `wahl_urne` (`wahl_id`);--> statement-breakpoint
CREATE TABLE `wahlen` (
	`id` text PRIMARY KEY NOT NULL,
	`besitzer_sub` text NOT NULL,
	`titel` text NOT NULL,
	`beschreibung` text DEFAULT '' NOT NULL,
	`plaetze` integer NOT NULL,
	`reihenfolge` text NOT NULL,
	`status` text NOT NULL,
	`frist` integer,
	`oeffentlicher_schluessel` text,
	`beamer_geheimnis` text NOT NULL,
	`ergebnis_oeffentlich` integer DEFAULT false NOT NULL,
	`erstellt` integer NOT NULL,
	CONSTRAINT "wahlen_status" CHECK(status IN ('entwurf','offen','geschlossen','ausgezaehlt')),
	CONSTRAINT "wahlen_reihenfolge" CHECK(reihenfolge IN ('alphabetisch','eingabe')),
	CONSTRAINT "wahlen_plaetze" CHECK(plaetze >= 1)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `wahlen_beamer_idx` ON `wahlen` (`beamer_geheimnis`);--> statement-breakpoint
CREATE INDEX `wahlen_besitzer_idx` ON `wahlen` (`besitzer_sub`);--> statement-breakpoint
CREATE TRIGGER audit_wahlen_create AFTER INSERT ON "wahlen"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'abstimmen', 'create', 'wahlen', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_wahlen_update AFTER UPDATE ON "wahlen"
WHEN OLD."id" IS NOT NEW."id" OR OLD."besitzer_sub" IS NOT NEW."besitzer_sub" OR OLD."titel" IS NOT NEW."titel" OR OLD."beschreibung" IS NOT NEW."beschreibung" OR OLD."plaetze" IS NOT NEW."plaetze" OR OLD."reihenfolge" IS NOT NEW."reihenfolge" OR OLD."status" IS NOT NEW."status" OR OLD."frist" IS NOT NEW."frist" OR OLD."oeffentlicher_schluessel" IS NOT NEW."oeffentlicher_schluessel" OR OLD."beamer_geheimnis" IS NOT NEW."beamer_geheimnis" OR OLD."ergebnis_oeffentlich" IS NOT NEW."ergebnis_oeffentlich" OR OLD."erstellt" IS NOT NEW."erstellt"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'abstimmen', 'update', 'wahlen', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_wahlen_delete AFTER DELETE ON "wahlen"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'abstimmen', 'delete', 'wahlen', suite_audit_reference(OLD.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_wahl_kandidaten_create AFTER INSERT ON "wahl_kandidaten"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'abstimmen', 'create', 'wahl_kandidaten', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_wahl_kandidaten_update AFTER UPDATE ON "wahl_kandidaten"
WHEN OLD."id" IS NOT NEW."id" OR OLD."wahl_id" IS NOT NEW."wahl_id" OR OLD."name" IS NOT NEW."name" OR OLD."zusatz" IS NOT NEW."zusatz" OR OLD."position" IS NOT NEW."position"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'abstimmen', 'update', 'wahl_kandidaten', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_wahl_kandidaten_delete AFTER DELETE ON "wahl_kandidaten"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'abstimmen', 'delete', 'wahl_kandidaten', suite_audit_reference(OLD.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_wahl_ergebnis_create AFTER INSERT ON "wahl_ergebnis"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'abstimmen', 'create', 'wahl_ergebnis', suite_audit_reference(NEW.wahl_id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_wahl_ergebnis_update AFTER UPDATE ON "wahl_ergebnis"
WHEN OLD."wahl_id" IS NOT NEW."wahl_id" OR OLD."inhalt" IS NOT NEW."inhalt" OR OLD."ausgezaehlt_am" IS NOT NEW."ausgezaehlt_am"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'abstimmen', 'update', 'wahl_ergebnis', suite_audit_reference(NEW.wahl_id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_wahl_ergebnis_delete AFTER DELETE ON "wahl_ergebnis"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'abstimmen', 'delete', 'wahl_ergebnis', suite_audit_reference(OLD.wahl_id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_wahl_codes_create AFTER INSERT ON "wahl_codes"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), COALESCE((SELECT CAST(w."erstellt" / 86400000 AS INTEGER) * 86400000 FROM "wahlen" w WHERE w."id" = NEW."wahl_id"), CAST(suite_audit_now() / 86400000 AS INTEGER) * 86400000), 'abstimmen', 'create', 'wahl_codes', NULL, '{"kind":"anonymous"}', 'success', 'database', NULL);
END;
--> statement-breakpoint
CREATE TRIGGER audit_wahl_codes_update AFTER UPDATE ON "wahl_codes"
WHEN OLD."wahl_id" IS NOT NEW."wahl_id" OR OLD."nummer" IS NOT NEW."nummer" OR OLD."hash" IS NOT NEW."hash" OR OLD."lesbar" IS NOT NEW."lesbar" OR OLD."verbraucht" IS NOT NEW."verbraucht" OR OLD."ungueltig" IS NOT NEW."ungueltig"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), COALESCE((SELECT CAST(w."erstellt" / 86400000 AS INTEGER) * 86400000 FROM "wahlen" w WHERE w."id" = NEW."wahl_id"), CAST(suite_audit_now() / 86400000 AS INTEGER) * 86400000), 'abstimmen', 'update', 'wahl_codes', NULL, '{"kind":"anonymous"}', 'success', 'database', NULL);
END;
--> statement-breakpoint
CREATE TRIGGER audit_wahl_codes_delete AFTER DELETE ON "wahl_codes"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), COALESCE((SELECT CAST(w."erstellt" / 86400000 AS INTEGER) * 86400000 FROM "wahlen" w WHERE w."id" = OLD."wahl_id"), CAST(suite_audit_now() / 86400000 AS INTEGER) * 86400000), 'abstimmen', 'delete', 'wahl_codes', NULL, '{"kind":"anonymous"}', 'success', 'database', NULL);
END;
--> statement-breakpoint
CREATE TRIGGER audit_wahl_urne_create AFTER INSERT ON "wahl_urne"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), COALESCE((SELECT CAST(w."erstellt" / 86400000 AS INTEGER) * 86400000 FROM "wahlen" w WHERE w."id" = NEW."wahl_id"), CAST(suite_audit_now() / 86400000 AS INTEGER) * 86400000), 'abstimmen', 'create', 'wahl_urne', NULL, '{"kind":"anonymous"}', 'success', 'database', NULL);
END;
--> statement-breakpoint
CREATE TRIGGER audit_wahl_urne_update AFTER UPDATE ON "wahl_urne"
WHEN OLD."id" IS NOT NEW."id" OR OLD."wahl_id" IS NOT NEW."wahl_id" OR OLD."chiffre" IS NOT NEW."chiffre"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), COALESCE((SELECT CAST(w."erstellt" / 86400000 AS INTEGER) * 86400000 FROM "wahlen" w WHERE w."id" = NEW."wahl_id"), CAST(suite_audit_now() / 86400000 AS INTEGER) * 86400000), 'abstimmen', 'update', 'wahl_urne', NULL, '{"kind":"anonymous"}', 'success', 'database', NULL);
END;
--> statement-breakpoint
CREATE TRIGGER audit_wahl_urne_delete AFTER DELETE ON "wahl_urne"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), COALESCE((SELECT CAST(w."erstellt" / 86400000 AS INTEGER) * 86400000 FROM "wahlen" w WHERE w."id" = OLD."wahl_id"), CAST(suite_audit_now() / 86400000 AS INTEGER) * 86400000), 'abstimmen', 'delete', 'wahl_urne', NULL, '{"kind":"anonymous"}', 'success', 'database', NULL);
END;
--> statement-breakpoint
CREATE TRIGGER audit_wahl_stimmzettel_create AFTER INSERT ON "wahl_stimmzettel"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), COALESCE((SELECT CAST(w."erstellt" / 86400000 AS INTEGER) * 86400000 FROM "wahlen" w WHERE w."id" = NEW."wahl_id"), CAST(suite_audit_now() / 86400000 AS INTEGER) * 86400000), 'abstimmen', 'create', 'wahl_stimmzettel', NULL, '{"kind":"anonymous"}', 'success', 'database', NULL);
END;
--> statement-breakpoint
CREATE TRIGGER audit_wahl_stimmzettel_update AFTER UPDATE ON "wahl_stimmzettel"
WHEN OLD."id" IS NOT NEW."id" OR OLD."wahl_id" IS NOT NEW."wahl_id" OR OLD."inhalt" IS NOT NEW."inhalt"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), COALESCE((SELECT CAST(w."erstellt" / 86400000 AS INTEGER) * 86400000 FROM "wahlen" w WHERE w."id" = NEW."wahl_id"), CAST(suite_audit_now() / 86400000 AS INTEGER) * 86400000), 'abstimmen', 'update', 'wahl_stimmzettel', NULL, '{"kind":"anonymous"}', 'success', 'database', NULL);
END;
--> statement-breakpoint
CREATE TRIGGER audit_wahl_stimmzettel_delete AFTER DELETE ON "wahl_stimmzettel"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), COALESCE((SELECT CAST(w."erstellt" / 86400000 AS INTEGER) * 86400000 FROM "wahlen" w WHERE w."id" = OLD."wahl_id"), CAST(suite_audit_now() / 86400000 AS INTEGER) * 86400000), 'abstimmen', 'delete', 'wahl_stimmzettel', NULL, '{"kind":"anonymous"}', 'success', 'database', NULL);
END;
