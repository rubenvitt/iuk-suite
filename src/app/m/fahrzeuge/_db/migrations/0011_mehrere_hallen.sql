-- IDA-497: mehrere Hallen je Standort. Vorhandene Grundrisse bleiben und heißen „Halle 1“. Umbau von drizzle-kit, Kennung,
-- Name und die Audit-Trigger (sie fallen mit der alten Tabelle weg) von Hand.
CREATE TABLE `__new_hallenplan` (
	`id` text PRIMARY KEY NOT NULL,
	`standort` text NOT NULL,
	`name` text NOT NULL,
	`breite` integer NOT NULL,
	`laenge` integer NOT NULL,
	`teile` text NOT NULL,
	`stand` integer NOT NULL,
	`geaendert_am` integer NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_hallenplan`("id", "standort", "name", "breite", "laenge", "teile", "stand", "geaendert_am") SELECT lower(hex(randomblob(16))), "standort", 'Halle 1', "breite", "laenge", "teile", "stand", "geaendert_am" FROM `hallenplan`;--> statement-breakpoint
DROP TABLE `hallenplan`;--> statement-breakpoint
ALTER TABLE `__new_hallenplan` RENAME TO `hallenplan`;--> statement-breakpoint
CREATE UNIQUE INDEX `hallenplan_name_idx` ON `hallenplan` (`standort`,`name`);
--> statement-breakpoint
CREATE TRIGGER audit_hallenplan_create AFTER INSERT ON "hallenplan"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'fahrzeuge', 'create', 'hallenplan', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_hallenplan_update AFTER UPDATE ON "hallenplan"
WHEN OLD."id" IS NOT NEW."id" OR OLD."standort" IS NOT NEW."standort" OR OLD."name" IS NOT NEW."name" OR OLD."breite" IS NOT NEW."breite" OR OLD."laenge" IS NOT NEW."laenge" OR OLD."teile" IS NOT NEW."teile" OR OLD."stand" IS NOT NEW."stand" OR OLD."geaendert_am" IS NOT NEW."geaendert_am"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'fahrzeuge', 'update', 'hallenplan', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_hallenplan_delete AFTER DELETE ON "hallenplan"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'fahrzeuge', 'delete', 'hallenplan', suite_audit_reference(OLD.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
