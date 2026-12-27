-- IDA-484 (Ruben 27.12.2026, Entwurf A): die Lagekarte als frei gestalteter Grundriss.
--
-- `fachplaene.umriss` ist die Zeichnung, auf der die Fächer liegen (langes Fahrzeug, kurzes,
-- Anhänger oder keine). `faecher.x/y/breite/hoehe` ist der Kasten eines Fachs auf dem Raster der
-- Lagekarte (`_lib/domain/grundriss.ts`, `GRUNDRISS`). `NULL` heißt: noch nicht gezogen — dann gilt
-- die Vorgabe aus Seite und Reihenfolge, die genau die bisherige Karte nachstellt. Kein Backfill.
--
-- HANDGESCHRIEBEN, NICHT GENERIERT (vgl. Kopf von 0005).
ALTER TABLE `fachplaene` ADD `umriss` text DEFAULT 'lang' NOT NULL;
--> statement-breakpoint
ALTER TABLE `faecher` ADD `x` integer;
--> statement-breakpoint
ALTER TABLE `faecher` ADD `y` integer;
--> statement-breakpoint
ALTER TABLE `faecher` ADD `breite` integer;
--> statement-breakpoint
ALTER TABLE `faecher` ADD `hoehe` integer;
--> statement-breakpoint
-- Die UPDATE-Trigger zählen jede Spalte einzeln auf (vgl. 0034), also neu setzen.
DROP TRIGGER audit_fachplaene_update;
--> statement-breakpoint
CREATE TRIGGER audit_fachplaene_update AFTER UPDATE ON "fachplaene"
WHEN OLD."id" IS NOT NEW."id" OR OLD."name" IS NOT NEW."name" OR OLD."created_at" IS NOT NEW."created_at" OR OLD."einheit_id" IS NOT NEW."einheit_id" OR OLD."umriss" IS NOT NEW."umriss"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'lagerbuch', 'update', 'fachplaene', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
DROP TRIGGER audit_faecher_update;
--> statement-breakpoint
CREATE TRIGGER audit_faecher_update AFTER UPDATE ON "faecher"
WHEN OLD."id" IS NOT NEW."id" OR OLD."fachplan_id" IS NOT NEW."fachplan_id" OR OLD."name" IS NOT NEW."name" OR OLD."seite" IS NOT NEW."seite" OR OLD."reihenfolge" IS NOT NEW."reihenfolge" OR OLD."schritt" IS NOT NEW."schritt" OR OLD."x" IS NOT NEW."x" OR OLD."y" IS NOT NEW."y" OR OLD."breite" IS NOT NEW."breite" OR OLD."hoehe" IS NOT NEW."hoehe"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'lagerbuch', 'update', 'faecher', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
