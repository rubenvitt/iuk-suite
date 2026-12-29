-- Ein neuer Bereich beginnt geschlossen (nur Admins des Wikis), Gruppen kommen dazu. „Alle mit Zugang dürfen lesen“
-- ist deshalb eine eigene Angabe und nicht mehr die leere Liste in `lesen`. Im Bestand hieß leer „alle“: das bleibt so.
ALTER TABLE `bereiche` ADD `lesen_alle` integer DEFAULT false NOT NULL;
--> statement-breakpoint
UPDATE `bereiche` SET `lesen_alle` = 1 WHERE json_array_length(`lesen`) = 0;
--> statement-breakpoint
DROP TRIGGER audit_bereiche_update;
--> statement-breakpoint
CREATE TRIGGER audit_bereiche_update AFTER UPDATE ON "bereiche"
WHEN OLD."id" IS NOT NEW."id" OR OLD."name" IS NOT NEW."name" OR OLD."slug" IS NOT NEW."slug" OR OLD."sortierung" IS NOT NEW."sortierung" OR OLD."lesen_alle" IS NOT NEW."lesen_alle" OR OLD."lesen" IS NOT NEW."lesen" OR OLD."schreiben" IS NOT NEW."schreiben" OR OLD."freigabe_an" IS NOT NEW."freigabe_an" OR OLD."freigabe_token" IS NOT NEW."freigabe_token" OR OLD."freigabe_hash" IS NOT NEW."freigabe_hash" OR OLD."freigabe_gueltig_tage" IS NOT NEW."freigabe_gueltig_tage" OR OLD."freigabe_ablauf_am" IS NOT NEW."freigabe_ablauf_am" OR OLD."angelegt_am" IS NOT NEW."angelegt_am" OR OLD."geaendert_am" IS NOT NEW."geaendert_am"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wiki', 'update', 'bereiche', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
