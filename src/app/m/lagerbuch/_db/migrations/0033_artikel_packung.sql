-- IDA-445: Packung und Stück beim Zählen.
--
-- Ein Artikel kann eine PACKUNG tragen: „Dose" zu 50 Stk. Gezählt, gebucht und als Soll geführt wird
-- weiter in `einheit` (seit 02.12.2026 heißt das für angebrochene Artikel: Stück). Die Packung ist nur
-- die Rechenhilfe beim Zählen („+1 Dose" legt 50 auf den Zähler).
--
-- Beide Spalten sind `null` oder beide gesetzt, und `packung_menge` ist mindestens 2 — das prüft die
-- Anwendung (`_lib/packung.ts`), nicht ein CHECK: dieselbe Lesart wie bei `soll_max`.
--
-- Kein Backfill. Welche Artikel im Fahrzeug angebrochen werden, weiß nur die Verwaltung; die
-- Umstellung eines Artikels von Packung auf Stück rechnet Bestand und Soll um und ist ein eigener
-- Vorgang (`_actions/packung.ts`).
--
-- HANDGESCHRIEBEN, NICHT GENERIERT (vgl. Kopf von 0005).
ALTER TABLE `artikel` ADD `packung_einheit` text;
--> statement-breakpoint
ALTER TABLE `artikel` ADD `packung_menge` integer;
--> statement-breakpoint
-- DER UPDATE-TRIGGER WIRD NEU GESETZT: sein WHEN zählt jede Spalte einzeln auf (vgl. 0005, 0030).
DROP TRIGGER audit_artikel_update;
--> statement-breakpoint
CREATE TRIGGER audit_artikel_update AFTER UPDATE ON "artikel"
WHEN OLD."id" IS NOT NEW."id" OR OLD."name" IS NOT NEW."name" OR OLD."einheit" IS NOT NEW."einheit" OR OLD."fach" IS NOT NEW."fach" OR OLD."mindestbestand" IS NOT NEW."mindestbestand" OR OLD."aktiv" IS NOT NEW."aktiv" OR OLD."bestellt_at" IS NOT NEW."bestellt_at" OR OLD."created_at" IS NOT NEW."created_at" OR OLD."kategorie" IS NOT NEW."kategorie" OR OLD."packung_einheit" IS NOT NEW."packung_einheit" OR OLD."packung_menge" IS NOT NEW."packung_menge"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'lagerbuch', 'update', 'artikel', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
