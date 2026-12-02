-- IDA-433: ein BZ-Gerät hat auf seiner Einheit ein Fach, wie die Soll-Positionen.
--
-- `fach_label` ist TEXT, kein Fremdschlüssel — dieselbe Lesart wie `plomben.fach_label`: das Fach ist
-- das Label der Soll-Bestückung derselben Einheit. `null` heißt „kein Fach angegeben"; der Check führt
-- das Gerät dann unter einem eigenen Abschnitt. Kein Backfill: niemand außer der Verwaltung weiß, in
-- welchem Fach ein Gerät liegt.
--
-- HANDGESCHRIEBEN, NICHT GENERIERT (vgl. Kopf von 0005).
ALTER TABLE `bz_geraete` ADD `fach_label` text;
--> statement-breakpoint
-- DER UPDATE-TRIGGER WIRD NEU GESETZT: sein WHEN zählt jede Spalte einzeln auf (vgl. 0011, 0027).
DROP TRIGGER audit_bz_geraete_update;
--> statement-breakpoint
CREATE TRIGGER audit_bz_geraete_update AFTER UPDATE ON "bz_geraete"
WHEN OLD."id" IS NOT NEW."id" OR OLD."barcode" IS NOT NEW."barcode" OR OLD."name" IS NOT NEW."name" OR OLD."lagerort_id" IS NOT NEW."lagerort_id" OR OLD."streifen_lot" IS NOT NEW."streifen_lot" OR OLD."level1_label" IS NOT NEW."level1_label" OR OLD."level1_min" IS NOT NEW."level1_min" OR OLD."level1_max" IS NOT NEW."level1_max" OR OLD."level2_label" IS NOT NEW."level2_label" OR OLD."level2_min" IS NOT NEW."level2_min" OR OLD."level2_max" IS NOT NEW."level2_max" OR OLD."aktiv" IS NOT NEW."aktiv" OR OLD."created_at" IS NOT NEW."created_at" OR OLD."beachtung_hinweis" IS NOT NEW."beachtung_hinweis" OR OLD."beachtung_seit" IS NOT NEW."beachtung_seit" OR OLD."fach_label" IS NOT NEW."fach_label"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'lagerbuch', 'update', 'bz_geraete', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
