-- IDA-476: freie Fachfolge und fester Lagerplatz eines Artikels.
--
-- `faecher.schritt` ist die Stelle eines Fachs im Laufweg seines Plans, von Hand geordnet. Als
-- Anfangswert steht hier der bisher feste Rundgang (`_lib/domain/laufweg.ts` vor IDA-476: links von
-- vorn, Heck von links, rechts von hinten, innen, tragbar; bei Gleichstand nach Name), damit sich
-- beim Umstieg kein Check umsortiert.
--
-- Der STAMMPLATZ eines Artikels ist Schrank + Ebene + das schon vorhandene `fach`; der
-- NACHFÜLLPLATZ ist ein optionaler zweiter Platz derselben Form. Beides für den Handlager an
-- `artikel`, für jedes andere Lager an `lager_artikel` (wie `fach`, IDA-450). Alles `NULL` heißt
-- „wie bisher, nur das Fach“ — kein Backfill. Gebucht wird weiter je Schrank; eine Charge darf
-- woanders liegen als der Stammplatz ihres Artikels.
--
-- HANDGESCHRIEBEN, NICHT GENERIERT (vgl. Kopf von 0005).
ALTER TABLE `faecher` ADD `schritt` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
UPDATE `faecher` SET `schritt` = (
  SELECT `r` FROM (
    SELECT `id`, ROW_NUMBER() OVER (
      PARTITION BY `fachplan_id`
      ORDER BY
        CASE `seite` WHEN 'links' THEN 0 WHEN 'heck' THEN 1 WHEN 'rechts' THEN 2 WHEN 'innen' THEN 3 ELSE 4 END,
        CASE WHEN `seite` = 'rechts' THEN -`reihenfolge` ELSE `reihenfolge` END,
        `name`
    ) AS `r` FROM `faecher`
  ) AS `x` WHERE `x`.`id` = `faecher`.`id`
);
--> statement-breakpoint
ALTER TABLE `artikel` ADD `schrank_id` text REFERENCES lagerorte(id);
--> statement-breakpoint
ALTER TABLE `artikel` ADD `ebene` integer;
--> statement-breakpoint
ALTER TABLE `artikel` ADD `nachfuell_schrank_id` text REFERENCES lagerorte(id);
--> statement-breakpoint
ALTER TABLE `artikel` ADD `nachfuell_ebene` integer;
--> statement-breakpoint
ALTER TABLE `artikel` ADD `nachfuell_fach` text;
--> statement-breakpoint
ALTER TABLE `lager_artikel` ADD `schrank_id` text REFERENCES lagerorte(id);
--> statement-breakpoint
ALTER TABLE `lager_artikel` ADD `ebene` integer;
--> statement-breakpoint
ALTER TABLE `lager_artikel` ADD `nachfuell_schrank_id` text REFERENCES lagerorte(id);
--> statement-breakpoint
ALTER TABLE `lager_artikel` ADD `nachfuell_ebene` integer;
--> statement-breakpoint
ALTER TABLE `lager_artikel` ADD `nachfuell_fach` text;
--> statement-breakpoint
-- DIE UPDATE-TRIGGER WERDEN NEU GESETZT: ihr WHEN zählt jede Spalte einzeln auf (vgl. 0034). Der von
-- `faecher` erst NACH dem Anfangswert oben — der Umstieg ist keine Änderung eines Menschen und soll
-- nicht je Fach im Protokoll stehen.
DROP TRIGGER audit_faecher_update;
--> statement-breakpoint
CREATE TRIGGER audit_faecher_update AFTER UPDATE ON "faecher"
WHEN OLD."id" IS NOT NEW."id" OR OLD."fachplan_id" IS NOT NEW."fachplan_id" OR OLD."name" IS NOT NEW."name" OR OLD."seite" IS NOT NEW."seite" OR OLD."reihenfolge" IS NOT NEW."reihenfolge" OR OLD."schritt" IS NOT NEW."schritt"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'lagerbuch', 'update', 'faecher', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
DROP TRIGGER audit_artikel_update;
--> statement-breakpoint
CREATE TRIGGER audit_artikel_update AFTER UPDATE ON "artikel"
WHEN OLD."id" IS NOT NEW."id" OR OLD."name" IS NOT NEW."name" OR OLD."einheit" IS NOT NEW."einheit" OR OLD."fach" IS NOT NEW."fach" OR OLD."mindestbestand" IS NOT NEW."mindestbestand" OR OLD."aktiv" IS NOT NEW."aktiv" OR OLD."bestellt_at" IS NOT NEW."bestellt_at" OR OLD."created_at" IS NOT NEW."created_at" OR OLD."kategorie" IS NOT NEW."kategorie" OR OLD."packung_einheit" IS NOT NEW."packung_einheit" OR OLD."packung_menge" IS NOT NEW."packung_menge" OR OLD."schrank_id" IS NOT NEW."schrank_id" OR OLD."ebene" IS NOT NEW."ebene" OR OLD."nachfuell_schrank_id" IS NOT NEW."nachfuell_schrank_id" OR OLD."nachfuell_ebene" IS NOT NEW."nachfuell_ebene" OR OLD."nachfuell_fach" IS NOT NEW."nachfuell_fach"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'lagerbuch', 'update', 'artikel', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
--> statement-breakpoint
DROP TRIGGER audit_lager_artikel_update;
--> statement-breakpoint
CREATE TRIGGER audit_lager_artikel_update AFTER UPDATE ON "lager_artikel"
WHEN OLD."id" IS NOT NEW."id" OR OLD."lager_id" IS NOT NEW."lager_id" OR OLD."artikel_id" IS NOT NEW."artikel_id" OR OLD."fach" IS NOT NEW."fach" OR OLD."mindestbestand" IS NOT NEW."mindestbestand" OR OLD."bestellt_at" IS NOT NEW."bestellt_at" OR OLD."schrank_id" IS NOT NEW."schrank_id" OR OLD."ebene" IS NOT NEW."ebene" OR OLD."nachfuell_schrank_id" IS NOT NEW."nachfuell_schrank_id" OR OLD."nachfuell_ebene" IS NOT NEW."nachfuell_ebene" OR OLD."nachfuell_fach" IS NOT NEW."nachfuell_fach"
BEGIN
  INSERT INTO audit_outbox (id, occurred_at, module, action, object_type, object_ref, actor, result, origin, correlation_id)
  VALUES (suite_audit_id(), suite_audit_now(), 'lagerbuch', 'update', 'lager_artikel', suite_audit_reference(NEW.id), suite_audit_actor(), 'success', 'database', suite_audit_correlation());
END;
