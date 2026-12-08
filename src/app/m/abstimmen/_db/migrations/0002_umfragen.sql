-- VON HAND NACHGEZOGEN (generiert von drizzle-kit, dann ergänzt): `WITHOUT ROWID` an `umfrage_antworten`
-- (drizzle kann es nicht ausdrücken; der Snapshot bleibt davon unberührt) und die Audit-Trigger.
--
-- Umfrage-Antworten sind im Audit ANONYM (Vorbild `feedback/_db/migrations/0004_ehrlich_gesagt.sql`):
-- fester Akteur `{"kind":"anonymous"}`, kein Objektbezug, keine Korrelation, und als Zeit nur der
-- Kalendertag der Antwort (`tag`, Suite-Zone) als Mitternacht UTC — nie die Uhrzeit einer Abgabe.
-- Umfragen selbst sind gewöhnlich auditiert: dort handelt die angemeldete Person.
CREATE TABLE `umfrage_antworten` (
	`id` text PRIMARY KEY NOT NULL,
	`umfrage_id` text NOT NULL,
	`antworten` text NOT NULL,
	`tag` text NOT NULL,
	FOREIGN KEY (`umfrage_id`) REFERENCES `umfragen`(`id`) ON UPDATE no action ON DELETE cascade
) WITHOUT ROWID;
--> statement-breakpoint
CREATE INDEX `umfrage_antworten_umfrage_idx` ON `umfrage_antworten` (`umfrage_id`);--> statement-breakpoint
CREATE TABLE `umfragen` (
	`id` text PRIMARY KEY NOT NULL,
	`besitzer_sub` text NOT NULL,
	`titel` text NOT NULL,
	`einleitung` text DEFAULT '' NOT NULL,
	`abschluss` text DEFAULT '' NOT NULL,
	`fragen` text NOT NULL,
	`geheimnis` text NOT NULL,
	`status` text NOT NULL,
	`frist` integer,
	`erstellt` integer NOT NULL,
	CONSTRAINT "umfragen_status" CHECK(status IN ('entwurf','offen','geschlossen'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `umfragen_geheimnis_idx` ON `umfragen` (`geheimnis`);--> statement-breakpoint
CREATE INDEX `umfragen_besitzer_idx` ON `umfragen` (`besitzer_sub`);--> statement-breakpoint
CREATE TRIGGER audit_umfragen_create AFTER INSERT ON "umfragen"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'abstimmen', 'create', 'umfragen', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_umfragen_update AFTER UPDATE ON "umfragen"
WHEN OLD."id" IS NOT NEW."id" OR OLD."besitzer_sub" IS NOT NEW."besitzer_sub" OR OLD."titel" IS NOT NEW."titel" OR OLD."einleitung" IS NOT NEW."einleitung" OR OLD."abschluss" IS NOT NEW."abschluss" OR OLD."fragen" IS NOT NEW."fragen" OR OLD."geheimnis" IS NOT NEW."geheimnis" OR OLD."status" IS NOT NEW."status" OR OLD."frist" IS NOT NEW."frist" OR OLD."erstellt" IS NOT NEW."erstellt"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'abstimmen', 'update', 'umfragen', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_umfragen_delete AFTER DELETE ON "umfragen"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'abstimmen', 'delete', 'umfragen', suite_audit_reference(OLD.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_umfrage_antworten_create AFTER INSERT ON "umfrage_antworten"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), CAST(strftime('%s', NEW."tag") AS INTEGER) * 1000, 'abstimmen', 'create', 'umfrage_antworten', NULL, '{"kind":"anonymous"}', 'success', 'database', NULL);
END;
--> statement-breakpoint
CREATE TRIGGER audit_umfrage_antworten_update AFTER UPDATE ON "umfrage_antworten"
WHEN OLD."id" IS NOT NEW."id" OR OLD."umfrage_id" IS NOT NEW."umfrage_id" OR OLD."antworten" IS NOT NEW."antworten" OR OLD."tag" IS NOT NEW."tag"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), CAST(strftime('%s', NEW."tag") AS INTEGER) * 1000, 'abstimmen', 'update', 'umfrage_antworten', NULL, '{"kind":"anonymous"}', 'success', 'database', NULL);
END;
--> statement-breakpoint
CREATE TRIGGER audit_umfrage_antworten_delete AFTER DELETE ON "umfrage_antworten"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), CAST(strftime('%s', OLD."tag") AS INTEGER) * 1000, 'abstimmen', 'delete', 'umfrage_antworten', NULL, '{"kind":"anonymous"}', 'success', 'database', NULL);
END;
