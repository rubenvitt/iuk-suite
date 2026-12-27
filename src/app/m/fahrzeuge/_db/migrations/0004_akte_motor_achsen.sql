-- Akte: Motor, Türen, Leistung, Reifen je Achse. Stammfahrzeug: `geloescht_am` (gelöscht bleibt die Zeile für die
-- anderen Apps), die eindeutigen Indizes gelten nur noch für nicht gelöschte. Trigger von Hand nachgezogen.
DROP INDEX `stammfahrzeug_funkkenner_idx`;--> statement-breakpoint
DROP INDEX `stammfahrzeug_kennzeichen_idx`;--> statement-breakpoint
ALTER TABLE `stammfahrzeug` ADD `geloescht_am` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `stammfahrzeug_funkkenner_idx` ON `stammfahrzeug` (`funkkenner`) WHERE geloescht_am IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `stammfahrzeug_kennzeichen_idx` ON `stammfahrzeug` (`kennzeichen`) WHERE geloescht_am IS NULL;--> statement-breakpoint
ALTER TABLE `fahrzeugakte` ADD `motor_art` text;--> statement-breakpoint
ALTER TABLE `fahrzeugakte` ADD `tueren` integer;--> statement-breakpoint
ALTER TABLE `fahrzeugakte` ADD `leistung_kw` integer;--> statement-breakpoint
ALTER TABLE `fahrzeugakte` ADD `reifen_je_achse` text;
--> statement-breakpoint
DROP TRIGGER audit_fahrzeugakte_update;
--> statement-breakpoint
CREATE TRIGGER audit_fahrzeugakte_update AFTER UPDATE ON "fahrzeugakte"
WHEN OLD."stamm_id" IS NOT NEW."stamm_id" OR OLD."modell" IS NOT NEW."modell" OR OLD."baujahr" IS NOT NEW."baujahr" OR OLD."laenge_cm" IS NOT NEW."laenge_cm" OR OLD."breite_cm" IS NOT NEW."breite_cm" OR OLD."hoehe_cm" IS NOT NEW."hoehe_cm" OR OLD."zgg_kg" IS NOT NEW."zgg_kg" OR OLD."leer_kg" IS NOT NEW."leer_kg" OR OLD."staerke_f" IS NOT NEW."staerke_f" OR OLD."staerke_u" IS NOT NEW."staerke_u" OR OLD."staerke_m" IS NOT NEW."staerke_m" OR OLD."sitze" IS NOT NEW."sitze" OR OLD."tragen" IS NOT NEW."tragen" OR OLD."motor_art" IS NOT NEW."motor_art" OR OLD."tueren" IS NOT NEW."tueren" OR OLD."leistung_kw" IS NOT NEW."leistung_kw" OR OLD."reifen_je_achse" IS NOT NEW."reifen_je_achse" OR OLD."fuehrerschein" IS NOT NEW."fuehrerschein" OR OLD."besonderheiten" IS NOT NEW."besonderheiten" OR OLD."km" IS NOT NEW."km" OR OLD."km_am" IS NOT NEW."km_am" OR OLD."reifen_aufgezogen" IS NOT NEW."reifen_aufgezogen"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'fahrzeuge', 'update', 'fahrzeugakte', suite_audit_reference(NEW.stamm_id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
DROP TRIGGER audit_stammfahrzeug_update;
--> statement-breakpoint
CREATE TRIGGER audit_stammfahrzeug_update AFTER UPDATE ON "stammfahrzeug"
WHEN OLD."id" IS NOT NEW."id" OR OLD."art" IS NOT NEW."art" OR OLD."typ" IS NOT NEW."typ" OR OLD."funkrufname" IS NOT NEW."funkrufname" OR OLD."funkkenner" IS NOT NEW."funkkenner" OR OLD."kennzeichen" IS NOT NEW."kennzeichen" OR OLD."standort" IS NOT NEW."standort" OR OLD."bemerkung" IS NOT NEW."bemerkung" OR OLD."aktiv" IS NOT NEW."aktiv" OR OLD."angelegt_am" IS NOT NEW."angelegt_am" OR OLD."aktualisiert_am" IS NOT NEW."aktualisiert_am" OR OLD."geloescht_am" IS NOT NEW."geloescht_am"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'fahrzeuge', 'update', 'stammfahrzeug', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
