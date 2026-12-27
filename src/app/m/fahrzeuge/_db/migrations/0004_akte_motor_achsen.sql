ALTER TABLE `fahrzeugakte` ADD `motor_art` text;--> statement-breakpoint
ALTER TABLE `fahrzeugakte` ADD `tueren` integer;--> statement-breakpoint
ALTER TABLE `fahrzeugakte` ADD `leistung_kw` integer;--> statement-breakpoint
ALTER TABLE `fahrzeugakte` ADD `achsen` integer;--> statement-breakpoint
ALTER TABLE `fahrzeugakte` ADD `reifen_pro_achse` integer;
--> statement-breakpoint
DROP TRIGGER audit_fahrzeugakte_update;
--> statement-breakpoint
CREATE TRIGGER audit_fahrzeugakte_update AFTER UPDATE ON "fahrzeugakte"
WHEN OLD."stamm_id" IS NOT NEW."stamm_id" OR OLD."modell" IS NOT NEW."modell" OR OLD."baujahr" IS NOT NEW."baujahr" OR OLD."laenge_cm" IS NOT NEW."laenge_cm" OR OLD."breite_cm" IS NOT NEW."breite_cm" OR OLD."hoehe_cm" IS NOT NEW."hoehe_cm" OR OLD."zgg_kg" IS NOT NEW."zgg_kg" OR OLD."leer_kg" IS NOT NEW."leer_kg" OR OLD."staerke_f" IS NOT NEW."staerke_f" OR OLD."staerke_u" IS NOT NEW."staerke_u" OR OLD."staerke_m" IS NOT NEW."staerke_m" OR OLD."sitze" IS NOT NEW."sitze" OR OLD."tragen" IS NOT NEW."tragen" OR OLD."motor_art" IS NOT NEW."motor_art" OR OLD."tueren" IS NOT NEW."tueren" OR OLD."leistung_kw" IS NOT NEW."leistung_kw" OR OLD."achsen" IS NOT NEW."achsen" OR OLD."reifen_pro_achse" IS NOT NEW."reifen_pro_achse" OR OLD."fuehrerschein" IS NOT NEW."fuehrerschein" OR OLD."besonderheiten" IS NOT NEW."besonderheiten" OR OLD."km" IS NOT NEW."km" OR OLD."km_am" IS NOT NEW."km_am" OR OLD."reifen_aufgezogen" IS NOT NEW."reifen_aufgezogen"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'fahrzeuge', 'update', 'fahrzeugakte', suite_audit_reference(NEW.stamm_id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
