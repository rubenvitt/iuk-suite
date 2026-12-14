-- IDA-477: Geräte aus dem Lagerbuch. `geraet.lagerbuch_id` verknüpft eine Akte mit ihrem Lagerbuch-Gerät,
-- `geraet.fach` ist das Fach auf dem Fahrzeug, `startfrist` die erste Frist ohne Erledigung (MTK aus dem Lagerbuch).
-- Dazu der Startbestand: Gruppe Sanität, Art Medizingerät mit MTK (und STK zum Zuschalten), Art
-- Trinkwasserschlauch mit Desinfektion. Feste Kennungen, `_lib/lagerbuch.ts` findet sie darüber.
-- Der UPDATE-Trigger von `geraet` zählt seine Spalten auf und kommt deshalb neu.
CREATE TABLE `startfrist` (
	`geraet_id` text NOT NULL,
	`pruefart_id` text NOT NULL,
	`faellig_am` text NOT NULL,
	PRIMARY KEY(`geraet_id`, `pruefart_id`),
	FOREIGN KEY (`geraet_id`) REFERENCES `geraet`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`pruefart_id`) REFERENCES `pruefart`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "startfrist_faellig_am" CHECK(faellig_am GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
);
--> statement-breakpoint
CREATE INDEX `startfrist_pruefart_idx` ON `startfrist` (`pruefart_id`);--> statement-breakpoint
ALTER TABLE `geraet` ADD `fach` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `geraet` ADD `lagerbuch_id` text;--> statement-breakpoint
CREATE UNIQUE INDEX `geraet_lagerbuch_idx` ON `geraet` (`lagerbuch_id`);
--> statement-breakpoint
DROP TRIGGER `audit_geraet_update`;
--> statement-breakpoint
CREATE TRIGGER audit_geraet_update AFTER UPDATE ON "geraet"
WHEN OLD."id" IS NOT NEW."id" OR OLD."gruppe_id" IS NOT NEW."gruppe_id" OR OLD."art_id" IS NOT NEW."art_id" OR OLD."name" IS NOT NEW."name" OR OLD."hersteller" IS NOT NEW."hersteller" OR OLD."typ" IS NOT NEW."typ" OR OLD."seriennr" IS NOT NEW."seriennr" OR OLD."ort_art" IS NOT NEW."ort_art" OR OLD."ort" IS NOT NEW."ort" OR OLD."fahrzeug_id" IS NOT NEW."fahrzeug_id" OR OLD."stunden" IS NOT NEW."stunden" OR OLD."hinweise" IS NOT NEW."hinweise" OR OLD."aktiv" IS NOT NEW."aktiv" OR OLD."angelegt_am" IS NOT NEW."angelegt_am" OR OLD."aktualisiert_am" IS NOT NEW."aktualisiert_am" OR OLD."pruefanleitung" IS NOT NEW."pruefanleitung" OR OLD."fach" IS NOT NEW."fach" OR OLD."lagerbuch_id" IS NOT NEW."lagerbuch_id"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wartung', 'update', 'geraet', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_startfrist_create AFTER INSERT ON "startfrist"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wartung', 'create', 'startfrist', suite_audit_reference(json_array(NEW.geraet_id,NEW.pruefart_id)), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_startfrist_update AFTER UPDATE ON "startfrist"
WHEN OLD."geraet_id" IS NOT NEW."geraet_id" OR OLD."pruefart_id" IS NOT NEW."pruefart_id" OR OLD."faellig_am" IS NOT NEW."faellig_am"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wartung', 'update', 'startfrist', suite_audit_reference(json_array(NEW.geraet_id,NEW.pruefart_id)), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_startfrist_delete AFTER DELETE ON "startfrist"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wartung', 'delete', 'startfrist', suite_audit_reference(json_array(OLD.geraet_id,OLD.pruefart_id)), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
INSERT INTO gruppe (id, name, position, angelegt_am, aktualisiert_am) VALUES ('5d1c0b7e-6f0a-4a43-9c1e-2b8f3a7d4e01', 'Sanität', (SELECT coalesce(max(position), -1) + 1 FROM gruppe), 1797292800000, 1797292800000);
--> statement-breakpoint
INSERT INTO pruefart (id, name, wer, monate, stunden, position, anlass) VALUES ('5d1c0b7e-6f0a-4a43-9c1e-2b8f3a7d4e03', 'Messtechnische Kontrolle (MTK)', 'fachfirma', 24, NULL, (SELECT coalesce(max(position), -1) + 1 FROM pruefart), NULL);
--> statement-breakpoint
INSERT INTO pruefart (id, name, wer, monate, stunden, position, anlass) VALUES ('5d1c0b7e-6f0a-4a43-9c1e-2b8f3a7d4e04', 'Sicherheitstechnische Kontrolle (STK)', 'fachfirma', 24, NULL, (SELECT coalesce(max(position), -1) + 1 FROM pruefart), NULL);
--> statement-breakpoint
INSERT INTO pruefart (id, name, wer, monate, stunden, position, anlass) VALUES ('5d1c0b7e-6f0a-4a43-9c1e-2b8f3a7d4e06', 'Desinfektion', 'intern', 6, NULL, (SELECT coalesce(max(position), -1) + 1 FROM pruefart), NULL);
--> statement-breakpoint
INSERT INTO art (id, name, einzahl, ikone, stunden_pflicht, position, angelegt_am, aktualisiert_am, kiste) VALUES ('5d1c0b7e-6f0a-4a43-9c1e-2b8f3a7d4e02', 'Medizingeräte', 'Medizingerät', 'heart-pulse', 0, (SELECT coalesce(max(position), -1) + 1 FROM art), 1797292800000, 1797292800000, 0);
--> statement-breakpoint
INSERT INTO art_pruefart (art_id, pruefart_id) VALUES ('5d1c0b7e-6f0a-4a43-9c1e-2b8f3a7d4e02', '5d1c0b7e-6f0a-4a43-9c1e-2b8f3a7d4e03');
--> statement-breakpoint
INSERT INTO art (id, name, einzahl, ikone, stunden_pflicht, position, angelegt_am, aktualisiert_am, kiste) VALUES ('5d1c0b7e-6f0a-4a43-9c1e-2b8f3a7d4e05', 'Trinkwasserschläuche', 'Trinkwasserschlauch', 'water', 0, (SELECT coalesce(max(position), -1) + 1 FROM art), 1797292800000, 1797292800000, 0);
--> statement-breakpoint
INSERT INTO art_pruefart (art_id, pruefart_id) VALUES ('5d1c0b7e-6f0a-4a43-9c1e-2b8f3a7d4e05', '5d1c0b7e-6f0a-4a43-9c1e-2b8f3a7d4e06');
--> statement-breakpoint
INSERT INTO checkpunkt (id, art_id, text, hinweis, position) VALUES ('5d1c0b7e-6f0a-4a43-9c1e-2b8f3a7d4e10', '5d1c0b7e-6f0a-4a43-9c1e-2b8f3a7d4e05', 'Sichtprüfung', 'Schlauch, Kupplungen und Dichtungen ohne Risse, Knicke oder Ablagerungen.', 0);
--> statement-breakpoint
INSERT INTO checkpunkt (id, art_id, text, hinweis, position) VALUES ('5d1c0b7e-6f0a-4a43-9c1e-2b8f3a7d4e11', '5d1c0b7e-6f0a-4a43-9c1e-2b8f3a7d4e05', 'Desinfiziert', 'Mit Desinfektionslösung füllen, Einwirkzeit laut Mittel einhalten.', 1);
--> statement-breakpoint
INSERT INTO checkpunkt (id, art_id, text, hinweis, position) VALUES ('5d1c0b7e-6f0a-4a43-9c1e-2b8f3a7d4e12', '5d1c0b7e-6f0a-4a43-9c1e-2b8f3a7d4e05', 'Gespült', 'Mit Trinkwasser klar spülen, bis kein Geruch mehr bleibt.', 2);
--> statement-breakpoint
INSERT INTO checkpunkt (id, art_id, text, hinweis, position) VALUES ('5d1c0b7e-6f0a-4a43-9c1e-2b8f3a7d4e13', '5d1c0b7e-6f0a-4a43-9c1e-2b8f3a7d4e05', 'Trocken und verschlossen', 'Entleeren, trocknen lassen, Enden mit Kappen verschließen.', 3);
