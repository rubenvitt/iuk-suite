-- IDA-480: Straßen und Orte je Postleitzahl für die Vorschläge im Formular (`api/adressen`), aus
-- der OpenPLZ API. Ein Zwischenspeicher, keine Eingabe der Verwaltung: nicht auditiert, kein
-- Trigger `stand_*`. `inhalt` ist die Antwort an den Rechner als JSON.
CREATE TABLE `plz_verzeichnis` (
	`plz` text PRIMARY KEY NOT NULL,
	`inhalt` text NOT NULL,
	`abgerufen_am` integer NOT NULL
);
