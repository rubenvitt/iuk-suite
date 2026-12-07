-- IDA-447: ein Gerät kann im Kurzcheck „jedes Mal geprüft“ werden (Pflichtgerät, z. B. AED und C3).
--
-- Der Kurzcheck prüft Geräte ab jetzt mit eigener Stichprobe: die Pflichtgeräte jedes Mal, dazu
-- vier weitere im Wechsel (`_lib/domain/stichprobe.ts`, `waehleGeraete`). Der Schalter steht am
-- GERÄT, wie `selbsttest` (0027) — welches Gerät jedes Mal dran ist, weiß die Verwaltung.
--
-- ⚠️ BACKFILL AUF JEDES BESTEHENDE GERÄT (Entscheidung 07.12.2026): bis hier prüfte der Kurzcheck
-- jedes Gerät. Damit sich das mit dem Update nicht still ändert, wird jedes heute angelegte Gerät
-- Pflichtgerät; die Verwaltung nimmt die Markierung dann Gerät für Gerät weg. Ein NEUES Gerät ist es
-- nicht (`DEFAULT false`), solange die Verwaltung den Schalter nicht setzt.
--
-- Das UPDATE steht VOR dem neuen Trigger: der alte zählt `immer_pruefen` in seinem WHEN nicht auf,
-- der Backfill schreibt also kein Protokoll je Gerät — er ist eine Migration, keine Änderung eines
-- Menschen.
--
-- HANDGESCHRIEBEN, NICHT GENERIERT (vgl. Kopf von 0005).
ALTER TABLE `geraete` ADD `immer_pruefen` integer DEFAULT false NOT NULL;
--> statement-breakpoint
UPDATE `geraete` SET `immer_pruefen` = 1;
--> statement-breakpoint
-- DER UPDATE-TRIGGER WIRD NEU GESETZT: sein WHEN zählt jede Spalte einzeln auf (vgl. 0027, 0031).
DROP TRIGGER audit_geraete_update;
--> statement-breakpoint
CREATE TRIGGER audit_geraete_update AFTER UPDATE ON "geraete"
WHEN OLD."id" IS NOT NEW."id" OR OLD."typ" IS NOT NEW."typ" OR OLD."barcode" IS NOT NEW."barcode" OR OLD."name" IS NOT NEW."name" OR OLD."lagerort_id" IS NOT NEW."lagerort_id" OR OLD."anmerkung" IS NOT NEW."anmerkung" OR OLD."mtk_faellig" IS NOT NEW."mtk_faellig" OR OLD."beschreibung" IS NOT NEW."beschreibung" OR OLD."ablaufdatum" IS NOT NEW."ablaufdatum" OR OLD."aktiv" IS NOT NEW."aktiv" OR OLD."created_at" IS NOT NEW."created_at" OR OLD."selbsttest" IS NOT NEW."selbsttest" OR OLD."fach_label" IS NOT NEW."fach_label" OR OLD."immer_pruefen" IS NOT NEW."immer_pruefen"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'lagerbuch', 'update', 'geraete', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
