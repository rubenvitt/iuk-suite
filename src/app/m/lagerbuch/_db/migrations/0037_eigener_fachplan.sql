-- IDA-484: ein eigener Fachplan für genau eine Einheit.
--
-- `einheit_id` gesetzt heißt: dieser Plan gehört dieser Einheit allein. Er steht nicht in der Liste
-- der gemeinsamen Fachpläne und nicht in der Wahl anderer Einheiten; gepflegt wird er im selben
-- Editor (Fächer, Lage, Reihenfolge im Check). `NULL` ist der gemeinsame Plan wie bisher — kein
-- Backfill.
--
-- HANDGESCHRIEBEN, NICHT GENERIERT (vgl. Kopf von 0005).
ALTER TABLE `fachplaene` ADD `einheit_id` text REFERENCES lagerorte(id);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_fachplaene_einheit` ON `fachplaene` (`einheit_id`) WHERE `einheit_id` IS NOT NULL;
--> statement-breakpoint
-- Der UPDATE-Trigger zählt jede Spalte einzeln auf (vgl. 0034), also neu setzen.
DROP TRIGGER audit_fachplaene_update;
--> statement-breakpoint
CREATE TRIGGER audit_fachplaene_update AFTER UPDATE ON "fachplaene"
WHEN OLD."id" IS NOT NEW."id" OR OLD."name" IS NOT NEW."name" OR OLD."created_at" IS NOT NEW."created_at" OR OLD."einheit_id" IS NOT NEW."einheit_id"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'lagerbuch', 'update', 'fachplaene', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
