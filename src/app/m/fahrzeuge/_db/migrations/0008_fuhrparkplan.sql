-- IDA-490, Etappe 4: erster Termin und eigene Prüfpunkte des Fuhrparkchecks je Fahrzeug. Tabelle von drizzle-kit,
-- Audit-Trigger von Hand (wie 0007_meldelink.sql).
CREATE TABLE `fuhrparkplan` (
	`stamm_id` text PRIMARY KEY NOT NULL,
	`termin` text,
	`zusatz` text DEFAULT '[]' NOT NULL,
	FOREIGN KEY (`stamm_id`) REFERENCES `stammfahrzeug`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TRIGGER audit_fuhrparkplan_create AFTER INSERT ON "fuhrparkplan"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'fahrzeuge', 'create', 'fuhrparkplan', suite_audit_reference(NEW.stamm_id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_fuhrparkplan_update AFTER UPDATE ON "fuhrparkplan"
WHEN OLD."stamm_id" IS NOT NEW."stamm_id" OR OLD."termin" IS NOT NEW."termin" OR OLD."zusatz" IS NOT NEW."zusatz"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'fahrzeuge', 'update', 'fuhrparkplan', suite_audit_reference(NEW.stamm_id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_fuhrparkplan_delete AFTER DELETE ON "fuhrparkplan"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'fahrzeuge', 'delete', 'fuhrparkplan', suite_audit_reference(OLD.stamm_id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
