-- IDA-502: was ein Bildschirm zeigt. Spalte von drizzle-kit, Audit-Trigger von Hand nachgezogen (wie 0010_werkstatt.sql).
ALTER TABLE `hallenlink` ADD `anzeige` text;
--> statement-breakpoint
DROP TRIGGER audit_hallenlink_update;
--> statement-breakpoint
CREATE TRIGGER audit_hallenlink_update AFTER UPDATE ON "hallenlink"
WHEN OLD."id" IS NOT NEW."id" OR OLD."bezeichnung" IS NOT NEW."bezeichnung" OR OLD."schluessel_hash" IS NOT NEW."schluessel_hash" OR OLD."angelegt_am" IS NOT NEW."angelegt_am" OR OLD."angelegt_von" IS NOT NEW."angelegt_von" OR OLD."anzeige" IS NOT NEW."anzeige"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'fahrzeuge', 'update', 'hallenlink', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
