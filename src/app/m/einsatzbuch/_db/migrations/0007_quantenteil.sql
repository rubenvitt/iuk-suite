-- IDA-481: quantensicherer Teil des Suite-Schlüssels für den Umschlag v2 (hybrid P-256 +
-- ML-KEM-768). Öffentlicher ML-KEM-Schlüssel und der verschlüsselte Seed; beide NULL bei Paaren
-- von vor IDA-481, bis `pnpm einsatzbuch:schluessel quantensicher` sie ergänzt. Dass beide nur
-- gemeinsam gesetzt sind, sichert `paar.ts` (SQLite nimmt kein CHECK per ALTER TABLE).
ALTER TABLE `schluesselpaar` ADD `mlkem_oeffentlich` text;--> statement-breakpoint
ALTER TABLE `schluesselpaar` ADD `mlkem_verschluesselt` text;
--> statement-breakpoint
DROP TRIGGER audit_schluesselpaar_update;--> statement-breakpoint
CREATE TRIGGER audit_schluesselpaar_update AFTER UPDATE ON "schluesselpaar"
WHEN OLD."id" IS NOT NEW."id" OR OLD."rechner_id" IS NOT NEW."rechner_id" OR OLD."art" IS NOT NEW."art" OR OLD."schluessel_id" IS NOT NEW."schluessel_id" OR OLD."oeffentlich" IS NOT NEW."oeffentlich" OR OLD."privat_verschluesselt" IS NOT NEW."privat_verschluesselt" OR OLD."mlkem_oeffentlich" IS NOT NEW."mlkem_oeffentlich" OR OLD."mlkem_verschluesselt" IS NOT NEW."mlkem_verschluesselt" OR OLD."erzeugt_am" IS NOT NEW."erzeugt_am"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'einsatzbuch', 'update', 'schluesselpaar', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
