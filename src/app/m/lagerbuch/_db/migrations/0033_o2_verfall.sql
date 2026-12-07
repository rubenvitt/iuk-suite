-- IDA-448: das Verfallsdatum der Sauerstoffflasche, abgelesen vom Etikett.
--
-- Eine Zeile in `o2_flaschen` ist ein fester PLATZ am Fahrzeug („O2 links“), nicht eine bestimmte
-- Flasche. `verfall` gehört zu der Flasche, die gerade dort steht: der Check trägt es ein, solange
-- keins erfasst ist, und ersetzt es beim Tausch gegen eine volle Reserveflasche aus dem Handlager.
-- Form „YYYY-MM“ wie jeder Verfall im Modul (`MONAT_REGEX`); abgelaufen heißt: das Monatsende liegt
-- in der Vergangenheit. Kein Backfill: das Datum steht nur auf dem Etikett.
--
-- HANDGESCHRIEBEN, NICHT GENERIERT (vgl. Kopf von 0005).
ALTER TABLE `o2_flaschen` ADD `verfall` text;
--> statement-breakpoint
-- DER UPDATE-TRIGGER WIRD NEU GESETZT: sein WHEN zählt jede Spalte einzeln auf (vgl. 0031).
DROP TRIGGER audit_o2_flaschen_update;
--> statement-breakpoint
CREATE TRIGGER audit_o2_flaschen_update AFTER UPDATE ON "o2_flaschen"
WHEN OLD."id" IS NOT NEW."id" OR OLD."name" IS NOT NEW."name" OR OLD."lagerort_id" IS NOT NEW."lagerort_id" OR OLD."groesse_liter" IS NOT NEW."groesse_liter" OR OLD."nennfuelldruck_bar" IS NOT NEW."nennfuelldruck_bar" OR OLD."wechsel_ab_prozent" IS NOT NEW."wechsel_ab_prozent" OR OLD."aktiv" IS NOT NEW."aktiv" OR OLD."created_at" IS NOT NEW."created_at" OR OLD."fach_label" IS NOT NEW."fach_label" OR OLD."verfall" IS NOT NEW."verfall"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'lagerbuch', 'update', 'o2_flaschen', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
