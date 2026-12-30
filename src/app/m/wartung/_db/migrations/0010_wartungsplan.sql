-- IDA-520: Ein Wartungsplan je Geräteart. Aus Prüfarten, die man selbst macht, plus Checkliste mit Zuordnung werden
-- Schritte mit eigenem Takt (`checkpunkt.monate`, `stunden`, `anlass`); im Katalog `pruefart` bleiben nur die
-- Prüfungen, die jemand anderes macht. Was erledigt war, steht danach je Schritt in `eintrag_schritt`, so behält jedes
-- Gerät seine Termine.
--
-- Die Audit-Trigger der betroffenen Tabellen fallen vorher und entstehen danach neu (mit den neuen Spalten), damit der
-- Umbau nicht als Änderungen im Protokoll steht.
DROP TRIGGER `audit_checkpunkt_create`;--> statement-breakpoint
DROP TRIGGER `audit_checkpunkt_update`;--> statement-breakpoint
DROP TRIGGER `audit_checkpunkt_delete`;--> statement-breakpoint
DROP TRIGGER `audit_art_pruefart_create`;--> statement-breakpoint
DROP TRIGGER `audit_art_pruefart_update`;--> statement-breakpoint
DROP TRIGGER `audit_art_pruefart_delete`;--> statement-breakpoint
DROP TRIGGER `audit_geraet_pruefart_create`;--> statement-breakpoint
DROP TRIGGER `audit_geraet_pruefart_update`;--> statement-breakpoint
DROP TRIGGER `audit_geraet_pruefart_delete`;--> statement-breakpoint
DROP TRIGGER `audit_pruefart_create`;--> statement-breakpoint
DROP TRIGGER `audit_pruefart_update`;--> statement-breakpoint
DROP TRIGGER `audit_pruefart_delete`;--> statement-breakpoint
DROP TRIGGER `audit_eintrag_create`;--> statement-breakpoint
DROP TRIGGER `audit_eintrag_update`;--> statement-breakpoint
DROP TRIGGER `audit_eintrag_delete`;--> statement-breakpoint
DROP TRIGGER `audit_geraet_create`;--> statement-breakpoint
DROP TRIGGER `audit_geraet_update`;--> statement-breakpoint
DROP TRIGGER `audit_geraet_delete`;--> statement-breakpoint
CREATE TABLE `eintrag_schritt` (
	`eintrag_id` text NOT NULL,
	`checkpunkt_id` text NOT NULL,
	PRIMARY KEY(`eintrag_id`, `checkpunkt_id`),
	FOREIGN KEY (`eintrag_id`) REFERENCES `eintrag`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`checkpunkt_id`) REFERENCES `checkpunkt`(`id`) ON UPDATE no action ON DELETE cascade
);--> statement-breakpoint
CREATE INDEX `eintrag_schritt_checkpunkt_idx` ON `eintrag_schritt` (`checkpunkt_id`);--> statement-breakpoint
CREATE TABLE `geraet_schritt` (
	`geraet_id` text NOT NULL,
	`checkpunkt_id` text NOT NULL,
	`an` integer NOT NULL,
	`monate` integer,
	`stunden` integer,
	`seit` text,
	PRIMARY KEY(`geraet_id`, `checkpunkt_id`),
	FOREIGN KEY (`geraet_id`) REFERENCES `geraet`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`checkpunkt_id`) REFERENCES `checkpunkt`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "geraet_schritt_monate" CHECK(monate IS NULL OR monate > 0),
	CONSTRAINT "geraet_schritt_stunden" CHECK(stunden IS NULL OR stunden > 0)
);--> statement-breakpoint
CREATE INDEX `geraet_schritt_checkpunkt_idx` ON `geraet_schritt` (`checkpunkt_id`);--> statement-breakpoint
ALTER TABLE `art_pruefart` ADD `monate` integer;--> statement-breakpoint
ALTER TABLE `art_pruefart` ADD `stunden` integer;--> statement-breakpoint
ALTER TABLE `checkpunkt` ADD `monate` integer;--> statement-breakpoint
ALTER TABLE `checkpunkt` ADD `stunden` integer;--> statement-breakpoint
ALTER TABLE `checkpunkt` ADD `anlass` text;--> statement-breakpoint
ALTER TABLE `checkpunkt` ADD `seit` text;--> statement-breakpoint
ALTER TABLE `checkpunkt` ADD `geraet_id` text REFERENCES geraet(id) ON DELETE cascade;--> statement-breakpoint
ALTER TABLE `checkpunkt` ADD `aktiv` integer DEFAULT true NOT NULL;--> statement-breakpoint
CREATE INDEX `checkpunkt_geraet_idx` ON `checkpunkt` (`geraet_id`);--> statement-breakpoint
ALTER TABLE `geraet` ADD `kurz` text;--> statement-breakpoint
ALTER TABLE `geraet` ADD `plan_seit` text;--> statement-breakpoint
CREATE UNIQUE INDEX `geraet_kurz_idx` ON `geraet` (`kurz`);--> statement-breakpoint
-- Was bisher galt: je Geräteart die Prüfungen, die man selbst macht, und je Gerät die zusätzlichen.
CREATE TABLE `__takt` AS
SELECT ap.art_id, NULL AS geraet_id, p.id AS pruefart_id, p.monate, p.stunden, p.anlass, p.position
FROM art_pruefart ap JOIN pruefart p ON p.id = ap.pruefart_id AND p.wer = 'intern'
UNION ALL
SELECT g.art_id, g.id, p.id,
  CASE WHEN gp.monate IS NULL AND gp.stunden IS NULL THEN p.monate ELSE gp.monate END,
  CASE WHEN gp.monate IS NULL AND gp.stunden IS NULL THEN p.stunden ELSE gp.stunden END,
  p.anlass, p.position
FROM geraet_pruefart gp JOIN geraet g ON g.id = gp.geraet_id JOIN pruefart p ON p.id = gp.pruefart_id AND p.wer = 'intern'
WHERE gp.an = 1 AND NOT EXISTS (SELECT 1 FROM art_pruefart ap WHERE ap.art_id = g.art_id AND ap.pruefart_id = p.id);--> statement-breakpoint
-- Je Punkt und Prüfung, zu der er gehörte (ohne Zuordnung: zu allen), ein Schritt; der erste behält die ID des Punkts.
CREATE TABLE `__schritt` AS
SELECT lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', abs(random() % 4) + 1, 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6))) AS neu_id, c.id AS punkt_id, t.art_id, t.geraet_id, t.pruefart_id, t.monate, t.stunden, t.anlass, NULL AS seit,
  c.text, c.hinweis, c.position,
  row_number() OVER (PARTITION BY c.id ORDER BY t.geraet_id IS NOT NULL, t.position, t.pruefart_id, t.geraet_id) AS nr
FROM checkpunkt c JOIN art a ON a.id = c.art_id AND a.kiste = 0 JOIN `__takt` t ON t.art_id = c.art_id
WHERE NOT EXISTS (SELECT 1 FROM checkpunkt_pruefart z WHERE z.checkpunkt_id = c.id)
   OR EXISTS (SELECT 1 FROM checkpunkt_pruefart z WHERE z.checkpunkt_id = c.id AND z.pruefart_id = t.pruefart_id);--> statement-breakpoint
-- Ein Punkt ohne geltende Prüfung war nie dran. Er bleibt im Plan, mit dem Takt seiner Prüfung oder jährlich, ab heute.
INSERT INTO `__schritt`
SELECT c.id, c.id, c.art_id, NULL, NULL, CASE WHEN p.id IS NULL THEN 12 ELSE p.monate END, p.stunden, p.anlass, date('now'), c.text, c.hinweis, c.position, 1
FROM checkpunkt c JOIN art a ON a.id = c.art_id AND a.kiste = 0
LEFT JOIN pruefart p ON p.id = (SELECT z.pruefart_id FROM checkpunkt_pruefart z JOIN pruefart q ON q.id = z.pruefart_id WHERE z.checkpunkt_id = c.id ORDER BY q.position, q.id LIMIT 1)
WHERE c.id NOT IN (SELECT punkt_id FROM `__schritt`);--> statement-breakpoint
-- Eine Materialkiste wird durchgezählt: je Prüfung ein Schritt.
INSERT INTO `__schritt`
SELECT lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', abs(random() % 4) + 1, 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6))), NULL, t.art_id, t.geraet_id, t.pruefart_id, t.monate, t.stunden, t.anlass, NULL, 'Durchzählen', '', t.position, 2
FROM `__takt` t JOIN art a ON a.id = t.art_id AND a.kiste = 1;--> statement-breakpoint
UPDATE `__schritt` SET neu_id = punkt_id WHERE nr = 1;--> statement-breakpoint
DELETE FROM checkpunkt WHERE art_id IN (SELECT id FROM art WHERE kiste = 1);--> statement-breakpoint
UPDATE checkpunkt SET monate = s.monate, stunden = s.stunden, anlass = s.anlass, seit = s.seit, geraet_id = s.geraet_id
FROM `__schritt` s WHERE s.neu_id = checkpunkt.id;--> statement-breakpoint
INSERT INTO checkpunkt (id, art_id, text, hinweis, position, monate, stunden, anlass, seit, geraet_id, aktiv)
SELECT neu_id, art_id, text, hinweis, position, monate, stunden, anlass, seit, geraet_id, 1 FROM `__schritt` WHERE nr > 1;--> statement-breakpoint
-- Abgewählt oder mit eigenem Intervall am Gerät.
INSERT INTO geraet_schritt (geraet_id, checkpunkt_id, an, monate, stunden)
SELECT g.id, s.neu_id, gp.an, CASE WHEN gp.an = 1 THEN gp.monate END, CASE WHEN gp.an = 1 THEN gp.stunden END
FROM geraet_pruefart gp JOIN geraet g ON g.id = gp.geraet_id
JOIN `__schritt` s ON s.art_id = g.art_id AND s.geraet_id IS NULL AND s.pruefart_id = gp.pruefart_id
WHERE gp.an = 0 OR gp.monate IS NOT NULL OR gp.stunden IS NOT NULL;--> statement-breakpoint
-- Der Verlauf: jede Erledigung einer solchen Prüfung hat ihre Schritte erledigt.
INSERT INTO eintrag_schritt (eintrag_id, checkpunkt_id)
SELECT e.id, s.neu_id FROM eintrag e JOIN geraet g ON g.id = e.geraet_id
JOIN `__schritt` s ON s.art_id = g.art_id AND s.pruefart_id = e.pruefart_id AND (s.geraet_id IS NULL OR s.geraet_id = g.id)
WHERE e.typ IN ('pruefung', 'erledigt');--> statement-breakpoint
DROP TABLE checkpunkt_pruefart;--> statement-breakpoint
DROP TABLE `__schritt`;--> statement-breakpoint
DROP TABLE `__takt`;--> statement-breakpoint
UPDATE eintrag SET pruefart_id = NULL WHERE pruefart_id IN (SELECT id FROM pruefart WHERE wer = 'intern');--> statement-breakpoint
DELETE FROM pruefart WHERE wer = 'intern';--> statement-breakpoint
-- Kurzadresse aus dem Namen: „AP 01“ wird „ap01“; ein zweites Gerät gleichen Namens bekommt „ap01-2“.
WITH RECURSIVE klein(id, rest, aus, aktiv, am) AS (
  SELECT id, lower(replace(replace(replace(replace(replace(replace(replace(name, 'ä', 'ae'), 'ö', 'oe'), 'ü', 'ue'), 'Ä', 'ae'), 'Ö', 'oe'), 'Ü', 'ue'), 'ß', 'ss')), '', aktiv, angelegt_am FROM geraet
  UNION ALL
  SELECT id, substr(rest, 2), aus || CASE WHEN substr(rest, 1, 1) GLOB '[a-z0-9]' THEN substr(rest, 1, 1) ELSE '' END, aktiv, am FROM klein WHERE rest <> ''
), fertig AS (
  SELECT id, substr(aus, 1, 24) AS k, row_number() OVER (PARTITION BY substr(aus, 1, 24) ORDER BY aktiv DESC, am, id) AS nr FROM klein WHERE rest = '' AND aus <> ''
)
UPDATE geraet SET kurz = (SELECT CASE
  WHEN nr > 1 THEN k || '-' || nr
  WHEN k IN ('g', 'm', 'api', 'login', 'geraete', 'plaene', 'arten', 'pruefarten', 'pruefungen', 'maengel', 'gruppen', 'etiketten') THEN k || '-1'
  ELSE k END FROM fertig WHERE fertig.id = geraet.id);--> statement-breakpoint
CREATE TRIGGER audit_checkpunkt_create AFTER INSERT ON "checkpunkt"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wartung', 'create', 'checkpunkt', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;--> statement-breakpoint
CREATE TRIGGER audit_checkpunkt_update AFTER UPDATE ON "checkpunkt"
WHEN OLD."id" IS NOT NEW."id" OR OLD."art_id" IS NOT NEW."art_id" OR OLD."text" IS NOT NEW."text" OR OLD."hinweis" IS NOT NEW."hinweis" OR OLD."position" IS NOT NEW."position" OR OLD."monate" IS NOT NEW."monate" OR OLD."stunden" IS NOT NEW."stunden" OR OLD."anlass" IS NOT NEW."anlass" OR OLD."seit" IS NOT NEW."seit" OR OLD."geraet_id" IS NOT NEW."geraet_id" OR OLD."aktiv" IS NOT NEW."aktiv"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wartung', 'update', 'checkpunkt', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;--> statement-breakpoint
CREATE TRIGGER audit_checkpunkt_delete AFTER DELETE ON "checkpunkt"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wartung', 'delete', 'checkpunkt', suite_audit_reference(OLD.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;--> statement-breakpoint
CREATE TRIGGER audit_art_pruefart_create AFTER INSERT ON "art_pruefart"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wartung', 'create', 'art_pruefart', suite_audit_reference(json_array(NEW.art_id,NEW.pruefart_id)), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;--> statement-breakpoint
CREATE TRIGGER audit_art_pruefart_update AFTER UPDATE ON "art_pruefart"
WHEN OLD."art_id" IS NOT NEW."art_id" OR OLD."pruefart_id" IS NOT NEW."pruefart_id" OR OLD."monate" IS NOT NEW."monate" OR OLD."stunden" IS NOT NEW."stunden"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wartung', 'update', 'art_pruefart', suite_audit_reference(json_array(NEW.art_id,NEW.pruefart_id)), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;--> statement-breakpoint
CREATE TRIGGER audit_art_pruefart_delete AFTER DELETE ON "art_pruefart"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wartung', 'delete', 'art_pruefart', suite_audit_reference(json_array(OLD.art_id,OLD.pruefart_id)), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;--> statement-breakpoint
CREATE TRIGGER audit_geraet_pruefart_create AFTER INSERT ON "geraet_pruefart"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wartung', 'create', 'geraet_pruefart', suite_audit_reference(json_array(NEW.geraet_id,NEW.pruefart_id)), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;--> statement-breakpoint
CREATE TRIGGER audit_geraet_pruefart_update AFTER UPDATE ON "geraet_pruefart"
WHEN OLD."geraet_id" IS NOT NEW."geraet_id" OR OLD."pruefart_id" IS NOT NEW."pruefart_id" OR OLD."an" IS NOT NEW."an" OR OLD."monate" IS NOT NEW."monate" OR OLD."stunden" IS NOT NEW."stunden"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wartung', 'update', 'geraet_pruefart', suite_audit_reference(json_array(NEW.geraet_id,NEW.pruefart_id)), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;--> statement-breakpoint
CREATE TRIGGER audit_geraet_pruefart_delete AFTER DELETE ON "geraet_pruefart"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wartung', 'delete', 'geraet_pruefart', suite_audit_reference(json_array(OLD.geraet_id,OLD.pruefart_id)), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;--> statement-breakpoint
CREATE TRIGGER audit_pruefart_create AFTER INSERT ON "pruefart"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wartung', 'create', 'pruefart', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;--> statement-breakpoint
CREATE TRIGGER audit_pruefart_update AFTER UPDATE ON "pruefart"
WHEN OLD."id" IS NOT NEW."id" OR OLD."name" IS NOT NEW."name" OR OLD."wer" IS NOT NEW."wer" OR OLD."monate" IS NOT NEW."monate" OR OLD."stunden" IS NOT NEW."stunden" OR OLD."position" IS NOT NEW."position" OR OLD."anlass" IS NOT NEW."anlass"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wartung', 'update', 'pruefart', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;--> statement-breakpoint
CREATE TRIGGER audit_pruefart_delete AFTER DELETE ON "pruefart"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wartung', 'delete', 'pruefart', suite_audit_reference(OLD.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;--> statement-breakpoint
CREATE TRIGGER audit_eintrag_create AFTER INSERT ON "eintrag"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wartung', 'create', 'eintrag', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;--> statement-breakpoint
CREATE TRIGGER audit_eintrag_update AFTER UPDATE ON "eintrag"
WHEN OLD."id" IS NOT NEW."id" OR OLD."geraet_id" IS NOT NEW."geraet_id" OR OLD."typ" IS NOT NEW."typ" OR OLD."pruefart_id" IS NOT NEW."pruefart_id" OR OLD."titel" IS NOT NEW."titel" OR OLD."am" IS NOT NEW."am" OR OLD."stunden" IS NOT NEW."stunden" OR OLD."wer" IS NOT NEW."wer" OR OLD."notiz" IS NOT NEW."notiz" OR OLD."ergebnis" IS NOT NEW."ergebnis" OR OLD."antworten" IS NOT NEW."antworten" OR OLD."maengel" IS NOT NEW."maengel" OR OLD."angelegt_am" IS NOT NEW."angelegt_am"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wartung', 'update', 'eintrag', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;--> statement-breakpoint
CREATE TRIGGER audit_eintrag_delete AFTER DELETE ON "eintrag"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wartung', 'delete', 'eintrag', suite_audit_reference(OLD.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;--> statement-breakpoint
CREATE TRIGGER audit_geraet_create AFTER INSERT ON "geraet"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wartung', 'create', 'geraet', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;--> statement-breakpoint
CREATE TRIGGER audit_geraet_update AFTER UPDATE ON "geraet"
WHEN OLD."id" IS NOT NEW."id" OR OLD."gruppe_id" IS NOT NEW."gruppe_id" OR OLD."art_id" IS NOT NEW."art_id" OR OLD."name" IS NOT NEW."name" OR OLD."hersteller" IS NOT NEW."hersteller" OR OLD."typ" IS NOT NEW."typ" OR OLD."seriennr" IS NOT NEW."seriennr" OR OLD."ort_art" IS NOT NEW."ort_art" OR OLD."ort" IS NOT NEW."ort" OR OLD."fahrzeug_id" IS NOT NEW."fahrzeug_id" OR OLD."stunden" IS NOT NEW."stunden" OR OLD."hinweise" IS NOT NEW."hinweise" OR OLD."aktiv" IS NOT NEW."aktiv" OR OLD."angelegt_am" IS NOT NEW."angelegt_am" OR OLD."aktualisiert_am" IS NOT NEW."aktualisiert_am" OR OLD."pruefanleitung" IS NOT NEW."pruefanleitung" OR OLD."fach" IS NOT NEW."fach" OR OLD."lagerbuch_id" IS NOT NEW."lagerbuch_id" OR OLD."kurz" IS NOT NEW."kurz" OR OLD."plan_seit" IS NOT NEW."plan_seit"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wartung', 'update', 'geraet', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;--> statement-breakpoint
CREATE TRIGGER audit_geraet_delete AFTER DELETE ON "geraet"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wartung', 'delete', 'geraet', suite_audit_reference(OLD.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;--> statement-breakpoint
CREATE TRIGGER audit_geraet_schritt_create AFTER INSERT ON "geraet_schritt"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wartung', 'create', 'geraet_schritt', suite_audit_reference(json_array(NEW.geraet_id,NEW.checkpunkt_id)), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;--> statement-breakpoint
CREATE TRIGGER audit_geraet_schritt_update AFTER UPDATE ON "geraet_schritt"
WHEN OLD."geraet_id" IS NOT NEW."geraet_id" OR OLD."checkpunkt_id" IS NOT NEW."checkpunkt_id" OR OLD."an" IS NOT NEW."an" OR OLD."monate" IS NOT NEW."monate" OR OLD."stunden" IS NOT NEW."stunden" OR OLD."seit" IS NOT NEW."seit"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wartung', 'update', 'geraet_schritt', suite_audit_reference(json_array(NEW.geraet_id,NEW.checkpunkt_id)), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;--> statement-breakpoint
CREATE TRIGGER audit_geraet_schritt_delete AFTER DELETE ON "geraet_schritt"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wartung', 'delete', 'geraet_schritt', suite_audit_reference(json_array(OLD.geraet_id,OLD.checkpunkt_id)), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;--> statement-breakpoint
CREATE TRIGGER audit_eintrag_schritt_create AFTER INSERT ON "eintrag_schritt"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wartung', 'create', 'eintrag_schritt', suite_audit_reference(json_array(NEW.eintrag_id,NEW.checkpunkt_id)), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;--> statement-breakpoint
CREATE TRIGGER audit_eintrag_schritt_update AFTER UPDATE ON "eintrag_schritt"
WHEN OLD."eintrag_id" IS NOT NEW."eintrag_id" OR OLD."checkpunkt_id" IS NOT NEW."checkpunkt_id"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wartung', 'update', 'eintrag_schritt', suite_audit_reference(json_array(NEW.eintrag_id,NEW.checkpunkt_id)), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;--> statement-breakpoint
CREATE TRIGGER audit_eintrag_schritt_delete AFTER DELETE ON "eintrag_schritt"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wartung', 'delete', 'eintrag_schritt', suite_audit_reference(json_array(OLD.eintrag_id,OLD.checkpunkt_id)), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
