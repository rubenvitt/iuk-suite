-- Das Audit von `fach_verfall` wird gebündelt: ein Eintrag je Schreibvorgang, Aktion und Einheit
-- (Objekttyp `fach_verfaelle`), geschrieben vom Schreibweg selbst (`_lib/schreibpfade/fachVerfall.ts`).
--
-- Die Zeilentrigger aus 0028 schrieben einen Eintrag je Fach: die Übernahme in 0028 allein
-- „Angelegt · Verfall im Fach" für jedes Fach jeder Einheit, jeder Check einen je gemeldetem Fach.
-- Die Zeile selbst trägt weiter, wer (`quelle_typ`/`quelle_id`) wann (`erfasst_at`) gemeldet hat.
--
-- HANDGESCHRIEBEN, NICHT GENERIERT (vgl. Kopf von 0005).
DROP TRIGGER IF EXISTS audit_fach_verfall_create;
--> statement-breakpoint
DROP TRIGGER IF EXISTS audit_fach_verfall_update;
--> statement-breakpoint
DROP TRIGGER IF EXISTS audit_fach_verfall_delete;
