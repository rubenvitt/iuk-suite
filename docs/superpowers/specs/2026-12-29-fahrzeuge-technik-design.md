# Technische Fahrzeugchecks, Fahrzeugmeldungen und Einsatzbereitschaft (IDA-490)

Zunder: https://zunder.rubeen.dev/#/aufgabe/mnm819z34uwpgtcupeulwe4j

Vorlage war eine Umsetzungsbeschreibung „Technische Fahrzeugprüfung" (29.12.2026) von außen. Sie ist
Anregung, nicht Vertrag; die Entscheidungen hier gehen vor. Grundsatz: das Modul `fahrzeuge` dokumentiert
die Technik und Schäden am Fahrzeug selbst. Beladung, Taschen, Material und Medizinprodukte bleiben im
Lagerbuch (dort auch Erste-Hilfe-Kasten, Warndreieck, Warnwesten).

## Entscheidungen

1. **Daten und Oberfläche liegen in `fahrzeuge`.** Das Lagerbuch bekommt nur die Auswahl nach dem
   Fahrzeug-QR und einen Knopf in den technischen Check (Etappe 2).
2. **Der Schritt „Fahrzeug" (WOLKE, IDA-449) verlässt den Lagerbuch-Check**, sobald der technische Check
   live ist (Etappe 2). Gespeicherte Lagerbuch-Checks bleiben lesbar.
3. **Einsatzbereitschaft ist ein eigener Status**, nicht `stammfahrzeug.aktiv`. „Außer Dienst" (`aktiv =
   false`) heißt abgemeldet/stillgelegt und lässt Lagerbuch, Funkgeräte und Einsatztagebuch die Einheit
   deaktivieren; eine Sperre wegen eines Bremslichts darf das nicht.
4. **Prüfpunkte fest im Code** (`_lib/technik/katalog.ts`), eingeblendet nach Art, Antrieb und
   Besonderheiten der Akte. Nur der Fuhrparkcheck hat pflegbare Zusatzpunkte je Fahrzeug (Etappe 4).
5. **Dringend** heißt Sofort-Schritt von „Was steht an" (dieselben ntfy-Abos wie Lagerbuch-Mängel).
6. **Direktmeldung** über einen gemeinsamen Meldelink nach dem Muster des Hallenlinks (Etappe 3).
7. **Fuhrparkcheck-Frist** ist eine eigene Frist, keine `pruefung`: sie färbt weder Hallentafel noch
   Einsatzbereitschaft (Etappe 4).

## Etappen

| # | Inhalt |
| --- | --- |
| 1 | Schema, Katalog, Meldungen (Liste, Detail, Bearbeitung), Einsatzbereitschaft (setzen, anzeigen), Check-Historie (Liste, Detail, noch ohne Erfassung), Anzeige in Fahrzeugtafel, Fahrzeugliste, Akte und Hallentafel |
| 2 | Technischer Check (Erfassung mit Fotos und Mängeln, Kilometerregel, idempotentes Speichern), Zugang ohne Konto per Übergang aus dem Lagerbuch, Auswahlseite im Lagerbuch, Schritt „Fahrzeug" raus |
| 3 | Direktmeldung per Meldelink, Ergänzungen bestehender Meldungen |
| 4 | Fuhrparkcheck mit Zusatzpunkten je Fahrzeug, Frist, Aufgabenlisten auf der Startseite, Sofort-Push |

## Datenmodell (Datenbank `fahrzeuge`)

Alle neuen Tabellen sind auditiert (Trigger, `core/audit/catalog.ts`); reine Zustellvermerke nicht.

### `stammfahrzeug` (neue Spalten)

| Spalte | Typ | Bedeutung |
| --- | --- | --- |
| `einsatz_status` | text, NOT NULL, Vorgabe `einsatzbereit` | `einsatzbereit` · `eingeschraenkt` · `ungeklaert` · `nicht_einsatzbereit` |
| `einsatz_text` | text | Einsatzbereich (eingeschränkt), Begründung (nicht einsatzbereit), offene Frage (ungeklärt); bei einsatzbereit `null` |
| `einsatz_seit` | timestamp | Seit wann der Status gilt |

### `einsatzwechsel` — jeder Statuswechsel

`id`, `stamm_id`, `von`, `nach`, `text`, `name` (wer), `am`, `meldung_id` (gesetzt, wenn eine Meldung den
Wechsel ausgelöst hat), `bestaetigt` (boolean: ausdrückliche Bestätigung bei einer Freigabe aus
`nicht_einsatzbereit`).

### `technikcheck` — abgeschlossene Checks (beide Arten)

`id`, `stamm_id`, `art` (`technisch` · `fuhrpark`), `name` (Vor- und Nachname, seit IDA-533 leer erlaubt), `km` (null beim
Anhänger), `km_vorher` (Stand der Akte beim Abschluss), `km_hinweis` (`uebernommen` · `gleich` ·
`niedriger` · `anhaenger`), `vorlage` (JSON: die verwendete Fassung, Kategorien mit Punkten samt Titeln und
Reihenfolge), `ergebnisse` (JSON, siehe unten), `bemerkung`, `abgeschlossen_am`, `vorgang_id` (UNIQUE,
Idempotenz: dieselbe Sendung zweimal schreibt nichts Neues), `quelle_typ` (`oidc` · `uebergang` ·
`meldelink`), `quelle_id`.

Ergebnis je Punkt: `{ punkt, ergebnis: "ok"|"mangel"|"fehlt"|"nicht_geprueft", begruendung?, stufe?,
meldungen?: string[] }`. `stufe` nur bei Punkten mit Füllstand (`voll` · `dreiviertel` · `halb` ·
`viertel`). „Nicht geprüft" verlangt `begruendung`.

### `fahrzeugmeldung` — ein Mangel, ein Vorgang

`id`, `stamm_id`, `vorgang_id` + `position` (UNIQUE zusammen: Idempotenz), `herkunft` (`technikcheck` ·
`fuhrparkcheck` · `direkt`), `kategorie` (Schlüssel, `null` = freier Eintrag), `punkt` (Schlüssel, `null`
= freier Eintrag), `punkt_titel` (Titel zum Zeitpunkt der Meldung), `beschreibung` (Pflicht),
`schadensstelle`, `einschaetzung` (`einsatzbereit` · `unklar` · `nicht_einsatzbereit`), `status`
(`offen` · `in_bearbeitung` · `erledigt`), `zustaendig`, `notizen`, `massnahme`, `erledigt_am`
(Kalendertag), `name` (wer gemeldet hat), `gemeldet_am`, `fotos` (Anzahl), `sofort_vermerkt_am` (nicht
auditiert, Sofort-Push).

Kurzbeschreibung = erste Zeile der Beschreibung, gekürzt (`kurzText`), nicht gespeichert.

### `meldungsergaenzung`

`id`, `meldung_id`, `name`, `am`, `beobachtung`, `fotos`, `check_id` (gesetzt bei „Bereits gemeldet" im
Check), `vorgang_id`.

### `meldungsverknuepfung` — Meldung ↔ Check

`meldung_id`, `check_id`, `art` (`neu` · `erneut`); PK beide.

### `meldungsverlauf` — Änderungen an einer Meldung

`id`, `meldung_id`, `am`, `name`, `was` (Satz, z. B. „Status: In Bearbeitung", „Zuständig: Fuhrpark").

### Fotos

Dateien unter dem Datenverzeichnis des Moduls, `meldungen/<meldungId>-<n>.jpg` bzw.
`ergaenzungen/<ergaenzungId>-<n>.jpg`, mit sharp neu gerechnet wie `lagerbuch/_lib/maengel/fotos.ts`.
Ein Pfad entsteht nur aus einer geprüften ID.

## Regeln

### Einschätzung → Einsatzbereitschaft (beim Speichern der Meldung, sofort)

* `nicht_einsatzbereit` → Status `nicht_einsatzbereit`, Text = Kurzbeschreibung. Mehrere solche Meldungen:
  eine reicht. Gilt auch, wenn der Check noch offen ist (Knopf „Mangel melden und Fahrzeug sperren").
* `unklar` → nur ein bisher `einsatzbereit`es Fahrzeug wird `ungeklaert`. Bestehende Einschränkung oder
  Sperre bleibt. Sofort-Push.
* `einsatzbereit` → kein Statuswechsel.
* Erledigen einer Meldung ändert den Status nie.

### Status setzen (Verwaltung)

* Alle mit Zugang zum Modul (nicht nur Modul-Admins) dürfen jeden Status setzen. `eingeschraenkt` verlangt
  den Einsatzbereich, `nicht_einsatzbereit` die Begründung.
* Freigabe aus `nicht_einsatzbereit` verlangt eine ausdrückliche Bestätigung; Name und Zeit stehen im
  Wechsel.
* Farben: einsatzbereit grün, eingeschränkt und ungeklärt orange, nicht einsatzbereit rot. Immer mit Wort
  (Rot ist hier Fachbedeutung auf einem Chip, keine Datenfläche und keine Aktion: Falle 3).

### Meldungen bearbeiten

Statuswechsel offen ↔ in Bearbeitung ↔ erledigt; bei erledigt Maßnahme und Datum Pflicht. Zuständig und
Notizen frei. Jede Änderung schreibt `meldungsverlauf` mit Name und Zeit.

### Anzeige offener Meldungen

Offen und in Bearbeitung erscheinen je Fahrzeug einzeln als orange Stichpunkte (Kurzbeschreibung und
Status) in Fahrzeugtafel, Akte und Hallentafel; in der Tafel und der Akte führt der Stichpunkt zur Meldung.
Erledigte verschwinden dort, bleiben in Historie und Verknüpfungen.

### Kilometerstand beim Checkabschluss

Fehlt der Akte ein Wert oder ist der neue höher: übernehmen. Gleich: behalten. Niedriger: Rückfrage im
Check; nach Bestätigung bleibt die Akte, der Check vermerkt `niedriger`.

## Prüfpunkte (`_lib/technik/katalog.ts`)

Schlüssel stehen in Produktionsdaten und sind nicht umbenennbar. Bedingungen: `F` = nur Fahrzeug, `A` =
nur Anhänger, sonst beide; `[X]` = nur mit Besonderheit X der Akte; `¬E` = nicht bei Antrieb Elektro.

| Kategorie | Punkte |
| --- | --- |
| `energie` Kraftstoff und Energie | `tank` Tankfüllstand (Stufe, F ¬E) · `ladezustand` Ladezustand (Stufe, F, nur Elektro und Hybrid) · `adblue` AdBlue-Anzeige [AdBlue] |
| `karosserie` Karosserie und Verglasung | `rundgang` Dellen, Kratzer, Risse, lose Teile · `scheiben` Scheiben · `kennzeichen` Kennzeichen |
| `tueren` Türen und Aufbauten | `tueren` Türen, Klappen, Schlösser · `trittstufen` Trittstufen (F) · `aufbau` Aufbauten sicher befestigt |
| `reifen` Reifen und Räder | `reifen` Schäden und Profil · `reifendruck` Reifendruck nach Vorgabe · `raeder` Räder und Radmuttern |
| `betrieb` Betriebsstoffe und Dichtheit | `motoroel` Motoröl (F ¬E) · `kuehlmittel` Kühlmittel (F) · `waschwasser` Scheibenwaschflüssigkeit (F) · `dichtheit` Keine Flüssigkeitsspuren am und unter dem Fahrzeug |
| `licht` Beleuchtung | `fahrlicht` Stand-, Abblend- und Fernlicht (F) · `bremslicht` Bremslicht · `blinker` Blinker und Warnblinkanlage · `rueckfahrlicht` Rückfahrlicht (F) · `kennzeichenlicht` Kennzeichenlicht · `ruecklicht` Rücklicht (A) · `stecker` Stecker und Kabel (A) · `umfeldlicht` Arbeits- und Umfeldbeleuchtung (F) |
| `signal` Sondersignalanlage [Sondersignal] | `optisch` Blaulicht und Frontblitzer · `akustisch` Martinshorn · `bedienteil` Bedienteil |
| `sicht` Sicht | `wischer` Scheibenwischer (F) · `waschanlage` Waschanlage (F) · `spiegel` Spiegel (F) · `kamera` Kameras [Rückfahrkamera] · `freiesicht` Freie Sicht (F) |
| `fahrerplatz` Fahrerplatz (F) | `start` Motorstart oder Fahrbereitschaft · `warnanzeigen` Keine Warnanzeigen · `geraeusche` Keine auffälligen Geräusche · `hupe` Hupe · `gurte` Sicherheitsgurte · `sitze` Sitzverstellung |
| `bremsen` Bremsen und Lenkung | `betriebsbremse` Betriebsbremse (F) · `feststellbremse` Feststellbremse · `lenkung` Lenkung (F) · `kupplung` Zugöse, Abreißseil und Stützrad (A) |
| `sonder` Sonderausstattung | `ladebordwand` Ladebordwand [Ladebordwand] · `rampe` Rampe [Rampe] · `etrittstufe` Elektrische Trittstufe [Elektrische Trittstufe] · `ahk` Anhängerkupplung [Anhängerkupplung] · `landstrom` Externe Stromversorgung [Landstrom] |

Eine Kategorie ohne sichtbaren Punkt entfällt. Neue Vorschläge in `BESONDERHEITEN`: „AdBlue", „Rampe",
„Elektrische Trittstufe".

## Direktmeldung (Etappe 3)

`/melden` auf dem Host der Fahrzeuge, drei Zugänge: Konto mit Modulzugang (jedes Fahrzeug), Sitzung aus dem
Lagerbuch (ihr Fahrzeug), Meldelink `?k=` (jedes Fahrzeug im Dienst, Turnstile und Notbremse). Das
Übergangs-Token trägt den Umfang: Karten ohne Reichweite „check“ bekommen `melden` und kommen damit nicht in den
Check. Über den Meldelink stehen bekannte Mängel nur mit ihrer Kurzfassung, der Status ohne Begründung. Eine
Sendung trägt mehrere Punkte, je Punkt ein neuer Mangel oder eine Ergänzung (`_lib/technik/direkt.ts`). Vom
Lagerbuch führt „Fahrzeug | Ausrüstung“ hin und zurück; die Ausrüstung bleibt im Mangelweg des Lagerbuchs.

## Fuhrparkcheck (Etappe 4)

Derselbe Ablauf wie der technische Check (`/technik?art=fuhrpark`), Herkunft `fuhrparkcheck`, nur mit
Verwaltungsrecht. Seine Vorlage sind die technischen Punkte und dahinter die eigenen Kategorien des Fahrzeugs
(Tabelle `fuhrparkplan`, Schlüssel beginnen mit `x_`). Der abgeschlossene Check trägt die benutzte Vorlage;
Änderungen gelten ab dem nächsten.

Frist (`_lib/technik/fuhrparkRegeln.ts`): sechs Kalendermonate nach dem letzten abgeschlossenen Fuhrparkcheck.
Den ersten Termin setzt die Verwaltung von Hand, nach dem ersten Abschluss nicht mehr. Ab 30 Tagen vorher „bald
fällig“, am Tag danach überfällig mit dem ursprünglichen Datum. Sichtbar in Akte, Fahrzeugtafel, den Aufgaben über
der Fahrzeugliste, „Was steht an“ und `fahrzeuge_faellig`. Einsatzbereitschaft, Gesamtstand, Hallentafel und der
technische Check bleiben davon unberührt.

Aufgaben (nur Verwaltung, nur nicht leere Listen): ungeklärte Einsatzbereitschaft, offene Meldungen ohne
Zuständigkeit, fällige Fuhrparkchecks.
