-- IDA-541: die HiOrg-ID eines Geräts, damit sich der Bestand mit HiOrg abgleichen lässt. Freiwilliger Freitext,
-- `NULL` heißt „keine eingetragen“; kein UNIQUE und kein CHECK, „123K12345“ ist nur der übliche Aufbau.
--
-- Die UPDATE-Trigger kommen neu: ihr WHEN zählt jede Spalte einzeln auf (vgl. 0030, 0032).
--
-- HANDGESCHRIEBEN, NICHT GENERIERT (vgl. Kopf von 0005).
ALTER TABLE `geraete` ADD `hiorg_id` text;
--> statement-breakpoint
ALTER TABLE `bz_geraete` ADD `hiorg_id` text;
--> statement-breakpoint
DROP TRIGGER audit_geraete_update;
--> statement-breakpoint
CREATE TRIGGER audit_geraete_update AFTER UPDATE ON "geraete"
WHEN OLD."id" IS NOT NEW."id" OR OLD."typ" IS NOT NEW."typ" OR OLD."barcode" IS NOT NEW."barcode" OR OLD."name" IS NOT NEW."name" OR OLD."lagerort_id" IS NOT NEW."lagerort_id" OR OLD."anmerkung" IS NOT NEW."anmerkung" OR OLD."mtk_faellig" IS NOT NEW."mtk_faellig" OR OLD."beschreibung" IS NOT NEW."beschreibung" OR OLD."ablaufdatum" IS NOT NEW."ablaufdatum" OR OLD."aktiv" IS NOT NEW."aktiv" OR OLD."created_at" IS NOT NEW."created_at" OR OLD."selbsttest" IS NOT NEW."selbsttest" OR OLD."fach_label" IS NOT NEW."fach_label" OR OLD."immer_pruefen" IS NOT NEW."immer_pruefen" OR OLD."hiorg_id" IS NOT NEW."hiorg_id"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'lagerbuch', 'update', 'geraete', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
DROP TRIGGER audit_bz_geraete_update;
--> statement-breakpoint
CREATE TRIGGER audit_bz_geraete_update AFTER UPDATE ON "bz_geraete"
WHEN OLD."id" IS NOT NEW."id" OR OLD."barcode" IS NOT NEW."barcode" OR OLD."name" IS NOT NEW."name" OR OLD."lagerort_id" IS NOT NEW."lagerort_id" OR OLD."streifen_lot" IS NOT NEW."streifen_lot" OR OLD."level1_label" IS NOT NEW."level1_label" OR OLD."level1_min" IS NOT NEW."level1_min" OR OLD."level1_max" IS NOT NEW."level1_max" OR OLD."level2_label" IS NOT NEW."level2_label" OR OLD."level2_min" IS NOT NEW."level2_min" OR OLD."level2_max" IS NOT NEW."level2_max" OR OLD."aktiv" IS NOT NEW."aktiv" OR OLD."created_at" IS NOT NEW."created_at" OR OLD."beachtung_hinweis" IS NOT NEW."beachtung_hinweis" OR OLD."beachtung_seit" IS NOT NEW."beachtung_seit" OR OLD."fach_label" IS NOT NEW."fach_label" OR OLD."hiorg_id" IS NOT NEW."hiorg_id"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'lagerbuch', 'update', 'bz_geraete', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
