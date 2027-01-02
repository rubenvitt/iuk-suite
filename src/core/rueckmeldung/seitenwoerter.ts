/**
 * DIE FESTEN WÖRTER IN DEN PFADEN DER SUITE (IDA-511) — alles, was ein Pfad in
 * einer Rückmeldung im Klartext tragen darf. `seitenmuster` (`vorlage.ts`)
 * ersetzt jeden anderen Abschnitt durch `[id]`.
 *
 * ⚠️ EINE ERLAUBNISLISTE, KEINE SPERRLISTE. Kennungen sehen je Modul anders aus
 * (UUID, nanoid, Zahl, Wiki-Name), und manche ist für sich schon ein Schlüssel:
 * `/shares/<id>` in Dateien trägt dieselbe ID wie der öffentliche Link
 * `/s/<id>`. Fehlt hier ein Wort, steht in Zunder `[id]` statt des Wortes; ein
 * vergessener Eintrag verrät also nichts.
 *
 * Neue Seite? `seitenwoerter.test.ts` nennt das fehlende Wort.
 */
export const SEITENWOERTER: ReadonlySet<string> = new Set([
  "a", "a3", "a4", "abgleich", "abholen", "abstimmen", "admin", "alpha", "anfragen", "anmelden", "archiv",
  "artikel", "audit", "auffuellen", "aufgabe", "aufgaben", "aushang", "ausleihen", "auswertung", "b",
  "bar", "beamer", "bearbeiten", "bereiche", "bestand", "bestellung", "beta", "bibliothek", "blatt", "box",
  "buchungen", "bundlager", "bz", "check", "checklisten", "checks", "contact", "dokument", "druck",
  "ehrlich-gesagt", "ehrlich-gesagt-aushang", "einrichtung", "einsatzbuch", "einstellungen", "entnahmebox",
  "entnehmen", "ereignisse", "ergebnis", "erstimport", "etiketten", "evenings", "events", "f", "fachetiketten", "fachplaene",
  "faelligkeiten", "fahrzeug", "fahrzeuge", "feedback", "files", "freigaben", "g", "gamma", "gemeinschaft",
  "geraete", "groups", "gruppen", "h", "halle", "hallenplan", "hallentafel", "helfer", "hilfe", "import",
  "inhalt", "inventur", "journal", "k", "kalender", "katalog", "kein-zugriff", "kioskdemo", "kisten",
  "kommplan", "kontrolle", "lagemonitor", "lagerbuch", "lagerorte", "links", "login", "m", "maengel",
  "mangel", "mein", "melden", "meldungen", "mhd", "mietvertrag", "mitglieder", "neu", "neuigkeiten", "o",
  "orte", "ortsetiketten", "p", "papierkorb", "personen", "plaene", "plan", "portal", "posteingang", "profil",
  "projekte", "pruefung", "pruefungen", "q", "qr", "quiz", "radio", "reader", "rechner",
  "rechte", "routinen", "rueckgabe", "s", "sauerstoff", "scan", "schichtplan", "schnittstellen",
  "serverwartung", "shares", "software", "sperrzeiten", "stammdaten", "statistik", "status", "stunden",
  "suche", "t", "tafel", "taschen", "technik", "teilnehmer", "tel", "thanks", "tokens", "trend", "u", "uav", "umfragen",
  "unterkunft", "v", "veranstaltungen", "verbrauch", "verfall", "vergleich", "verlauf", "vermietung",
  "verpflegung", "versionen", "verteilen", "verwaltung", "vorlagen", "w", "wahlen", "wartung", "wifi", "wiki",
  "zaehlen", "zaehlung", "zettel", "ziel", "zugaenge", "zugangslinks", "zuruecklegen",
]);
