-- WIKI-3: Wer einen Bereich lesen und schreiben darf, regeln eigene Gruppen des Wikis statt Pocket-ID-Gruppen.
-- `bereiche.lesen`/`schreiben` nennen danach Kennungen aus `gruppen`. Bestand mit Pocket-ID-Gruppennamen wird nicht
-- geleert (ein leeres `lesen` hieße „alle mit Zugang“ und öffnete einen geschlossenen Bereich): je Name entsteht eine
-- Wiki-Gruppe ohne Mitglieder, und der Bereich nennt deren Kennung. Bis ein Admin Mitglieder einträgt, lesen und
-- schreiben dort also nur die Admins des Wikis. In der Produktion gab es beim Einspielen keine Bereiche.
CREATE TABLE `gruppen` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`sortierung` integer DEFAULT 0 NOT NULL,
	`angelegt_am` integer NOT NULL,
	`geaendert_am` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `gruppen_name_idx` ON `gruppen` (`name`);--> statement-breakpoint
CREATE TABLE `gruppen_mitglieder` (
	`gruppe_id` text NOT NULL,
	`nutzer` text NOT NULL,
	`name` text NOT NULL,
	`angelegt_am` integer NOT NULL,
	PRIMARY KEY(`gruppe_id`, `nutzer`),
	FOREIGN KEY (`gruppe_id`) REFERENCES `gruppen`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `gruppen_mitglieder_nutzer_idx` ON `gruppen_mitglieder` (`nutzer`);--> statement-breakpoint
CREATE TABLE `personen` (
	`nutzer` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL
);
--> statement-breakpoint
CREATE TRIGGER audit_gruppen_create AFTER INSERT ON "gruppen"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wiki', 'create', 'gruppen', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_gruppen_update AFTER UPDATE ON "gruppen"
WHEN OLD."id" IS NOT NEW."id" OR OLD."name" IS NOT NEW."name" OR OLD."sortierung" IS NOT NEW."sortierung" OR OLD."angelegt_am" IS NOT NEW."angelegt_am" OR OLD."geaendert_am" IS NOT NEW."geaendert_am"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wiki', 'update', 'gruppen', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_gruppen_delete AFTER DELETE ON "gruppen"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wiki', 'delete', 'gruppen', suite_audit_reference(OLD.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_gruppen_mitglieder_create AFTER INSERT ON "gruppen_mitglieder"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wiki', 'create', 'gruppen_mitglieder', suite_audit_reference(json_array(NEW.gruppe_id,NEW.nutzer)), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_gruppen_mitglieder_update AFTER UPDATE ON "gruppen_mitglieder"
WHEN OLD."gruppe_id" IS NOT NEW."gruppe_id" OR OLD."nutzer" IS NOT NEW."nutzer" OR OLD."name" IS NOT NEW."name" OR OLD."angelegt_am" IS NOT NEW."angelegt_am"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wiki', 'update', 'gruppen_mitglieder', suite_audit_reference(json_array(NEW.gruppe_id,NEW.nutzer)), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
CREATE TRIGGER audit_gruppen_mitglieder_delete AFTER DELETE ON "gruppen_mitglieder"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'wiki', 'delete', 'gruppen_mitglieder', suite_audit_reference(json_array(OLD.gruppe_id,OLD.nutzer)), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
-- Bestand: je Pocket-ID-Gruppenname eine Wiki-Gruppe (Kennung im Format UUID v4, wie `randomUUID`), ohne Mitglieder.
INSERT INTO `gruppen` (`id`, `name`, `sortierung`, `angelegt_am`, `geaendert_am`)
SELECT lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6))), `name`, 0, CAST(strftime('%s', 'now') AS INTEGER) * 1000, CAST(strftime('%s', 'now') AS INTEGER) * 1000
FROM (
  SELECT j.value AS `name` FROM `bereiche` b, json_each(b.`lesen`) j WHERE j.type = 'text' AND trim(j.value) <> ''
  UNION
  SELECT j.value FROM `bereiche` b, json_each(b.`schreiben`) j WHERE j.type = 'text' AND trim(j.value) <> ''
);
--> statement-breakpoint
-- Und die Bereiche nennen statt der Namen die Kennungen. Was kein Text war, fällt weg.
UPDATE `bereiche` SET
  `lesen` = (SELECT json_group_array(g.`id`) FROM json_each(`bereiche`.`lesen`) j JOIN `gruppen` g ON g.`name` = j.value),
  `schreiben` = (SELECT json_group_array(g.`id`) FROM json_each(`bereiche`.`schreiben`) j JOIN `gruppen` g ON g.`name` = j.value)
WHERE `lesen` <> '[]' OR `schreiben` <> '[]';
