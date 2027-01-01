-- IDA-538: eine Vorlage nennt ihren Fachplan. NULL heisst „noch keiner"; gelesen wird dann der
-- gemeinsame Plan ihrer Einheiten, wenn es genau einer ist (`_lib/lesepfade/vorlagenPlan.ts`).
ALTER TABLE `fahrzeug_templates` ADD `fachplan_id` text REFERENCES fachplaene(id);
--> statement-breakpoint
DROP TRIGGER audit_fahrzeug_templates_update;
--> statement-breakpoint
CREATE TRIGGER audit_fahrzeug_templates_update AFTER UPDATE ON "fahrzeug_templates"
WHEN OLD."id" IS NOT NEW."id" OR OLD."name" IS NOT NEW."name" OR OLD."aktiv" IS NOT NEW."aktiv" OR OLD."created_at" IS NOT NEW."created_at" OR OLD."fachplan_id" IS NOT NEW."fachplan_id"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'lagerbuch', 'update', 'fahrzeug_templates', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
