-- IDA-441: Fächer mit Lage und Laufweg am Fahrzeug.
--
-- Ein FACHPLAN gilt für einen Fahrzeugtyp („RTW“) und trägt die Fächer mit ihrer Lage: Seite
-- (links, heck, rechts, innen, tragbar) und Reihenfolge auf dieser Seite. Jede Einheit bekommt ihren
-- Plan zugewiesen (`lagerorte.fachplan_id`); der Check läuft dann in dieser Folge um das Fahrzeug.
--
-- ⚠️ DER VERWEIS GEHT ÜBER DEN NAMEN DES FACHS, NICHT ÜBER EINE ID. Soll-Positionen, Vorlagen-
-- Positionen, Plomben und BZ-Geräte tragen das Fach seit jeher als `fach_label`, und so stehen
-- sie auch in jedem gespeicherten Check-Ergebnis. Ein Fach im Plan IST dieses Label mit einer
-- Lage; wer es im Plan umbenennt, zieht die Labels der Einheiten auf diesem Plan in derselben
-- Transaktion nach (`_actions/fachplaene.ts`). Ein Label ohne Fach im Plan bleibt erlaubt und wird
-- als „ohne Lage“ gewarnt.
--
-- Geräte und Sauerstoffflaschen bekommen ihr Fach hier zum ersten Mal. Kein Backfill: niemand
-- außer der Verwaltung weiß, wo ein Gerät liegt. Neue und bearbeitete verlangen eins.
--
-- HANDGESCHRIEBEN, NICHT GENERIERT (vgl. Kopf von 0005).
CREATE TABLE `fachplaene` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_fachplaene_name` ON `fachplaene` (lower(trim(`name`)));
--> statement-breakpoint
CREATE TABLE `faecher` (
	`id` text PRIMARY KEY NOT NULL,
	`fachplan_id` text NOT NULL,
	`name` text NOT NULL,
	`seite` text NOT NULL,
	`reihenfolge` integer NOT NULL,
	FOREIGN KEY (`fachplan_id`) REFERENCES `fachplaene`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_faecher_name_je_plan` ON `faecher` (`fachplan_id`, lower(trim(`name`)));
--> statement-breakpoint
ALTER TABLE `lagerorte` ADD `fachplan_id` text REFERENCES fachplaene(id);
--> statement-breakpoint
ALTER TABLE `geraete` ADD `fach_label` text;
--> statement-breakpoint
ALTER TABLE `o2_flaschen` ADD `fach_label` text;
--> statement-breakpoint
CREATE TRIGGER audit_fachplaene_create AFTER INSERT ON "fachplaene"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'lagerbuch', 'create', 'fachplaene', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_fachplaene_update AFTER UPDATE ON "fachplaene"
WHEN OLD."id" IS NOT NEW."id" OR OLD."name" IS NOT NEW."name" OR OLD."created_at" IS NOT NEW."created_at"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'lagerbuch', 'update', 'fachplaene', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_fachplaene_delete AFTER DELETE ON "fachplaene"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'lagerbuch', 'delete', 'fachplaene', suite_audit_reference(OLD.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_faecher_create AFTER INSERT ON "faecher"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'lagerbuch', 'create', 'faecher', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_faecher_update AFTER UPDATE ON "faecher"
WHEN OLD."id" IS NOT NEW."id" OR OLD."fachplan_id" IS NOT NEW."fachplan_id" OR OLD."name" IS NOT NEW."name" OR OLD."seite" IS NOT NEW."seite" OR OLD."reihenfolge" IS NOT NEW."reihenfolge"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'lagerbuch', 'update', 'faecher', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_faecher_delete AFTER DELETE ON "faecher"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'lagerbuch', 'delete', 'faecher', suite_audit_reference(OLD.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
-- DIE UPDATE-TRIGGER DER DREI ERWEITERTEN TABELLEN WERDEN NEU GESETZT: ihr WHEN zählt jede Spalte
-- einzeln auf (vgl. 0022, 0027, 0007).
DROP TRIGGER audit_lagerorte_update;
--> statement-breakpoint
CREATE TRIGGER audit_lagerorte_update AFTER UPDATE ON "lagerorte"
WHEN OLD."id" IS NOT NEW."id" OR OLD."name" IS NOT NEW."name" OR OLD."typ" IS NOT NEW."typ" OR OLD."kennung" IS NOT NEW."kennung" OR OLD."aktiv" IS NOT NEW."aktiv" OR OLD."template_id" IS NOT NEW."template_id" OR OLD."parent_id" IS NOT NEW."parent_id" OR OLD."zugangshinweis" IS NOT NEW."zugangshinweis" OR OLD."sortierung" IS NOT NEW."sortierung" OR OLD."einheitenart" IS NOT NEW."einheitenart" OR OLD."stamm_id" IS NOT NEW."stamm_id" OR OLD."fachplan_id" IS NOT NEW."fachplan_id"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'lagerbuch', 'update', 'lagerorte', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
DROP TRIGGER audit_geraete_update;
--> statement-breakpoint
CREATE TRIGGER audit_geraete_update AFTER UPDATE ON "geraete"
WHEN OLD."id" IS NOT NEW."id" OR OLD."typ" IS NOT NEW."typ" OR OLD."barcode" IS NOT NEW."barcode" OR OLD."name" IS NOT NEW."name" OR OLD."lagerort_id" IS NOT NEW."lagerort_id" OR OLD."anmerkung" IS NOT NEW."anmerkung" OR OLD."mtk_faellig" IS NOT NEW."mtk_faellig" OR OLD."beschreibung" IS NOT NEW."beschreibung" OR OLD."ablaufdatum" IS NOT NEW."ablaufdatum" OR OLD."aktiv" IS NOT NEW."aktiv" OR OLD."created_at" IS NOT NEW."created_at" OR OLD."selbsttest" IS NOT NEW."selbsttest" OR OLD."fach_label" IS NOT NEW."fach_label"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'lagerbuch', 'update', 'geraete', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
DROP TRIGGER audit_o2_flaschen_update;
--> statement-breakpoint
CREATE TRIGGER audit_o2_flaschen_update AFTER UPDATE ON "o2_flaschen"
WHEN OLD."id" IS NOT NEW."id" OR OLD."name" IS NOT NEW."name" OR OLD."lagerort_id" IS NOT NEW."lagerort_id" OR OLD."groesse_liter" IS NOT NEW."groesse_liter" OR OLD."nennfuelldruck_bar" IS NOT NEW."nennfuelldruck_bar" OR OLD."wechsel_ab_prozent" IS NOT NEW."wechsel_ab_prozent" OR OLD."aktiv" IS NOT NEW."aktiv" OR OLD."created_at" IS NOT NEW."created_at" OR OLD."fach_label" IS NOT NEW."fach_label"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'lagerbuch', 'update', 'o2_flaschen', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
