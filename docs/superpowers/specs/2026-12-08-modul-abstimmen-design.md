# Modul `abstimmen` — geheime Wahlen und Umfragen

Stand 2026-12-08 · Entwurf, abgestimmt im Gespräch mit Ruben

## Absicht

Die Bereitschaft (anfangs konkret: die Jugendbereitschaft) braucht zwei Werkzeuge, die es in der Suite
nicht gibt — **allgemein** gebaut, nicht auf eine Gruppe zugeschnitten:

1. **Geheime Wahl.** Eine oder mehrere Personen stellen sich auf; jede stimmberechtigte Person gibt per
   QR-Code oder Link genau eine Stimme ab. Wer wen gewählt hat, darf **technisch** nicht rekonstruierbar
   sein — auch nicht für Verwaltung oder Betreiber. Am Ende steht ein schön aufbereitetes Ergebnis, das
   man auf den Beamer legen und als Bild teilen kann.
2. **Umfrage.** Ein Baukasten für Umfragen mit den üblichen Antwortarten (Einfach-/Mehrfachauswahl,
   Auswahlliste, Text, Skala …), verteilt über **einen allgemeinen Link** (+ QR), mit Auswertung.

Querschnittsanspruch von Ruben: **sehr gut zu bedienen und modern**, wie die übrigen Module. Abgabe auf
dem Handy in wenigen Tipps, ohne Konto.

## Ziele

- Wahl: eine Stimme je Wahlcode, Wahlgeheimnis durch Datenmodell belegt (nicht nur behauptet),
  Ergebnis erst nach Schluss, Ergebnisbild zum Teilen.
- Wahl funktioniert **vor Ort** (Zettel mit QR austeilen, Beamer zeigt Beteiligung, dann Ergebnis) **und
  über Tage** (Codes als Links einzeln weiterleiten, Frist).
- Umfrage: Baukasten, öffentliche Abgabe per Link/QR, Auswertung je Frage, Export `.xlsx`.
- Beides ohne Login für Teilnehmende.

## Nicht-Ziele

- Kein Mailversand, kein Messenger-Versand aus der Suite (es gibt keinen Mailversand in der Suite).
- Kein Mitgliederverzeichnis / keine namentliche Wählerliste in der App.
- Keine Briefwahl-/Satzungslogik (Quoren, Wahlordnungen, Präferenzwahl/STV).
- Umfrage: keine Verzweigungslogik („wenn A, springe zu …"), keine Mehrseitigkeit, keine
  personalisierten Links.
- Den bestehenden Dienstabend-Bogen (`feedback`) **nicht** umziehen. Er bleibt, wo er ist.

## Anti-Ziele (wäre ein Fehlschlag, auch wenn es „läuft")

- Irgendein Pfad (Datenbank, Audit, Log, Reihenfolge, Zeitstempel, Export) erlaubt, eine Stimme einem
  Wahlcode oder einer Person zuzuordnen.
- Zwischenergebnisse während der Wahl beeinflussen die Wahl.
- Die Abgabe auf dem Handy braucht Erklärung, Zoomen oder mehr als einen Bildschirm pro Schritt.
- Bei sehr wenigen Stimmen verrät die Auswertung Einzelne, ohne dass die Verwaltung darauf hingewiesen
  wird.

## Ansätze (Entscheidung: C)

| | Ansatz | Abwägung |
|---|---|---|
| A | Im Modul `feedback` (Dienstabend) als weitere Menüpunkte | Schnellster Weg (QR, Beamer, Abendzettel-Optik vorhanden). Aber das Modul wächst weiter, und Zugang/Gruppen sind an Dienstabende gebunden — widerspricht „allgemein". |
| B | Zwei neue Module `wahl` und `umfrage` | Sauber getrennt, aber Baukasten, öffentliche Ansicht, QR, Ergebnisgrafik und Anonymitätsregeln doppelt. |
| **C** | **Ein neues Modul `abstimmen` („Abstimmen" — Wahlen & Umfragen)** | Eigene DB, eigene Admin-Gruppe, optional eigene Adresse; beide Werkzeuge teilen Baukasten, öffentliche Ansicht, QR-Druck und Ergebnisbild. Das Wahlgeheimnis bleibt in einem kleinen, prüfbaren Modul. |

Ruben hat **C** gewählt (2026-12-08).

## Entscheidungen aus dem Gespräch

- **Wahlcodes ohne Namen** (Rubens Zustimmung 2026-12-08): Die Verwaltung legt die Zahl der
  Stimmberechtigten fest, die App erzeugt so viele Codes. Jeder Code ist ausgebbar als **gedruckter
  Zettel mit QR** oder als **Link** zum Weiterleiten. Ein Code = eine Stimme. Kein Name in der App.
- Umfrage: **ein allgemeiner Link**, keine personalisierten Links.
- **Wahl ohne Auswahl** (nicht mehr Kandidierende als Plätze): Ja / Nein / Enthaltung **je Person**,
  gewählt ist, wer mehr Ja als Nein hat (Ruben 2026-12-08).
- **Wahlgeheimnis auch gegen den Betreiber technisch abwehren** (Ruben 2026-12-08), nicht nur als
  Grenze benennen: verschlüsselte Stimmzettel, Auszählschlüssel nur bei der Wahlleitung (unten).

## Entwurf

### Registrierung (das Dreieck, `CLAUDE.md`)

- `src/core/registry.ts`: `key: "abstimmen"`, `title: "Abstimmen"`, `shell: "full"`,
  `requiresAuth: false` (öffentliche Teilpfade, Begründung im Kommentar wie bei `feedback`/`lagerbuch`),
  `requiredGroups: ["abstimmen-nutzer", "abstimmen-admin"]`, `adminGroups: ["abstimmen-admin"]`,
  `prodHosts: []`, `switcherGroupSources: ["access", "admin"]`. Zugang modul-intern durchgesetzt
  (`_lib/zugang.ts`, Vorbild `feedback/_lib/requireFeedbackAccess.ts`).
- `_db/` mit Migrationen, Eintrag in `MODULE_MIGRATIONS`, `COPY`-Zeile im `Dockerfile`.
- Öffentliche Pfade in `VERTRAULICHE_ANSICHTEN` (`no-store`, `noindex`, `no-referrer`), mindestens die
  Wahl-Abgabe. Optional ein Einstiegshost (`EINSTIEGSHOSTS`, Vorbild IDA-340) — nur vorbereiten, wenn
  billig; sonst Folgeaufgabe.
- Icon aus `core/ikonen/katalog.ts` (ggf. ergänzen: z. B. „ballot"/„poll").
- Release Note (neues Feature) unter `portal/_lib/neuigkeiten/notizen/abstimmen/…`.
- Seed für `pnpm seed:lokal` (Pflicht laut `scripts/seed-lokal.test.ts`).

### Besitz und Sichtbarkeit (Verwaltung)

Jede Wahl und jede Umfrage gehört der Person, die sie angelegt hat (OIDC-`sub`). Sehen und bearbeiten
dürfen **Besitzer:in und Modul-Admins** (`isModuleAdmin("abstimmen")`). Objektzugehörigkeit wird
serverseitig aus der DB aufgelöst (IDOR-Regel). Mitverwaltende hinzufügen: Nicht-Ziel der ersten Fassung.

### Teil 1 — Geheime Wahl

**Anlegen (Admin, antd, Vorbild „Die Lagekarte"):**
- Titel, optionale Beschreibung (z. B. „Wahl der Jugendsprecher:in 2027").
- Kandidierende: Liste von Namen (optional eine Zeile Zusatz). Reihenfolge auf dem Stimmzettel:
  alphabetisch oder wie eingegeben (Schalter).
- **Art ergibt sich aus der Zahl der Kandidierenden:**
  - **eine Person** → Ja / Nein / Enthaltung. Gewählt, wenn Ja > Nein.
  - **so viele oder weniger als Plätze** (z. B. 2 Personen für 2 Plätze) → Ja / Nein / Enthaltung **je
    Person**; gewählt, wer mehr Ja als Nein hat.
  - **mehr als Plätze** → „Wie viele Plätze sind zu vergeben?" (Standard 1). Jede Stimme darf **bis zu** so
    viele Namen ankreuzen (keine Mehrfachstimme auf einen Namen), oder Enthaltung. Gewählt sind die
    meistgenannten; Gleichstand an der Grenze wird als **„Gleichstand — Stichwahl nötig"**
    angezeigt, die App entscheidet ihn nicht.
- Anzahl Stimmberechtigte (= Anzahl Codes), später nachlegbar (weitere Codes erzeugen), nie löschbar
  einzeln nach Ausgabe (nur „ungültig machen", solange unverbraucht).
- Optional Frist (Suite-Zone, `core/zeit`); sonst Schluss per Knopf.

**Zustände:** Entwurf → Offen → Geschlossen → Ausgezählt. Kandidierende und Art sind ab „Offen" gesperrt.
Ergebnis existiert für niemanden vor „Ausgezählt" — **auch nicht für Admins**. Während „Offen" sichtbar
nur: „12 von 20 Stimmen abgegeben".

**Codes ausgeben:**
- Druck: A4-Bogen mit Zetteln zum Ausschneiden (z. B. 8 je Seite) — Wahltitel, großer QR-Code,
  darunter der Code lesbar zum Abtippen (Fallback), kurzer Satz „Diese Karte gilt für eine Stimme."
  Druckregeln: Falle 18 (`@page`, eigene Route), `core/druck` prüfen.
- Links: Liste der Code-Links zum einzeln Kopieren (Knopf „Kopieren" je Zeile, Häkchen „ausgegeben"
  rein lokal im Browser — die DB merkt sich **nicht**, an wen oder wann).
- Code-Format: kurz und abtippbar, Alphabet ohne Verwechsler (`core/helferlink/code.ts` bzw.
  `core/zufallsId.ts` prüfen), ≥ 40 Bit Zufall, z. B. `K7QM-3XRP-9TDF`. In der DB nur als Hash
  (SHA-256 mit modulweitem Pepper aus der Umgebung oder HMAC) — Vorbild Abholcode in `ehrlich`.

**Abgeben (öffentlich, ohne antd, Vorbild „Der Abendzettel", mobile-first):**
- `/w/<code>` (QR/Link) oder `/w` mit Codefeld.
- Ein Bildschirm: Titel, Kandidierende als große Tippflächen (Ja/Nein/Enthaltung bzw. Namen mit
  Zähler „noch 1 von 2"), ein Knopf **„Stimme abgeben"**, davor eine knappe Bestätigung („Deine Stimme:
  Anna, Ben — abgeben?"), danach „Deine Stimme ist gezählt." Kein Zurück.
- Fehlerfälle klar: Code verbraucht / ungültig / Wahl noch nicht offen / Wahl geschlossen.
- Zusage im Bildschirm (ein Satz, gedeckt durch den Code wie im Dienstabend-README):
  „Geheim — deine Stimme wird ohne Code, Name, Gerät und Uhrzeit gezählt."

**Wahlgeheimnis — technische Deckung (verbindlich):**

Bedrohung, gegen die gebaut wird: Wer die Datenbank mehrfach kopiert (tägliches Backup, WAL, Live-Blick)
sieht, welcher Code zwischen zwei Kopien verbraucht wurde und welcher Datensatz dazukam; wer zusätzlich
weiß, wer welchen Link bekam, könnte bei direkt hochgezählten Zählern Stimmen zuordnen. Deshalb:

- **Stimmzettel verschlüsselt, Auszählung erst nach Schluss.** Beim Öffnen der Wahl erzeugt der
  **Browser der Wahlleitung** ein Schlüsselpaar (WebCrypto, z. B. ECDH P-256 + AES-GCM / HPKE-artig;
  genaues Verfahren Bauendensache, aber Standard-Primitive, keine Eigenkrypto). Der Server bekommt
  **nur den öffentlichen Schlüssel**. Der private Schlüssel wird der Wahlleitung als
  **Auszählschlüssel** übergeben: Datei herunterladen und/oder Blatt drucken (QR + Klartext), Pflicht-
  Bestätigung „gesichert", bevor die Wahl öffnet. Ohne Auszählschlüssel ist die Wahl nicht auszählbar
  — das steht deutlich da.
- **Abgabe:** Das Handy verschlüsselt den Stimmzettel mit dem öffentlichen Schlüssel (clientseitig;
  Server prüft nur Form/Länge, nicht Inhalt) und schickt ihn mit dem Code. Server: in **einer**
  Transaktion Code-Hash bedingt als verbraucht markieren und den Chiffretext in die Urne legen.
- **Urne:** Tabelle `WITHOUT ROWID` mit zufälligem Primärschlüssel (keine Eingangsreihenfolge),
  **kein Zeitstempel**, kein Codebezug, keine IP. Inhalt einer Zeile ist ohne Auszählschlüssel
  wertlos, auch in jedem Backup.
- **Auszählen:** Nach „Schließen" lädt die Wahlleitung den Auszählschlüssel **im eigenen Browser**,
  der Browser entschlüsselt die Urne, zählt und schickt das **Ergebnis plus die entschlüsselten,
  gemischten Stimmzettel** an den Server. Der Server prüft: Anzahl = verbrauchte Codes, jeder
  Stimmzettel gültig nach Wahlart, Zähler stimmen mit den Stimmzetteln überein. Erst dann ist das
  Ergebnis festgeschrieben. Danach werden die Chiffretexte gelöscht; die gemischten Klartext-
  Stimmzettel (ohne jede Zuordnung) dürfen als Nachweis bleiben.
  *Meine Entscheidung (Claude):* Auszählen im Browser statt auf dem Server, damit der private
  Schlüssel den Server nie berührt — sonst könnte ein Betreiber mit Live-Zugriff ihn im Moment der
  Auszählung abgreifen und alte Backups entschlüsseln.
  *Abweichung 2026-12-08:* Gebaut ist es anders. Der Browser schickt nicht Klartext-Zettel, sondern je
  Urnenzeile den abgeleiteten **Zettelschlüssel**; der Server öffnet jeden Zettel selbst, prüft und zählt
  selbst. Gewonnen: Integrität gegen eine unehrliche Auszählung (der Server nimmt kein Ergebnis aus dem
  Browser an, Manipulation wird sichtbar). Aufgegeben: Die Zettelschlüssel laufen bei der Auszählung einmal
  durch den Server. Wer eine Datenbankkopie (samt WAL) aus der laufenden Wahl **und** den Live-Blick auf den
  Server bei der Auszählung hat, kann Code ↔ Stimme zuordnen — **ohne** den Auszählschlüssel. Bewusste
  Abwägung: Integrität gegen eine unehrliche Auszählung vor Geheimnis gegen einen Betreiber, der bei der
  Auszählung live dabei ist. Steht so im README unter „Ehrliche Restgrenzen"; die Bestätigung durch den
  Auftraggeber steht aus (Abschlussreview I1).
- Ehrliche Restgrenze (im README und in der Verwaltung benannt): Wer **sowohl** Backups aus der
  laufenden Wahl **als auch** den Auszählschlüssel hat **und** weiß, wer welchen Link bekam, kann
  zuordnen. Die Wahlleitung hält den Schlüssel also wie eine versiegelte Urne. Gedruckte, zufällig
  ausgeteilte Zettel schließen auch das aus.
- **Codes:** Hash (HMAC mit Server-Pepper) für die Prüfung; unverbrauchte Codes zusätzlich
  **serverseitig verschlüsselt** gespeichert, damit Nachdrucken, erneutes Kopieren und „ungültig
  machen" ohne Eintippen gehen. Beim Verbrauch wird der lesbare Teil gelöscht (nur Hash + Merker
  bleiben). *Meine Entscheidung (Claude):* Das Wissen „wer bekam welchen Code" ist durch die
  verschlüsselte Urne entschärft; Bedienbarkeit (Nachdruck) wiegt hier schwerer.
- Code-Tabelle: kein Zeitstempel der Abgabe (nur Merker `verbraucht`), keine IP, kein Gerät.
- Audit (`core/audit`): Abgabe **anonym** (ohne Akteur, ohne Objekt-/Codebezug), Vorbild Migration 0004
  in `feedback`. Verwaltungsaktionen (anlegen, öffnen, schließen, auszählen) normal.
- Beteiligung während „Offen" = Zahl verbrauchter Codes (kein Inhalt).
- IP nur für flüchtige Ratenbegrenzung im Speicher (`core/ratelimit`), nie gespeichert; Fehlversuche mit
  ungültigem Code begrenzen (Code-Raten).
- README im Modul mit Tabelle „Zusage ↔ Deckung" wie `feedback/README.md`; Tests nageln fest: Urne ohne
  Zeit-/Code-/IP-Spalte und `WITHOUT ROWID`, kein privater Schlüssel je in DB/Request der Abgabe,
  Server lehnt ein Auszählergebnis ab, dessen Zähler nicht zu den Stimmzetteln passen.
- Ergebnisansicht weist bei < 3 abgegebenen Stimmen darauf hin, dass Einzelne erkennbar sind.

**Ergebnis:**
- Seite (Admin) und **Beamer-Ansicht** (Vollbild, Vorbild `feedback/beamer`, *meine Entscheidung:*
  per geheimem Link ohne Anmeldung wie dort, weil der Beamer-Rechner oft nicht angemeldet ist; der Link
  zeigt bis „Ausgezählt" nur die Beteiligung): während „Offen" groß die
  Beteiligung (Fortschrittsring, „12 von 20"), live aktualisiert; nach „Geschlossen" eine Enthüllung:
  Balken je Kandidat:in, Gewählte hervorgehoben, Beteiligung, Enthaltungen.
- **Ergebnisbild** als PNG (1080 × 1350 Hochformat für Messenger/Instagram; optional 1200 × 630) per
  `next/og` (`ImageResponse`, Vorbild `core/vorschau/bild.tsx`), Knopf „Bild herunterladen" und
  „Teilen" (Web Share API mit Datei, sonst Download).
- Optional öffentlicher Ergebnislink (Schalter, standardmäßig aus) — gleiche Optik, nur nach Schluss.

### Teil 2 — Umfrage

**Baukasten (Admin, antd):**
- Titel, Einleitungstext, Abschlusstext.
- Fragen als Liste, umsortierbar (Ziehen, mit Tastatur-/Knopf-Alternative „nach oben/unten"),
  duplizierbar, löschbar. Je Frage: Text, optionaler Hilfetext, Pflicht ja/nein.
- Antwortarten:
  - Einfachauswahl (Optionsfelder), optional „Sonstiges: ___"
  - Mehrfachauswahl (Checkboxen), optional min/max
  - Auswahlliste (Dropdown)
  - Ja/Nein
  - Skala (1–5 oder 1–10, Beschriftung der Enden)
  - Kurzer Text, langer Text
  - Zahl (optional min/max)
  - Datum
  - Zwischenüberschrift (keine Antwort, gliedert)
- **Vorschau** live daneben (bzw. umschaltbar auf dem Handy), exakt wie Teilnehmende es sehen.
- Zustände: Entwurf → Offen → Geschlossen, optional Frist. Fragen sind ab der ersten Antwort nur noch
  textlich änderbar (Art/Optionen gesperrt), damit Auswertungen nicht kippen. „Umfrage duplizieren" als
  Weg zur geänderten Fassung.
- Teilen: Link + QR (`core/qr`), Aushang zum Drucken (wie Dienstabend-Aushang).

**Abgabe (öffentlich, ohne antd, mobile-first):**
- `/u/<secret>`: eine Seite, Fragen untereinander, große Tippflächen, Pflichtfelder klar markiert,
  Validierung beim Absenden mit Sprung zur ersten Lücke. Danke-Seite mit Abschlusstext.
- Doppelabgaben: nur **weich** — Merker im Browser („Du hast schon teilgenommen", mit „trotzdem noch
  einmal"), Ratenbegrenzung je IP+Umfrage im Speicher, Turnstile (`core/turnstile`) und Honigtopf wie
  beim Kummerkasten. Bewusst kein harter Schutz (allgemeiner Link).
- Anonym wie der Dienstabend-Bogen: Antwort ohne Uhrzeit (nur Kalendertag), keine IP, Freitexte in
  der Auswertung in stabil gemischter Reihenfolge (`shuffleStable`-Prinzip aus `feedback`).

**Auswertung (Admin):**
- Kopf: Zahl der Antworten. Je Frage passend: Balken (Auswahl, Ja/Nein, Skala mit Mittelwert),
  Freitextliste (gemischt), Zahl (Min/Median/Max), Datum (Häufung).
- Export `.xlsx` (`core/export`), eine Zeile je Antwort (Spaltenreihenfolge = Fragen, Zeilen gemischt).
- Ergebnisbild je Auswahlfrage optional (gleiche Bildmaschine wie die Wahl) — „kann", nicht „muss".
- Hinweis bei < 3 Antworten (Einzelne erkennbar).

### Gestaltung

- Öffentliche Ansichten: eigenes CSS-Modul, eigene Variablen (`--ab-*`), kein antd, hell/dunkel über
  `data-theme` (Cookie, nicht `prefers-color-scheme`). Rot nie als Primäraktion (Falle 3).
- Admin: antd + Suite-Theme, `ARBEITSDICHTE`, kein `size` (Falle 4), Tabellen über `Datentabelle`.
- Wörter: `docs/design/wortliste.md` ergänzen („Wahl", „Wahlcode", „Stimme abgeben", „Umfrage",
  „Antwort"). Kollision beachten: im Dienstabend heißt „Umfrage starten" das Öffnen des Abendbogens —
  im neuen Modul ist „Umfrage" das eigenständige Werkzeug; Wortliste klärt das.
- Vor dem Bauen der öffentlichen Ansicht: `docs/design/feedback-oeffentliche-ansicht.md` lesen; für
  Admin `feedback-admin.md`; Beamer `feedback-live-quiz.md`.

### Tests

- Vitest: Zählerlogik (Ja/Nein, n Plätze, Gleichstand), Code-Erzeugung/Hash, Einmaligkeit unter
  Nebenläufigkeit (zweimal derselbe Code → genau eine Zählung), Schema-Wächter fürs Wahlgeheimnis,
  Ergebnis vor Auszählung nicht abrufbar (auch Admin, Beamer-Link, Bild-Route), Verschlüsselungs-Rundlauf (Browser-Krypto in Vitest via WebCrypto), Zugriff (IDOR), Umfrage-Validierung
  je Antwortart, Export.
- e2e (Playwright): Wahl anlegen → Codes → zwei Stimmen per Handy-Viewport → Code zweimal → schließen →
  Auszählschlüssel laden → Ergebnis + Bild-Route 200; Umfrage bauen → Abgabe → Auswertung.

## Was dem Bauenden überlassen bleibt

- Genaue Tabellen- und Routennamen, Aufteilung der Komponenten.
- Ob Einstiegshost gleich mitkommt oder Folgeaufgabe wird.
- Optik der Ergebnisgrafik im Rahmen der Gestaltungsregeln.
- Anzahl Zettel je Druckseite.

## Umsetzung

Mit Agenten (Subagent-getrieben), **ein gemeinsamer PR** auf `claude/elegant-hopper-9e3kih`. Zunder:
Aufgabe(n) im Projekt IDA anlegen und mitführen.
