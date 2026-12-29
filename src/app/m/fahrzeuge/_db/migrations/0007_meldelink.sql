-- IDA-490, Etappe 3: Meldelinks, mit denen jeder ohne Anmeldung einen Mangel am Fahrzeug meldet. Tabelle von
-- drizzle-kit, Audit-Trigger von Hand (wie 0003_hallenlink.sql); `zuletzt_gesehen_am` bleibt aus dem Update-Trigger.
CREATE TABLE `meldelink` (
	`id` text PRIMARY KEY NOT NULL,
	`bezeichnung` text NOT NULL,
	`schluessel_hash` text NOT NULL,
	`angelegt_am` integer NOT NULL,
	`angelegt_von` text NOT NULL,
	`zuletzt_gesehen_am` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `meldelink_schluessel_idx` ON `meldelink` (`schluessel_hash`);
--> statement-breakpoint
CREATE TRIGGER audit_meldelink_create AFTER INSERT ON "meldelink"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'fahrzeuge', 'create', 'meldelink', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_meldelink_update AFTER UPDATE ON "meldelink"
WHEN OLD."id" IS NOT NEW."id" OR OLD."bezeichnung" IS NOT NEW."bezeichnung" OR OLD."schluessel_hash" IS NOT NEW."schluessel_hash" OR OLD."angelegt_am" IS NOT NEW."angelegt_am" OR OLD."angelegt_von" IS NOT NEW."angelegt_von"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'fahrzeuge', 'update', 'meldelink', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_meldelink_delete AFTER DELETE ON "meldelink"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'fahrzeuge', 'delete', 'meldelink', suite_audit_reference(OLD.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
