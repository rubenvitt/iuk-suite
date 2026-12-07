-- IDA-450: Bund-KTWs mit eigenem Bund-Lager.
--
-- DAS BUND-LAGER IST EIN ZWEITES LAGER NEBEN DEM HANDLAGER, nicht darunter (`parent_id IS NULL`),
-- aus demselben Grund wie die Entnahmebox (0012): alles unter `handlager` zählt sofort als
-- Handlagerbestand. Schränke darf es haben wie der Handlager; seine Zeile steht fest, damit kein
-- Schreibpfad nach ihr suchen muss (`BUNDLAGER_ID`, `_lib/konstanten.ts`).
--
-- `versorgungslager_id` sagt je Einheit, aus welchem Lager sie nachgefüllt wird. `NULL` heißt
-- Handlager — das Verhalten vor dieser Migration, deshalb kein Backfill.
--
-- `lager_artikel` trägt Lagerfach, Mindestmenge und „bestellt“ eines Artikels in einem Lager, das
-- nicht der Handlager ist. Für den Handlager bleiben sie an `artikel` (Entscheidung 05.12.2026:
-- dieselbe Artikelliste, Fach und Mindestmenge je Lager). Fehlt eine Zeile, heißt das „kein Fach,
-- Mindestmenge 0“.
--
-- HANDGESCHRIEBEN, NICHT GENERIERT (vgl. Kopf von 0005).
INSERT OR IGNORE INTO lagerorte
  (id, name, typ, kennung, aktiv, template_id, parent_id, zugangshinweis, sortierung, einheitenart)
VALUES
  ('bundlager', 'Bund-Lager', 'lager', NULL, 1, NULL, NULL, NULL, 0, NULL);
--> statement-breakpoint
ALTER TABLE `lagerorte` ADD `versorgungslager_id` text REFERENCES lagerorte(id);
--> statement-breakpoint
CREATE TABLE `lager_artikel` (
	`id` text PRIMARY KEY NOT NULL,
	`lager_id` text NOT NULL,
	`artikel_id` text NOT NULL,
	`fach` text DEFAULT '' NOT NULL,
	`mindestbestand` integer DEFAULT 0 NOT NULL,
	`bestellt_at` integer,
	FOREIGN KEY (`lager_id`) REFERENCES `lagerorte`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`artikel_id`) REFERENCES `artikel`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_lager_artikel_lager_artikel` ON `lager_artikel` (`lager_id`, `artikel_id`);
--> statement-breakpoint
CREATE TRIGGER audit_lager_artikel_create AFTER INSERT ON "lager_artikel"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'lagerbuch', 'create', 'lager_artikel', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_lager_artikel_update AFTER UPDATE ON "lager_artikel"
WHEN OLD."id" IS NOT NEW."id" OR OLD."lager_id" IS NOT NEW."lager_id" OR OLD."artikel_id" IS NOT NEW."artikel_id" OR OLD."fach" IS NOT NEW."fach" OR OLD."mindestbestand" IS NOT NEW."mindestbestand" OR OLD."bestellt_at" IS NOT NEW."bestellt_at"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'lagerbuch', 'update', 'lager_artikel', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_lager_artikel_delete AFTER DELETE ON "lager_artikel"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'lagerbuch', 'delete', 'lager_artikel', suite_audit_reference(OLD.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
-- DER UPDATE-TRIGGER VON `lagerorte` WIRD NEU GESETZT: sein WHEN zählt jede Spalte einzeln auf.
DROP TRIGGER audit_lagerorte_update;
--> statement-breakpoint
CREATE TRIGGER audit_lagerorte_update AFTER UPDATE ON "lagerorte"
WHEN OLD."id" IS NOT NEW."id" OR OLD."name" IS NOT NEW."name" OR OLD."typ" IS NOT NEW."typ" OR OLD."kennung" IS NOT NEW."kennung" OR OLD."aktiv" IS NOT NEW."aktiv" OR OLD."template_id" IS NOT NEW."template_id" OR OLD."parent_id" IS NOT NEW."parent_id" OR OLD."zugangshinweis" IS NOT NEW."zugangshinweis" OR OLD."sortierung" IS NOT NEW."sortierung" OR OLD."einheitenart" IS NOT NEW."einheitenart" OR OLD."stamm_id" IS NOT NEW."stamm_id" OR OLD."fachplan_id" IS NOT NEW."fachplan_id" OR OLD."versorgungslager_id" IS NOT NEW."versorgungslager_id"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'lagerbuch', 'update', 'lagerorte', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
