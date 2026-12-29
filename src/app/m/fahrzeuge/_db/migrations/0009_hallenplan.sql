-- IDA-492: Grundriss der Fahrzeughalle je Standort. Tabelle von drizzle-kit, Audit-Trigger von Hand (wie 0008_fuhrparkplan.sql).
CREATE TABLE `hallenplan` (
	`standort` text PRIMARY KEY NOT NULL,
	`breite` integer NOT NULL,
	`laenge` integer NOT NULL,
	`teile` text NOT NULL,
	`stand` integer NOT NULL,
	`geaendert_am` integer NOT NULL
);
--> statement-breakpoint
CREATE TRIGGER audit_hallenplan_create AFTER INSERT ON "hallenplan"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'fahrzeuge', 'create', 'hallenplan', suite_audit_reference(NEW.standort), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_hallenplan_update AFTER UPDATE ON "hallenplan"
WHEN OLD."standort" IS NOT NEW."standort" OR OLD."breite" IS NOT NEW."breite" OR OLD."laenge" IS NOT NEW."laenge" OR OLD."teile" IS NOT NEW."teile" OR OLD."stand" IS NOT NEW."stand" OR OLD."geaendert_am" IS NOT NEW."geaendert_am"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'fahrzeuge', 'update', 'hallenplan', suite_audit_reference(NEW.standort), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_hallenplan_delete AFTER DELETE ON "hallenplan"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'fahrzeuge', 'delete', 'hallenplan', suite_audit_reference(OLD.standort), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
