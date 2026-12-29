-- IDA-490: technische Fahrzeugchecks, Fahrzeugmeldungen und Einsatzbereitschaft. Tabellen und Spalten von
-- drizzle-kit, die Audit-Trigger (AUDIT_TABLES.fahrzeuge) von Hand angehängt; `sofort_vermerkt_am` bleibt
-- aus dem UPDATE-Trigger der Meldung (Vermerk des Sofort-Pushs). Den Trigger des Stammfahrzeugs neu, mit den
-- drei Spalten der Einsatzbereitschaft.
CREATE TABLE `einsatzwechsel` (
	`id` text PRIMARY KEY NOT NULL,
	`stamm_id` text NOT NULL,
	`von` text NOT NULL,
	`nach` text NOT NULL,
	`text` text,
	`name` text NOT NULL,
	`am` integer NOT NULL,
	`meldung_id` text,
	`bestaetigt` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`stamm_id`) REFERENCES `stammfahrzeug`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`meldung_id`) REFERENCES `fahrzeugmeldung`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `einsatzwechsel_stamm_idx` ON `einsatzwechsel` (`stamm_id`,`am`);--> statement-breakpoint
CREATE TABLE `fahrzeugmeldung` (
	`id` text PRIMARY KEY NOT NULL,
	`stamm_id` text NOT NULL,
	`vorgang_id` text NOT NULL,
	`position` integer NOT NULL,
	`herkunft` text NOT NULL,
	`kategorie` text,
	`punkt` text,
	`punkt_titel` text,
	`beschreibung` text NOT NULL,
	`schadensstelle` text,
	`einschaetzung` text NOT NULL,
	`status` text DEFAULT 'offen' NOT NULL,
	`zustaendig` text,
	`notizen` text,
	`massnahme` text,
	`erledigt_am` text,
	`name` text NOT NULL,
	`gemeldet_am` integer NOT NULL,
	`fotos` integer DEFAULT 0 NOT NULL,
	`sofort_vermerkt_am` integer,
	FOREIGN KEY (`stamm_id`) REFERENCES `stammfahrzeug`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "fahrzeugmeldung_herkunft" CHECK(herkunft IN ('technikcheck','fuhrparkcheck','direkt')),
	CONSTRAINT "fahrzeugmeldung_einschaetzung" CHECK(einschaetzung IN ('einsatzbereit','unklar','nicht_einsatzbereit')),
	CONSTRAINT "fahrzeugmeldung_status" CHECK(status IN ('offen','in_bearbeitung','erledigt'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `fahrzeugmeldung_vorgang_idx` ON `fahrzeugmeldung` (`vorgang_id`,`position`);--> statement-breakpoint
CREATE INDEX `fahrzeugmeldung_stamm_idx` ON `fahrzeugmeldung` (`stamm_id`,`status`);--> statement-breakpoint
CREATE TABLE `meldungsergaenzung` (
	`id` text PRIMARY KEY NOT NULL,
	`meldung_id` text NOT NULL,
	`name` text NOT NULL,
	`am` integer NOT NULL,
	`beobachtung` text NOT NULL,
	`fotos` integer DEFAULT 0 NOT NULL,
	`check_id` text,
	`vorgang_id` text NOT NULL,
	FOREIGN KEY (`meldung_id`) REFERENCES `fahrzeugmeldung`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`check_id`) REFERENCES `technikcheck`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `meldungsergaenzung_vorgang_idx` ON `meldungsergaenzung` (`vorgang_id`,`meldung_id`);--> statement-breakpoint
CREATE INDEX `meldungsergaenzung_meldung_idx` ON `meldungsergaenzung` (`meldung_id`);--> statement-breakpoint
CREATE TABLE `meldungsverknuepfung` (
	`meldung_id` text NOT NULL,
	`check_id` text NOT NULL,
	`art` text NOT NULL,
	PRIMARY KEY(`meldung_id`, `check_id`),
	FOREIGN KEY (`meldung_id`) REFERENCES `fahrzeugmeldung`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`check_id`) REFERENCES `technikcheck`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "meldungsverknuepfung_art" CHECK(art IN ('neu','erneut'))
);
--> statement-breakpoint
CREATE INDEX `meldungsverknuepfung_check_idx` ON `meldungsverknuepfung` (`check_id`);--> statement-breakpoint
CREATE TABLE `meldungsverlauf` (
	`id` text PRIMARY KEY NOT NULL,
	`meldung_id` text NOT NULL,
	`am` integer NOT NULL,
	`name` text NOT NULL,
	`was` text NOT NULL,
	FOREIGN KEY (`meldung_id`) REFERENCES `fahrzeugmeldung`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `meldungsverlauf_meldung_idx` ON `meldungsverlauf` (`meldung_id`,`am`);--> statement-breakpoint
CREATE TABLE `technikcheck` (
	`id` text PRIMARY KEY NOT NULL,
	`stamm_id` text NOT NULL,
	`art` text NOT NULL,
	`name` text NOT NULL,
	`km` integer,
	`km_vorher` integer,
	`km_hinweis` text,
	`vorlage` text NOT NULL,
	`ergebnisse` text NOT NULL,
	`bemerkung` text,
	`abgeschlossen_am` integer NOT NULL,
	`vorgang_id` text NOT NULL,
	`quelle_typ` text NOT NULL,
	`quelle_id` text,
	FOREIGN KEY (`stamm_id`) REFERENCES `stammfahrzeug`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "technikcheck_art" CHECK(art IN ('technisch','fuhrpark')),
	CONSTRAINT "technikcheck_km_hinweis" CHECK(km_hinweis IS NULL OR km_hinweis IN ('uebernommen','gleich','niedriger','anhaenger')),
	CONSTRAINT "technikcheck_quelle_typ" CHECK(quelle_typ IN ('oidc','uebergang','meldelink'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `technikcheck_vorgang_idx` ON `technikcheck` (`vorgang_id`);--> statement-breakpoint
CREATE INDEX `technikcheck_stamm_idx` ON `technikcheck` (`stamm_id`,`abgeschlossen_am`);--> statement-breakpoint
ALTER TABLE `stammfahrzeug` ADD `einsatz_status` text DEFAULT 'einsatzbereit' NOT NULL;--> statement-breakpoint
ALTER TABLE `stammfahrzeug` ADD `einsatz_text` text;--> statement-breakpoint
ALTER TABLE `stammfahrzeug` ADD `einsatz_seit` integer;
--> statement-breakpoint
CREATE TRIGGER audit_einsatzwechsel_create AFTER INSERT ON "einsatzwechsel"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'fahrzeuge', 'create', 'einsatzwechsel', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_einsatzwechsel_update AFTER UPDATE ON "einsatzwechsel"
WHEN OLD."id" IS NOT NEW."id" OR OLD."stamm_id" IS NOT NEW."stamm_id" OR OLD."von" IS NOT NEW."von" OR OLD."nach" IS NOT NEW."nach" OR OLD."text" IS NOT NEW."text" OR OLD."name" IS NOT NEW."name" OR OLD."am" IS NOT NEW."am" OR OLD."meldung_id" IS NOT NEW."meldung_id" OR OLD."bestaetigt" IS NOT NEW."bestaetigt"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'fahrzeuge', 'update', 'einsatzwechsel', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_einsatzwechsel_delete AFTER DELETE ON "einsatzwechsel"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'fahrzeuge', 'delete', 'einsatzwechsel', suite_audit_reference(OLD.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_fahrzeugmeldung_create AFTER INSERT ON "fahrzeugmeldung"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'fahrzeuge', 'create', 'fahrzeugmeldung', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_fahrzeugmeldung_update AFTER UPDATE ON "fahrzeugmeldung"
WHEN OLD."id" IS NOT NEW."id" OR OLD."stamm_id" IS NOT NEW."stamm_id" OR OLD."vorgang_id" IS NOT NEW."vorgang_id" OR OLD."position" IS NOT NEW."position" OR OLD."herkunft" IS NOT NEW."herkunft" OR OLD."kategorie" IS NOT NEW."kategorie" OR OLD."punkt" IS NOT NEW."punkt" OR OLD."punkt_titel" IS NOT NEW."punkt_titel" OR OLD."beschreibung" IS NOT NEW."beschreibung" OR OLD."schadensstelle" IS NOT NEW."schadensstelle" OR OLD."einschaetzung" IS NOT NEW."einschaetzung" OR OLD."status" IS NOT NEW."status" OR OLD."zustaendig" IS NOT NEW."zustaendig" OR OLD."notizen" IS NOT NEW."notizen" OR OLD."massnahme" IS NOT NEW."massnahme" OR OLD."erledigt_am" IS NOT NEW."erledigt_am" OR OLD."name" IS NOT NEW."name" OR OLD."gemeldet_am" IS NOT NEW."gemeldet_am" OR OLD."fotos" IS NOT NEW."fotos"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'fahrzeuge', 'update', 'fahrzeugmeldung', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_fahrzeugmeldung_delete AFTER DELETE ON "fahrzeugmeldung"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'fahrzeuge', 'delete', 'fahrzeugmeldung', suite_audit_reference(OLD.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_meldungsergaenzung_create AFTER INSERT ON "meldungsergaenzung"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'fahrzeuge', 'create', 'meldungsergaenzung', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_meldungsergaenzung_update AFTER UPDATE ON "meldungsergaenzung"
WHEN OLD."id" IS NOT NEW."id" OR OLD."meldung_id" IS NOT NEW."meldung_id" OR OLD."name" IS NOT NEW."name" OR OLD."am" IS NOT NEW."am" OR OLD."beobachtung" IS NOT NEW."beobachtung" OR OLD."fotos" IS NOT NEW."fotos" OR OLD."check_id" IS NOT NEW."check_id" OR OLD."vorgang_id" IS NOT NEW."vorgang_id"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'fahrzeuge', 'update', 'meldungsergaenzung', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_meldungsergaenzung_delete AFTER DELETE ON "meldungsergaenzung"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'fahrzeuge', 'delete', 'meldungsergaenzung', suite_audit_reference(OLD.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_meldungsverknuepfung_create AFTER INSERT ON "meldungsverknuepfung"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'fahrzeuge', 'create', 'meldungsverknuepfung', suite_audit_reference(json_array(NEW.meldung_id,NEW.check_id)), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_meldungsverknuepfung_update AFTER UPDATE ON "meldungsverknuepfung"
WHEN OLD."meldung_id" IS NOT NEW."meldung_id" OR OLD."check_id" IS NOT NEW."check_id" OR OLD."art" IS NOT NEW."art"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'fahrzeuge', 'update', 'meldungsverknuepfung', suite_audit_reference(json_array(NEW.meldung_id,NEW.check_id)), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_meldungsverknuepfung_delete AFTER DELETE ON "meldungsverknuepfung"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'fahrzeuge', 'delete', 'meldungsverknuepfung', suite_audit_reference(json_array(OLD.meldung_id,OLD.check_id)), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_meldungsverlauf_create AFTER INSERT ON "meldungsverlauf"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'fahrzeuge', 'create', 'meldungsverlauf', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_meldungsverlauf_update AFTER UPDATE ON "meldungsverlauf"
WHEN OLD."id" IS NOT NEW."id" OR OLD."meldung_id" IS NOT NEW."meldung_id" OR OLD."am" IS NOT NEW."am" OR OLD."name" IS NOT NEW."name" OR OLD."was" IS NOT NEW."was"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'fahrzeuge', 'update', 'meldungsverlauf', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_meldungsverlauf_delete AFTER DELETE ON "meldungsverlauf"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'fahrzeuge', 'delete', 'meldungsverlauf', suite_audit_reference(OLD.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_technikcheck_create AFTER INSERT ON "technikcheck"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'fahrzeuge', 'create', 'technikcheck', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_technikcheck_update AFTER UPDATE ON "technikcheck"
WHEN OLD."id" IS NOT NEW."id" OR OLD."stamm_id" IS NOT NEW."stamm_id" OR OLD."art" IS NOT NEW."art" OR OLD."name" IS NOT NEW."name" OR OLD."km" IS NOT NEW."km" OR OLD."km_vorher" IS NOT NEW."km_vorher" OR OLD."km_hinweis" IS NOT NEW."km_hinweis" OR OLD."vorlage" IS NOT NEW."vorlage" OR OLD."ergebnisse" IS NOT NEW."ergebnisse" OR OLD."bemerkung" IS NOT NEW."bemerkung" OR OLD."abgeschlossen_am" IS NOT NEW."abgeschlossen_am" OR OLD."vorgang_id" IS NOT NEW."vorgang_id" OR OLD."quelle_typ" IS NOT NEW."quelle_typ" OR OLD."quelle_id" IS NOT NEW."quelle_id"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'fahrzeuge', 'update', 'technikcheck', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_technikcheck_delete AFTER DELETE ON "technikcheck"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'fahrzeuge', 'delete', 'technikcheck', suite_audit_reference(OLD.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
DROP TRIGGER audit_stammfahrzeug_update;
--> statement-breakpoint
CREATE TRIGGER audit_stammfahrzeug_update AFTER UPDATE ON "stammfahrzeug"
WHEN OLD."id" IS NOT NEW."id" OR OLD."art" IS NOT NEW."art" OR OLD."typ" IS NOT NEW."typ" OR OLD."funkrufname" IS NOT NEW."funkrufname" OR OLD."funkkenner" IS NOT NEW."funkkenner" OR OLD."kennzeichen" IS NOT NEW."kennzeichen" OR OLD."standort" IS NOT NEW."standort" OR OLD."bemerkung" IS NOT NEW."bemerkung" OR OLD."aktiv" IS NOT NEW."aktiv" OR OLD."angelegt_am" IS NOT NEW."angelegt_am" OR OLD."aktualisiert_am" IS NOT NEW."aktualisiert_am" OR OLD."geloescht_am" IS NOT NEW."geloescht_am" OR OLD."einsatz_status" IS NOT NEW."einsatz_status" OR OLD."einsatz_text" IS NOT NEW."einsatz_text" OR OLD."einsatz_seit" IS NOT NEW."einsatz_seit"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'fahrzeuge', 'update', 'stammfahrzeug', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
