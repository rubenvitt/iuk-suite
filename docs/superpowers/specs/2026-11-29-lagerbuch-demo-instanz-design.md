# Lagerbuch: Demo-Instanz für Schulungsabende

Zunder: https://zunder.rubeen.dev/#/aufgabe/ufm51kr8mqwwmpmndsds26be (IDA-423)

## Anlass und Absicht

Am Dienstabend „RTW-Check mit dem Lagerbuch“ (Dezember 2026) üben Helfer den Fahrzeug-Check, die
Entnahme aus dem Handlager und das Ablegen in die Entnahmebox. Sie sollen dabei durch die echte
Oberfläche gehen und echt buchen, mit möglichst echten Daten. Die Produktivdaten dürfen dabei nie
berührt werden. Am Ende des Abends schaut die Gruppe gemeinsam an, was wie bewegt wurde.

Der frühere Demo-Check (`40358023`, Rückbau `07b81cdd`) reicht dafür nicht: Er baute ein Fahrzeug
aus einer Vorlage im Speicher, erfand den Handlagerbestand und verwarf jedes Ergebnis.

## Ziele

1. Helfer scannen einen Demo-QR-Code und landen in der unveränderten Lagerbuch-Oberfläche.
2. Jede Buchung wird wirklich geschrieben, aber nur in eine Kopie der Datenbank.
3. Die Kopie stammt aus den echten Daten: echtes Fahrzeug (Soll, Bestand, Plomben, Geräte,
   Sauerstoff, Verfall), echtes Handlager, echte Entnahmebox, Stand zum Zeitpunkt der Kopie.
4. Mehrere Teams üben gleichzeitig, jedes an einer eigenen Kopie desselben Fahrzeugs.
5. Nach dem Abend zeigt das Journal der Demo, wer (welches Team) was bewegt hat.

## Nicht-Ziele

- Kein Demo-Zustand innerhalb der Produktivinstanz, kein Umschalter je Anfrage.
- Kein laufender Abgleich der Bestände mit Prod. Aktuell wird die Kopie nur durch erneutes Aufsetzen.
- Keine neue Auswertungsansicht. Journal und Check-Historie reichen (Filter Zeitraum, Ort).
- Kein Rückweg: Nichts aus der Demo fließt je nach Prod.
- Andere Module laufen in der Demo-Instanz mit, werden aber nicht mit Daten versorgt.

## Anti-Ziele

- Eine Demo-Buchung landet in der Produktivdatenbank, im Prod-Audit oder löst einen ntfy-Push aus.
- Ein Helfer hält die Demo für das echte Lagerbuch (oder umgekehrt) und bucht am Abend echt.
- Ein echtes Fahrzeug-Kärtchen funktioniert in der Demo oder ein Demo-Code in Prod.

## Randbedingungen (aus dem Code, Stand `origin/main` 314a05b3)

- `getDb()` in `lagerbuch/_db/client.ts` ist ein Prozess-Singleton auf `${DATA_DIR}/lagerbuch.db`;
  rund 213 Aufrufe, keine Auswahl je Anfrage.
- Handlager und Entnahmebox sind feste Einzel-IDs (`HANDLAGER_ID`, `ENTNAHMEBOX_ID` in
  `_lib/konstanten.ts`). Eine zweite Ausgabe in derselben Datenbank gibt es nicht.
- `buchungen` ist per Trigger append-only (`_db/migrations/0001_append_only.sql`): Einfügen geht,
  Ändern und Löschen nicht. Bestand ist immer `SUM(buchungen.menge)` je Ort.
- Parallele Checks am selben Fahrzeug kennen keine Sperre; der letzte Abgleich gewinnt und das
  Nachfüllen wird doppelt aus dem Handlager gebucht.
- Akteur einer Helfer-Buchung ist das Token (`quelleTyp: "token"`, angezeigt wird `tokens.label`).
- Audit: Trigger schreiben in `audit_outbox` der Modul-DB, `core/audit` nach `${DATA_DIR}/audit.db`.
  Mängel-Fotos liegen unter `${DATA_DIR}/lagerbuch/maengel/`.
- Das Auth-Cookie sitzt auf `.iuk-ue.de` (`core/auth/cookies.ts`), das Helfer-Cookie `helfer_session`
  ist host-gebunden und mit `LAGERBUCH_HELFER_SITZUNG_SECRET` signiert.
- Es gibt einen Backup-Sidecar (`compose.yaml`, Dienst `backup`, Runbook `backup-sidecar.md`).

## Wege

| Weg | Was | Urteil |
| --- | --- | --- |
| 1. Zweite Instanz | Eigener Container, eigener Datenordner, eigene Adresse, Kopie der `lagerbuch.db` | **gewählt** |
| 2. Zweite DB im selben Prozess | Weiche in `getDb()` je Anfrage | 213 Zugriffe umzuleiten; Cache, Audit, Fotos und Cookies wären geteilt; ein übersehener Zugriff bucht echt |
| 3. Demo-Kennzeichen in Prod | Demo-Orte und -Buchungen in der echten DB | scheidet aus: Handlager und Box gibt es nur einmal, Buchungen sind unlöschbar, rund 66 Lesestellen müssten filtern |

Ruben hat Weg 1 gewählt und bestätigt, dass ein zweiter Container mit eigener Subdomain auf dem
Server möglich ist und das Deployment mit vorbereitet werden soll (29.11.2026). Der Grund: Die
Trennung liegt dann bei Prozess und Volume und hängt nicht daran, dass jede Codestelle mitspielt.

## Aufbau

### 1. Demo-Instanz (Deployment)

Ein zweiter Compose-Stack aus demselben Image. Er liegt wie der Prod-Stack auf dem Server
(`~/server/compose/iuk-suite-demo/`, nicht im Repo), mit eigener `.env`; die Domain legt
`compose/cloudflared/cf-host add` an. Der nächtliche Updater des Servers findet den Stack von
selbst und hält ihn auf `:latest`. Datenquelle des Aufsetz-Skripts ist die nächtliche Sicherung
des Backup-Sidecars (`/backups/<Zeitstempel>.tar.gz`).

- eigener Datenordner `/data/iuk-suite-demo` als `/data`; nichts mit Prod geteilt, kein Backup-Sidecar
- Adresse `lagerbuch-demo.iuk-ue.de` über `SUITE_HOST_LAGERBUCH` und eine eigene Traefik-Regel
- eigenes `LAGERBUCH_HELFER_SITZUNG_SECRET` (ein Prod-Helfer-Cookie gilt in der Demo nicht)
- `SUITE_DEMO=1` (siehe Abschnitt 3)
- keine ntfy-Konfiguration, kein Netz `ntfy`
- Anmeldung der Verwaltenden: gleiche `AUTH_SECRET`- und Pocket-ID-Werte wie Prod. Die Sitzung ist
  ein JWT auf `.iuk-ue.de`, eine Anmeldung in Prod gilt damit auch auf der Demo-Adresse, ohne
  zweiten Pocket-ID-Client. *(Entscheidung des Entwurfs, siehe „Offen für den Bau“ Punkt 1.)*

Dazu ein Runbook `docs/runbooks/lagerbuch-demo.md`: aufsetzen, Daten ziehen, Codes drucken, nach
dem Abend auswerten, abschalten.

### 2. Aufsetz-Skript

`pnpm demo:lagerbuch` (Datei `scripts/demo-lagerbuch.ts`), läuft im Demo-Container oder auf dem
Server gegen den Demo-Datenordner. Eingaben: Pfad zu einer **Sicherungskopie** der Prod-Datenbank
(aus dem Backup-Sidecar, nie die laufende Prod-Datei), ID oder Kennung des Fahrzeugs, Anzahl der
Kopien.

Schritte, in dieser Reihenfolge:

1. Abbruch, wenn `SUITE_DEMO` nicht gesetzt ist oder der Zielordner der Prod-Datenordner ist.
   Das Skript schreibt nie außerhalb des Demo-Datenordners.
2. Vorhandene Demo-`lagerbuch.db` mit Datum im Namen beiseitelegen (die Auswertung des letzten
   Abends bleibt erhalten), dann die Sicherung an ihre Stelle kopieren und Migrationen fahren.
3. Alle übernommenen Tokens deaktivieren und `audit_outbox` leeren. Damit gilt kein echtes
   Kärtchen in der Demo.
4. Das gewählte Fahrzeug n-mal klonen, in einer Transaktion je Kopie:
   - `lagerorte`-Zeile samt Unterorten (`parentId`), Name mit Zusatz „Demo A“, „Demo B“ …
   - `sollPositionen`, `plomben`, `geraete`, `o2Flaschen`, `bzGeraete`, `lagerortVerfall`, `fachVerfall`
   - Bestand: je Artikel und Charge **eine** Anfangsbuchung in Höhe der Summe am Original
     (Einfügen ist erlaubt), Referenz `demo:anfang`
   - mitkopiert: `checks` und `o2Messungen` des Originals, damit „letzter Check“, letzter
     Flaschendruck und die Stichprobe des Kurzchecks dem echten Fahrzeug entsprechen
   - nicht geklont: `maengel`, `bzKontrollen`
   - `geraete.barcode`, `bz_geraete.barcode` und `lagerorte.stamm_id` sind eindeutig und bleiben
     in der Kopie leer
   - Taschen sind eigene Einheiten und werden nicht geklont (Entscheidung Ruben, 29.11.2026)
   Danach wird das Original in der Demo stillgelegt (`aktiv = false`), damit es niemand als
   Ziel wählt. Bestand und Buchungen des Originals bleiben unverändert.
5. Codes anlegen: je Kopie **ein** Fahrzeug-Code (Label „Team A“ …), je ein Code für das
   Handlager, für jeden Handlager-Schrank und für die Entnahmebox. Je Ort ein aktiver Code
   (`idx_tokens_ort_aktiv`).
6. Einen Bogen mit den QR-Codes ausgeben (Adresse `https://<Demo-Host>/t/<code>`), als druckbare
   HTML-Datei im Demo-Datenordner. Jeder Code steht in einem farbigen Kasten mit der Aufschrift
   „Dienstabend“ und dem Team bzw. Ort, damit er sich vom echten Etikett unterscheidet. Die
   Schrank-Codes werden am Abend über die echten Schranketiketten gehängt. Artikeletiketten
   werden nicht ersetzt; Artikel wählen die Teams aus der Schrankliste.

Wer bewegt hat, zeigt das Journal über den Ort: Jede Entnahme mit Ziel und jeder Box-Eintrag trägt
die Fahrzeugkopie des Teams (`entnahme-ziel:<fz>`, `entnahmebox:<fz>`), der Check sowieso. Eigene
Handlager- und Box-Codes je Team braucht es deshalb nicht.

Das Klonen ist neue, nicht triviale Logik und bekommt einen Vitest-Test gegen
`migrierteTestDb()`: Nach dem Klonen stimmen Soll und Bestand je Artikel/Charge der Kopie mit dem
Original überein, das Original ist unverändert, und die alten Tokens sind inaktiv.

### 3. Demo-Kennzeichnung in der Oberfläche

`SUITE_DEMO=1` blendet im Lagerbuch (Helfer- und Verwaltungsansicht) ein durchgehendes Band ein:
„Dienstabend: Hier wird nur zur Übung gebucht.“ Ohne die Variable ändert sich nichts. Gelesen wird sie
zur Laufzeit, nicht über `NODE_ENV` (Falle 21). Farbe nach `docs/design/README.md`, kein Rot
(Falle 3).

### 4. Auswertung

Unverändert: Verwaltung → Journal und Check-Historie auf der Demo-Adresse, gefiltert auf den Abend
und je Fahrzeugkopie. Kein neuer Code.

## Ablauf am Abend

1. Vorher: Sicherung ziehen, `pnpm demo:lagerbuch` mit dem RTW und der Teamzahl, Bogen drucken.
2. Demo-Codes ins Fahrzeug, ans Handlager und an die Box hängen; **die echten Kärtchen abdecken**.
3. Teams üben. Alle arbeiten am selben echten Fahrzeug, aber an verschiedenen Kopien.
4. Danach am Beamer: Journal der Demo, nach Team gefiltert.
5. Demo-Codes wieder einsammeln.

## Bekannte Grenzen

- Die Bestände sind ein Schnappschuss. Wer zwischen Kopie und Abend echt bucht, sieht das in der
  Demo nicht.
- Handlager und Box sind in der Demo für alle Teams dieselben. Das ist gewollt (ein gemeinsames
  Lager), heißt aber: Team B sieht, was Team A entnommen hat.
- Die Plombennummern der Kopien sind die des echten Fahrzeugs. Setzt ein Team im Vollcheck eine
  neue Nummer, gilt sie nur in seiner Kopie.
- Der wirksame Schutz vor einer echten Buchung am Abend sind abgedeckte Kärtchen und das Band.

## Entscheidungen nach der Gegenprüfung (29.11.2026)

- Sichtbares Wort ist „Dienstabend“, nicht „Demo“ (Ruben). Code, Variablen und Pfade bleiben bei `demo`.
- Das Handlager wird nicht aufgestockt: n Kopien füllen aus einem Bestand nach, späte Teams
  können auf „nicht genug Bestand“ stoßen. Hingenommen, weil echte Bestände gewollt sind.
- Das Skript läuft nicht im Suite-Image (Next-standalone ohne `tsx`). Es schreibt über
  `openModuleDatabase`, weil die Audit-Trigger `suite_audit_*()` brauchen, und tauscht die Datei
  nur bei gestopptem Demo-Container.
- Die Sicherung ist ein `tar.gz` im Volume des Backup-Sidecars; das Runbook beschreibt Entpacken
  und Kopieren.

## Nachtrag 29.11.2026: Namen statt „Team A–Z“

Es gibt vier RTW, je Fahrzeug ein Team. Die Kopien heißen deshalb nicht „Team A“ …, sondern tragen
frei gewählte Namen (`--namen`), für den Dienstabend die Namen der vier RTW. Alle vier sind Kopien
desselben Fahrzeugs. Ein echtes Fahrzeug mit dem Namen einer Kopie gibt ihr sein Kennzeichen und
wird in der Übungsdatenbank stillgelegt. Das Skript läuft lokal auf einer Kopie der Sicherung;
der im Entwurf genannte Abbruch ohne `SUITE_DEMO` entfällt damit.

## Nachtrag 29.11.2026: nur die Kopien bleiben

Stillgelegte Originale standen in der Verwaltung mit gleichem Namen und anderen Ablaufdaten neben
ihren Kopien, und rund 30 fremde Einheiten waren als Entnahmeziel wählbar. Das Skript entfernt
deshalb nach dem Klonen alle anderen Einheiten aus der Übungskopie (`_lib/demo/aufraeumen.ts`).
Dafür fallen dort die Löschsperren für die Dauer einer Transaktion.

## Offen für den Bau

1. **Gemeinsame Anmeldung.** Prüfen, ob die Demo-Instanz mit geteiltem `AUTH_SECRET` sauber
   läuft, insbesondere die Token-Auffrischung in `src/proxy.ts`: Pocket ID rotiert ohne
   Gnadenfrist, zwei Instanzen dürfen sich das Refresh-Token nicht gegenseitig entwerten. Wenn
   das nicht sicher zu lösen ist, frischt die Demo-Instanz nicht auf (abgelaufene Sitzung → neu
   anmelden über Prod) oder bekommt einen eigenen Pocket-ID-Client mit eigenem Cookie-Namen.
2. Ob `clamav` für den Demo-Stack nötig ist (`depends_on` in `compose.yaml`) oder entfallen kann.
3. Form des QR-Bogens (vorhandene Etiketten-Routen wiederverwenden oder schlichte HTML-Datei).
4. Wie das Skript im Container gestartet wird (das Image enthält womöglich kein `tsx`).
5. Release-Notiz: keine, die Demo-Instanz ist kein Feature für Anwender der Produktivinstanz.
