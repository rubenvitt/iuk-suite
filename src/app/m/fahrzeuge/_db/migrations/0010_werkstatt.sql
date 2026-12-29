-- IDA-495: Markierung „Werkstatt“. Spalte von drizzle-kit, Audit-Trigger von Hand nachgezogen (wie 0006_technik.sql).
ALTER TABLE `stammfahrzeug` ADD `werkstatt_seit` integer;
--> statement-breakpoint
DROP TRIGGER audit_stammfahrzeug_update;
--> statement-breakpoint
CREATE TRIGGER audit_stammfahrzeug_update AFTER UPDATE ON "stammfahrzeug"
WHEN OLD."id" IS NOT NEW."id" OR OLD."art" IS NOT NEW."art" OR OLD."typ" IS NOT NEW."typ" OR OLD."funkrufname" IS NOT NEW."funkrufname" OR OLD."funkkenner" IS NOT NEW."funkkenner" OR OLD."kennzeichen" IS NOT NEW."kennzeichen" OR OLD."standort" IS NOT NEW."standort" OR OLD."bemerkung" IS NOT NEW."bemerkung" OR OLD."aktiv" IS NOT NEW."aktiv" OR OLD."angelegt_am" IS NOT NEW."angelegt_am" OR OLD."aktualisiert_am" IS NOT NEW."aktualisiert_am" OR OLD."geloescht_am" IS NOT NEW."geloescht_am" OR OLD."einsatz_status" IS NOT NEW."einsatz_status" OR OLD."einsatz_text" IS NOT NEW."einsatz_text" OR OLD."einsatz_seit" IS NOT NEW."einsatz_seit" OR OLD."werkstatt_seit" IS NOT NEW."werkstatt_seit"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'fahrzeuge', 'update', 'stammfahrzeug', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
