-- Reifensatz: Reifengröße (zum Beispiel 235/65 R17). Audit-Trigger von Hand nachgezogen.
ALTER TABLE `reifensatz` ADD `groesse` text DEFAULT '' NOT NULL;
--> statement-breakpoint
DROP TRIGGER audit_reifensatz_update;
--> statement-breakpoint
CREATE TRIGGER audit_reifensatz_update AFTER UPDATE ON "reifensatz"
WHEN OLD."id" IS NOT NEW."id" OR OLD."stamm_id" IS NOT NEW."stamm_id" OR OLD."art" IS NOT NEW."art" OR OLD."dot" IS NOT NEW."dot" OR OLD."lager" IS NOT NEW."lager" OR OLD."groesse" IS NOT NEW."groesse"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'fahrzeuge', 'update', 'reifensatz', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
