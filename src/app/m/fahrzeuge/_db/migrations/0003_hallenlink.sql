-- IDA-409: Links für die Hallentafel ohne Anmeldung. Tabelle von drizzle-kit, Audit-Trigger von Hand
-- (wie lagemonitor 0003_links.sql); `zuletzt_gesehen_am` bleibt aus dem Update-Trigger (AUDIT_TABLES).
CREATE TABLE `hallenlink` (
	`id` text PRIMARY KEY NOT NULL,
	`bezeichnung` text NOT NULL,
	`schluessel_hash` text NOT NULL,
	`angelegt_am` integer NOT NULL,
	`angelegt_von` text NOT NULL,
	`zuletzt_gesehen_am` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `hallenlink_schluessel_idx` ON `hallenlink` (`schluessel_hash`);
--> statement-breakpoint
CREATE TRIGGER audit_hallenlink_create AFTER INSERT ON "hallenlink"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'fahrzeuge', 'create', 'hallenlink', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_hallenlink_update AFTER UPDATE ON "hallenlink"
WHEN OLD."id" IS NOT NEW."id" OR OLD."bezeichnung" IS NOT NEW."bezeichnung" OR OLD."schluessel_hash" IS NOT NEW."schluessel_hash" OR OLD."angelegt_am" IS NOT NEW."angelegt_am" OR OLD."angelegt_von" IS NOT NEW."angelegt_von"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'fahrzeuge', 'update', 'hallenlink', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_hallenlink_delete AFTER DELETE ON "hallenlink"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'fahrzeuge', 'delete', 'hallenlink', suite_audit_reference(OLD.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
