# Modul `abstimmen`

Geheime **Wahlen** mit Wahlcodes und anonyme **Umfragen** per Link. Entwurf und Entscheidungen:
`docs/superpowers/specs/2026-12-08-modul-abstimmen-design.md`; Zunder-Aufgabe `wdbq7j6a1ieht0hehbhw4h4s`.

- **Verwaltung (angemeldet, antd):** `(intern)/` — Wahlen anlegen, öffnen, schließen, auszählen; Umfragen bauen
  (Baukasten mit Live-Vorschau), teilen, auswerten, als `.xlsx` exportieren. Druck unter `(druck)/` (Zettel mit
  Wahlcodes, Aushang einer Umfrage). Zugang: `abstimmen-nutzer` oder `abstimmen-admin`; jede Wahl und Umfrage
  sehen nur Besitzer:in und Modul-Admins (`isModuleAdmin`), aufgelöst aus der Datenbank (`_lib/wahl/seite.ts`,
  `_lib/umfrage/seite.ts`), nie aus der URL.
- **Öffentlich, ohne Anmeldung, ohne antd:** `w` (Stimmzettel; Link `w#<code>` oder Code abtippen), `u/<geheimnis>`
  (Umfrage), `beamer/<geheimnis>` (Beteiligung, nach der Auszählung das Ergebnis), `ergebnis/<zeichen>`
  (öffentlicher Ergebnislink, standardmäßig aus). Alle vier stehen in `VERTRAULICHE_ANSICHTEN`
  (`core/registry.ts`): `no-store`, `noindex`, `no-referrer`. Der Code bzw. das Geheimnis im Pfad ist dort die
  einzige Berechtigung. Der Wahlcode steht im **Fragment** (`w/fragment.ts`): die Seite liest ihn, nimmt ihn
  sofort aus der Adresszeile und gibt ihn dem Server nur im Rumpf der Actions (`stimmzettelOeffnen`,
  `stimmeAbgeben`) — kein Request trägt ihn in Pfad oder Query. Alte Links `w/<code>` setzt `w/[code]` im Browser
  auf `w#<code>` um, ohne Datenbank.

Eigene SQLite-Datenbank (`_db/`), Migrationen in `_db/migrations`. Wörter: `docs/design/wortliste.md`,
Abschnitt „Abstimmen".

## Wahl: was die Zusage zusagt — und wo der Code das hält

Der Stimmzettel (`w/Stimmzettel.tsx`, Konstante `ZUSAGE`) sagt über dem Knopf:

> „Geheim — deine Stimme wird ohne Code, Name, Gerät und Uhrzeit gezählt."

**Wer eine der Stellen unten ändert, ändert eine Zusage an Wählende und muss den Satz mitändern — nicht
stillschweigend seine Bedeutung.**

| Zusage | Deckung |
|---|---|
| ohne Code | `stimmeAbgeben` (`_actions/wahl.ts`) markiert den Code in EINER Transaktion als verbraucht und legt die Chiffre unter einer Zufalls-ID in die Urne. `wahl_urne` hat genau `id`, `wahl_id`, `chiffre` — keinen Codebezug. `_db/geheimnis-schema.test.ts` nagelt die Spalten fest. |
| ohne Name | Der öffentliche Pfad hat keine Sitzung. Die App kennt keine Wählerliste; Codes tragen keine Namen. |
| ohne Gerät | Die IP dient nur der Ratenbegrenzung für Fehlversuche (`RateLimiter` aus `core/ratelimit`, im Prozessspeicher, Name `fehlversuche`); keine Tabelle hat eine Spalte für IP oder Gerät. Zugriffsprotokolle von Server oder Reverse Proxy nennen IP und Uhrzeit, aber keinen Code: er steht im Fragment und reist nur im Rumpf (nur ein alter Link `w/<code>` nennt ihn noch einmal, Restgrenzen). |
| ohne Uhrzeit | Urne, Stimmzettel und Codes haben keine Zeitspalte. Urne und Stimmzettel sind `WITHOUT ROWID` mit Zufallsschlüssel (`0001_wahlen.sql`); keine Spalte trägt Zeit oder Reihenfolge. Die Audit-Trigger der Abgabe schreiben anonym, ohne Objektbezug und mit dem Anlagetag der Wahl als Zeit (Vorbild `feedback`, Migration `0004_ehrlich_gesagt.sql`). Die Reihenfolge im Audit-Ausgang (`audit_outbox`, eine rowid-Tabelle) und die Übertragung ins zentrale Audit alle ~30 s zeigen aber, **dass** und ungefähr **wann** eine Abgabe geschah — ohne Code- oder Urnenbezug. |
| geheim — auch gegen Verwaltung und Betrieb, soweit sie **Datenbank und Sicherungen lesen** | Der **Browser der Wahlleitung** erzeugt beim Öffnen ein ECDH-P-256-Paar (`erzeugeAuszaehlschluessel`, `_lib/wahl/urne/krypto.ts`); an den Server geht nur der öffentliche Schlüssel (`wahlOeffnen`). Das Handy verschlüsselt den Stimmzettel selbst (HPKE-artig: ephemeres ECDH, HKDF-SHA-256, AES-256-GCM, Klartext immer 1024 Byte). Ohne den **Auszählschlüssel** ist jede Urnenzeile wertlos, auch in jedem Backup. Der Auszählschlüssel selbst erreicht den Server nie. Beim Auszählen schickt der Browser aber je Urnenzeile den abgeleiteten **Zettelschlüssel**, damit der Server jeden Zettel selbst öffnen und die Zählung prüfen kann (`Auszaehlen.tsx`, `auszaehlen`): diese Schlüssel laufen einmal durch den Server. Wer Server oder ausgelieferte Seite **verändern** kann, ist nicht abgedeckt (Restgrenzen). |
| Ergebnis erst nach Schluss | Vor „Ausgezählt" gibt es kein Ergebnis — für niemanden, auch nicht für Admins: Seite, Beamer, `ergebnis.png` und Ergebnislink antworten ohne Ergebnis bzw. 404 (`ergebnisFuer`, Tests in `_lib/wahl/abfragen.test.ts` und den Routen). Während „Offen" zählt nur die Beteiligung (verbrauchte Codes). |
| eine Stimme je Code | Bedingtes `UPDATE … WHERE verbraucht = 0` mit `changes = 1` in derselben Transaktion wie das Einlegen; zwei gleichzeitige Abgaben: genau eine gewinnt (`_actions/wahl.test.ts`, e2e `abstimmen.spec.ts`). |
| der Server zählt ehrlich | `auszaehlen` öffnet jeden Zettel selbst, prüft ihn gegen die Wahlart (`pruefeStimmzettel`) und zählt selbst (`zaehle`); ein Ergebnis aus dem Browser nimmt er nicht an. Anzahl der Zettel = verbrauchte Codes, sonst „Dieser Schlüssel passt nicht zu dieser Wahl". Danach werden die Chiffren gelöscht; die gemischten Klartext-Stimmzettel bleiben ohne Zuordnung als Nachweis. |

Codes: 12 Zeichen aus `ZUGANG_ALPHABET` (60 Bit), in der Datenbank nur als HMAC-SHA-256 (`hash`) und, solange
unverbraucht, AES-256-GCM-verschlüsselt (`lesbar`) für Nachdruck und Kopieren. Beim Verbrauch oder
Ungültigmachen fällt `lesbar` weg (Check-Constraint `wahl_codes_lesbar`).

Löschen (`wahlLoeschen`, `_lib/wahl/loeschen.ts`): nur im Entwurf und nach der Auszählung, nie solange eine Wahl
offen oder geschlossen und nicht ausgezählt ist — sonst ließe sich ein Ausgang vor dem Zählen verschwinden lassen.
Gelöscht wird in einer Transaktion alles, auch Ergebnis und Stimmzettel: das Modul ist kein Protokollarchiv, die
Rückfrage bietet vorher das Ergebnisbild an. `secure_delete` und ein WAL-Checkpoint danach überschreiben die
alten Seiten; Sicherungen von vorher behalten die Wahl. Die Zeile „gelöscht“ im Audit-Ausgang nennt die handelnde
Person, die Zeilen zu Codes und Stimmzetteln bleiben anonym.

## Umfrage: was die Zusage zusagt — und wo der Code das hält

Das Formular (`_ui/umfrage/Formular.tsx`, Konstante `ZUSAGE`) sagt über dem Knopf:

> „Anonym — kein Name, kein Gerät, keine Uhrzeit."

| Zusage | Deckung |
|---|---|
| kein Name | Kein Login, keine personalisierten Links: ein Geheimnis je Umfrage (`u/<geheimnis>`). `umfrage_antworten` hat genau `id`, `umfrage_id`, `antworten`, `tag`. |
| kein Gerät | Die IP ist nur Schlüssel der Ratenbegrenzung (`abgaben` in `_actions/umfrage.ts`, Schlüssel IP und Umfrage, im Prozessspeicher). Doppelabgaben hält nur ein Merker im Browser weich ab („Du hast schon teilgenommen"). Turnstile und Honigtopf wie beim Kummerkasten. |
| keine Uhrzeit | `tag` ist der Kalendertag (`JJJJ-MM-TT`, Suite-Zone), keine Uhrzeit; `WITHOUT ROWID` mit Zufallsschlüssel (`0002_umfragen.sql`). Der Audit-Trigger schreibt anonym mit Mitternacht des Tages. |
| *(nicht im Satz, aber verbindlich:)* Reihenfolge verrät nichts | Freitexte in Auswertung und Zeilen im Export stabil gemischt (`mischeStabil`, `_lib/mischen.ts`, Nachbau von `shuffleStable` aus `feedback`). |
| Auswertungen kippen nicht | Nach der ersten Antwort lehnt `umfrageSpeichern` Strukturänderungen ab (`strukturSignatur`); nur Texte, Pflicht und Reihenfolge bleiben änderbar. Der Weg zur geänderten Fassung ist „Duplizieren". |

## Ehrliche Restgrenzen

Diese Grenzen sind bekannt und gewollt hingenommen. Sie stehen hier, damit niemand mehr zusagt, als der Code hält.

- **Eine Datenbankkopie + Auszählschlüssel + Wissen, wer welchen Link bekam.** Wer alle drei hat, kann zuordnen.
  Die Moduldatenbank läuft im WAL-Modus: schon **eine einzige Kopie der Datenbankdateien (samt `-wal`) aus der
  laufenden Wahl** kann zu einer Abgabe die Seite mit dem eben verbrauchten Code und die mit der neuen Urnenzeile
  zusammen enthalten — auch nach einem Checkpoint, bis die Seiten überschrieben sind. Der Schlüssel öffnet die
  Zeile dann. Die Wahlleitung hält den Schlüssel deshalb wie eine versiegelte Urne. Gedruckte, zufällig verteilte
  Zettel schließen den dritten Teil aus; die Seite der Wahl sagt das unter „Codes ausgeben".
- **Bei der Auszählung ersetzt der Live-Blick den Auszählschlüssel.** Der Browser schickt je Zettel dessen
  Zettelschlüssel an den Server, damit der Server jeden Zettel selbst öffnet und die Zählung prüft. Wer eine
  Datenbankkopie aus der laufenden Wahl hat **und** bei der Auszählung live auf den Server sieht (Prozess,
  Anfrageprotokoll), kann Code ↔ Stimme zuordnen — **ohne** den Auszählschlüssel. Das ist eine bewusste Abwägung:
  Integrität gegen eine unehrliche Auszählung (der Server nimmt kein Ergebnis aus dem Browser an) vor Geheimnis
  gegen einen Betreiber, der bei der Auszählung live dabei ist. Der Entwurf sah es anders vor (Spec, „Abweichung
  2026-12-08").
- **Wer Server oder ausgelieferte Seite verändern kann, kann spätere Stimmzettel lesen.** Eine veränderte
  Stimmzettel-Seite verschlüsselt, wofür sie gebaut ist; wer in der Datenbank mitten in der Wahl den öffentlichen
  Schlüssel (`wahlen.oeffentlicher_schluessel`) gegen einen eigenen tauscht, liest alle danach abgegebenen Zettel.
  Ein Tausch fällt bei der Auszählung auf: „Dieser Schlüssel passt nicht zu dieser Wahl" oder ungültige Zettel.
- **Alte Links `/w/<code>` nennen den Code einmal im Zugriffsprotokoll.** Neue Links tragen ihn im Fragment, die
  Abgabe im Rumpf; nur wer einen alten Link (vor IDA-465 gedruckt) aufruft, hinterlässt eine GET-Zeile mit Code, IP
  und Zeit, bevor der Browser auf `/w#<code>` umsetzt. Wer solche Zettel nutzt, kürzt die Protokolle des Modulhosts.
- **Die Wahlleitung kann übrige Codes selbst abgeben.** Sie und jede Modul-Admin lesen jeden **unbenutzten** Code
  im Klartext (Codeliste, Zettel) und könnten vor dem Schließen damit abstimmen. Sichtbar ist das nur an der
  Beteiligung.
- **AES-GCM ist nicht schlüsselbindend (key-committing).** Ein eigens präparierter Stimmzettel kann unter zwei
  Schlüsseln zu zwei gültigen Zetteln aufgehen. Da der Browser der Wahlleitung je Zettel den Schlüssel schickt,
  könnten eine wählende Person und eine Wahlleitung, die zusammenarbeiten, nachträglich wählen, welche Fassung
  zählt. Ohne die präparierende Person geht das nicht; ein ehrlich verschlüsselter Zettel geht nur mit seinem
  eigenen Schlüssel auf.
- **Die Wahlleitung kann einen Zettel als unlesbar ausgeben.** Schickt ihr Browser für eine Urnenzeile einen
  falschen Schlüssel, zählt der Zettel als ungültig. Das ist sichtbar: das Ergebnis nennt „Ungültig" mit Zahl.
  Unterdrücken lässt sich ein Zettel so, fälschen nicht.
- **Beteiligung ist je Code sichtbar** — wie ein Wählerverzeichnis. Die Codeliste zeigt je Nummer „frei",
  „benutzt" oder „ungültig". Wer weiß, wer welche Nummer bekam, sieht, wer gewählt hat (nicht, was).
- **Kleine Gruppen machen Ergebnisse erschließbar.** Bei weniger als 3 Stimmen bzw. Antworten zeigen Ergebnis,
  Ergebnisbild-Teilen und Auswertung einen Hinweis (`WENIGE_STIMMEN`, `WENIGE_ANTWORTEN`); verhindert wird es nicht.
- **Der öffentliche Ergebnislink ist je Wahl fest.** Das Zeichen ist ein HMAC über die Wahl-ID
  (`ergebnisZeichen`). Der Schalter macht den Link tot und wieder lebendig, erzeugt aber keinen neuen: wer ihn
  einmal hatte, sieht das Ergebnis wieder, sobald der Schalter an ist.
- **Antworten tragen den Tag.** Wer weiß, wer an welchem Tag teilnahm, und eine Umfrage mit wenigen Antworten
  je Tag hat, kann im Export eingrenzen.
- **Die Ratenbegrenzung gilt nur für die Abgabe, je Prozess und flüchtig.** Ein Neustart setzt sie zurück; der
  Aufruf von `w/<code>` prüft ohne Begrenzung, ob es einen Code gibt. Gegen Code-Raten tragen vor allem die 60 Bit
  der Codes.

## `AUTH_SECRET` rotieren

Kein eigenes Env: alle Server-Geheimnisse des Moduls sind per HKDF aus `AUTH_SECRET` abgeleitet
(`_lib/geheimnis.ts`, Info `abstimmen/v1/<zweck>`). Wer `AUTH_SECRET` rotiert, …

- … macht **unverbrauchte Codes unlesbar** (`code-lesbar`) und **keinen Code mehr prüfbar** (`code-hash`): in
  einer offenen Wahl kann danach niemand mehr abstimmen, Nachdruck und Kopieren gehen nicht mehr. Die Seite der
  Wahl zeigt die freien Codes dann ohne Klartext mit einem Hinweis (`CODES_UNLESBAR`, `lesbareCodes`); schließen
  und auszählen geht weiter. Rotieren also nur, wenn keine Wahl offen ist.
- … **ändert den öffentlichen Ergebnislink** jeder Wahl (`ergebnis`); geteilte Links führen ins Leere.

Nicht betroffen: Auszählen (der Auszählschlüssel liegt bei der Wahlleitung, nicht auf dem Server), Beamer-Adressen
und Umfrage-Links (Zufallsgeheimnisse in der Datenbank).

## WebCrypto braucht einen sicheren Kontext

`crypto.subtle` gibt es nur über HTTPS (oder `localhost`). In Produktion ist das gegeben; über
`http://abstimmen.localtest.me` sperrt die Verwaltung „Wahl öffnen" und „Auszählen" mit einem Hinweis
(`OHNE_KRYPTO`), und der Stimmzettel kann nicht verschlüsseln. Das e2e (`e2e/abstimmen.spec.ts`) startet den
vollen Chromium mit `--unsafely-treat-insecure-origin-as-secure` für genau den Modulhost und prüft das, statt es
vorauszusetzen.

## Tests

- Vitest: Schema-Wächter fürs Wahlgeheimnis (`_db/geheimnis-schema.test.ts`), Verschlüsselungs-Rundlauf
  (`_lib/wahl/urne/krypto.test.ts`), Zählung, Codes, Einmaligkeit unter Nebenläufigkeit, IDOR, Antwortprüfung je
  Fragenart, Export.
- e2e `e2e/abstimmen.spec.ts`: Wahl mit drei Kandidierenden für einen Platz anlegen und öffnen (Schlüssel aus dem
  Dialog), zwei Stimmen im Telefonformat, derselbe Code auf einem zweiten Gerät, schließen, auszählen, Ergebnis
  und `ergebnis.png`; Umfrage bauen (Fokus nach der Artwahl, Falle 24), öffnen, am Telefon beantworten,
  Auswertung und Export.
