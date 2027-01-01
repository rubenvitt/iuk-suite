-- IDA-540 (Ruben 01.01.2027, Entwurf A): Taschen im Fachplan, jede mit eigenem Umriss.
--
-- Eine Tasche ist ein Fach mit `umriss`; ihre Fächer zeigen mit `tasche_id` auf sie
-- (`_lib/domain/taschen.ts`). `NULL` heißt: ein gewöhnliches Fach am Fahrzeug. Kein Backfill, ein
-- bestehender Plan bleibt, wie er ist, bis jemand eine Tasche einrichtet.
--
-- HANDGESCHRIEBEN, NICHT GENERIERT (vgl. Kopf von 0005).
ALTER TABLE `faecher` ADD `umriss` text;
--> statement-breakpoint
ALTER TABLE `faecher` ADD `tasche_id` text REFERENCES faecher(id);
--> statement-breakpoint
-- Der UPDATE-Trigger zählt jede Spalte einzeln auf (vgl. 0034), also neu setzen.
DROP TRIGGER audit_faecher_update;
--> statement-breakpoint
CREATE TRIGGER audit_faecher_update AFTER UPDATE ON "faecher"
WHEN OLD."id" IS NOT NEW."id" OR OLD."fachplan_id" IS NOT NEW."fachplan_id" OR OLD."name" IS NOT NEW."name" OR OLD."seite" IS NOT NEW."seite" OR OLD."reihenfolge" IS NOT NEW."reihenfolge" OR OLD."schritt" IS NOT NEW."schritt" OR OLD."x" IS NOT NEW."x" OR OLD."y" IS NOT NEW."y" OR OLD."breite" IS NOT NEW."breite" OR OLD."hoehe" IS NOT NEW."hoehe" OR OLD."umriss" IS NOT NEW."umriss" OR OLD."tasche_id" IS NOT NEW."tasche_id"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'lagerbuch', 'update', 'faecher', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
