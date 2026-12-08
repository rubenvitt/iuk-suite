# Modul `abstimmen` Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ein neues Modul „Abstimmen" mit geheimen Wahlen (Wahlcodes, verschlüsselte Urne, Auszählung im Browser der Wahlleitung, Beamer, Ergebnisbild) und Umfragen (Baukasten, allgemeiner Link, Auswertung, Export).

**Architecture:** Eigenes Modul `src/app/m/abstimmen` mit eigener SQLite-DB. Fachlogik rein und testbar in `_lib/` (ohne `"use client"`, RSC-sicher, Falle 6), Server Actions in `_actions/`, Verwaltung unter `(intern)/` mit antd + `FullShell`, öffentliche Seiten (`w/`, `u/`, `beamer/`, `ergebnis/`) ohne antd mit eigenem CSS (`--ab-*`). Die Krypto der Urne ist WebCrypto (ECDH P-256 + HKDF-SHA-256 + AES-GCM) in **einem** Modul, das Browser und Node gleich nutzen.

**Tech Stack:** Next.js 16 (App Router, RSC), antd 6, Drizzle + better-sqlite3, zod 4, WebCrypto (`globalThis.crypto.subtle`), `next/og`, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-08-modul-abstimmen-design.md` — jede:r Ausführende liest den Entwurf mit. Zunder: IDA-463 (`wdbq7j6a1ieht0hehbhw4h4s`).

## Global Constraints

- Vor jeder Oberfläche `CLAUDE.md` (Fallen 1–25) und `docs/design/README.md` lesen; öffentliche Seiten nach `docs/design/feedback-oeffentliche-ansicht.md`, Verwaltung nach `feedback-admin.md`, Beamer nach `feedback-live-quiz.md`.
- Modulschlüssel `abstimmen`, Titel „Abstimmen", Host lokal `abstimmen.localtest.me`, `requiresAuth: false`, `requiredGroups: ["abstimmen-nutzer", "abstimmen-admin"]`, `adminGroups: ["abstimmen-admin"]`, `prodHosts: []`, `switcherGroupSources: ["access", "admin"]`, `shell: "full"`.
- Code, Routen, API-Pfade: Englisch-freundliche, aber deutsche Fachwörter wie im Repo üblich (Repo-Konvention schlägt Nutzervorliebe; bestehende Module benennen deutsch). Commit-Kopfzeilen: `feat(abstimmen): …` / `test(abstimmen): …`, Body mit `Zunder: https://zunder.rubeen.dev/#/aufgabe/wdbq7j6a1ieht0hehbhw4h4s` und den Attributionszeilen der Sitzung.
- Teilnehmenden-Ansprache „du". Wörter aus `docs/design/wortliste.md`.
- Kein `size` auf Bedienelementen (Falle 4), kein Rot als Primäraktion (Falle 3), keine `--ant-*` in eigenem Markup (Falle 2), Ikonen nur `Icons8Ikone` aus `core/ikonen` (Falle 7), Zeiten über `core/zeit` (nie Literal-Zeitzone).
- Wahlgeheimnis: Keine Spalte mit Zeitpunkt, IP, Gerät oder Codebezug an Urne/Stimmzetteln; Urnen-/Stimmzetteltabellen `WITHOUT ROWID` mit Zufalls-PK; Audit der Abgabe anonym (Vorbild `feedback/_db/migrations/0004_ehrlich_gesagt.sql`). Der private Auszählschlüssel erreicht **nie** den Server.
- Umfrage-Antworten: nur Kalendertag (`tag`, `JJJJ-MM-TT` in Suite-Zone), keine IP; IP nur in `RateLimiter` (Speicher).
- Server-Geheimnis: abgeleitet per HKDF aus `AUTH_SECRET` mit Label `abstimmen/v1/<zweck>` — kein neues Env.
- Tests: `pnpm typecheck` · `pnpm lint` · `pnpm vitest run` · `pnpm build` · `pnpm exec playwright test`. Vor erstem Vitest-Lauf in der Cloud `scripts/cloud-lfs.sh`.

## Review Focus

- Derselbe Wahlcode wird gleichzeitig zweimal abgeschickt (Doppeltipp, zwei Geräte) → genau eine Stimme, die zweite sieht „Dieser Code wurde schon benutzt" (Test in Task 3).
- Frist läuft ab, während jemand den Stimmzettel offen hat → Abgabe nach Fristende wird abgelehnt mit „Die Wahl ist beendet", Ergebnis bleibt bis Auszählung verborgen (Test in Task 3).
- Falscher oder beschädigter Auszählschlüssel wird geladen → klare Meldung „Dieser Schlüssel passt nicht zu dieser Wahl", nichts wird festgeschrieben (Test in Task 2 + 3).
- Code mit Kleinbuchstaben, Leerzeichen, Bindestrichen oder verwechselbaren Zeichen (O/0, I/1) abgetippt → wird erkannt (Test in Task 2).
- Umfrage-Fragen werden nach der ersten Antwort strukturell geändert → Server lehnt ab; nur Text bleibt änderbar (Test in Task 8).

---

### Task 1: Modul-Gerüst und Registrierung

**Files:**
- Modify: `src/core/registry.ts` (`MODULES`, `APP_BEREICHE`, `VERTRAULICHE_ANSICHTEN` mit `{ modul: "abstimmen", muster: /^\/m\/abstimmen\/(w|u|beamer|ergebnis)(\/|$)/ }`)
- Modify: `src/core/bootstrap.ts` (`MODULE_MIGRATIONS`), `Dockerfile` (COPY-Zeile nach `veranstaltungen`), `src/core/audit/types.ts` (`AUDIT_MODULES`), `src/core/audit/catalog.ts` (`AUDIT_TABLES.abstimmen`), `src/core/audit/coverage-manifest.json`, `src/core/favicon/zeichen.ts` (+ `app-icon.generiert.json` falls generiert — Generator-Skript laufen lassen statt Hand), `.env.example` (`SUITE_HOST_ABSTIMMEN`, Gruppen-Kommentar), `src/core/ikonen/katalog.ts` (ein Zeichen für Wahl/Urne, falls fehlt), `scripts/seed-lokal.ts` (`SEED_MODULE`)
- Create: `src/app/m/abstimmen/layout.tsx` (durchreichen), `(intern)/layout.tsx`, `(intern)/page.tsx` (Übersicht: zwei Listen „Wahlen", „Umfragen", leer mit Anlegen-Knöpfen), `_lib/host.ts` (`istAbstimmenHost`, `requireAbstimmenHost`), `_lib/zugang.ts`, `_lib/nav.ts` (`ABSTIMMEN_NAV`: Übersicht `/`, Wahlen `/wahlen`, Umfragen `/umfragen`), `_db/schema.ts`, `_db/client.ts`, `_db/drizzle.config.ts`, `_db/migrations/0000_*.sql` + `meta/_journal.json`, `_lib/testDb.ts`, `_lib/seedLokal.ts`, `_lib/geheimnis.ts`
- Test: `src/app/m/abstimmen/_lib/zugang.test.ts`, `_lib/geheimnis.test.ts`; bestehende `bootstrap.test.ts`, `registry.test.ts`, `scripts/seed-lokal.test.ts`, Audit-Coverage-Tests müssen grün bleiben.

**Interfaces:**
- Produces:
  - `getDb(): AbstimmenDb`, `type AbstimmenDb` (`_db/client.ts`); `testDb(): AbstimmenDb` (`_lib/testDb.ts`, In-Memory mit echten Migrationen).
  - `requireAbstimmenZugang(): Promise<Viewer>` (Seiten; redirect/notFound wie `veranstaltungen/_lib/zugang.ts`), `requireAbstimmenAktion(): Promise<Akteur>` (Actions; wirft `Error("Forbidden")`), `type Akteur = { sub: string; name: string | null; istAdmin: boolean }`, `darfVerwalten(akteur: Akteur, besitzerSub: string): boolean` (Besitzer:in oder `isModuleAdmin`).
  - `serverSchluessel(zweck: "code-hash" | "code-lesbar" | "geheimlink"): Promise<Uint8Array>` (`_lib/geheimnis.ts`, HKDF-SHA-256 aus `AUTH_SECRET`, Info `abstimmen/v1/<zweck>`, 32 Byte; wirft, wenn `AUTH_SECRET` fehlt).
  - `seedLokalAbstimmen(db: AbstimmenDb, jetzt?: number): Promise<string[]>` — anfangs leer (`[]`), Tasks 3 und 8 füllen.
- Schema in diesem Task: nur, was Task 3/8 nicht brauchen — lege **alle** Tabellen erst in den Tasks an, die sie nutzen; `0000` enthält nur die `audit_outbox`-Infrastruktur wie `feedback/_db/migrations/0002_audit_outbox.sql`.

- [ ] **Step 1:** Tests schreiben: `zugang.test.ts` — `darfVerwalten({sub:"a",istAdmin:false,name:null},"a") === true`, `…,"b") === false`, Admin mit fremdem Besitz `true`. `geheimnis.test.ts` — gleicher Zweck → gleiche Bytes, verschiedene Zwecke → verschiedene Bytes, Länge 32, fehlendes `AUTH_SECRET` → wirft.
- [ ] **Step 2:** `pnpm vitest run src/app/m/abstimmen` → FAIL (Module fehlen).
- [ ] **Step 3:** Dreieck + Registrierung + Gerüst umsetzen (Liste oben). Kommentar am Registry-Eintrag begründet `requiresAuth: false` (öffentliche Teilpfade `w/`, `u/`, `beamer/`, `ergebnis/`), Vorbild Kommentar bei `feedback`.
- [ ] **Step 4:** `pnpm vitest run src/app/m/abstimmen src/core scripts` → PASS; `pnpm typecheck` → Exit 0.
- [ ] **Step 5:** Commit `feat(abstimmen): Modul-Gerüst, Registrierung und Zugang`.

---

### Task 2: Wahl-Fachlogik und Urnen-Krypto (rein, ohne DB)

**Files:**
- Create: `src/app/m/abstimmen/_lib/wahl/art.ts`, `stimmzettel.ts`, `auszaehlung.ts`, `codes.ts`, `urne/krypto.ts`
- Test: je `*.test.ts` daneben

**Interfaces:**
- Produces:
  - `type WahlArt = "einzeln" | "auswahl"`; `wahlArt(kandidierende: number, plaetze: number): WahlArt` — `"einzeln"` (Ja/Nein/Enthaltung **je Person**) wenn `kandidierende <= plaetze`, sonst `"auswahl"`.
  - `type Stimmzettel = { art: "einzeln"; je: Record<string, "ja" | "nein" | "enthaltung"> } | { art: "auswahl"; gewaehlt: string[] } | { art: "auswahl"; enthaltung: true }` (Schlüssel = Kandidaten-IDs).
  - `pruefeStimmzettel(z: unknown, wahl: { art: WahlArt; kandidatenIds: string[]; plaetze: number }): Stimmzettel | null` — `einzeln`: genau ein Eintrag je Kandidat; `auswahl`: 1..`plaetze` verschiedene bekannte IDs oder Enthaltung.
  - `type Ergebnis = { abgegeben: number; enthaltungen: number; zeilen: { kandidatId: string; ja: number; nein: number; enthaltung: number; stimmen: number; gewaehlt: boolean }[]; gleichstand: boolean }`; `zaehle(zettel: Stimmzettel[], wahl): Ergebnis` — `einzeln`: gewählt ⇔ `ja > nein`; `auswahl`: absteigend nach `stimmen`, die ersten `plaetze` gewählt, `gleichstand = true` und an der Grenze **niemand** der Gleichplatzierten als gewählt markiert, wenn Platz `plaetze` und `plaetze+1` gleich viele Stimmen (> 0) haben.
  - `neuerWahlcode(): string` — 12 Zeichen aus `ZUGANG_ALPHABET` (`core/helferlink/code.ts`), Anzeige gruppiert `XXXX-XXXX-XXXX`; `normalisiereWahlcode(roh: string): string | null` (Großschreibung, Leer-/Bindestriche weg, `O→0`, `I/L→1`, Länge 12, nur Alphabet).
  - `hashWahlcode(code: string, schluessel: Uint8Array): string` (HMAC-SHA-256 hex über normalisierten Code); `verschliesseCode(code, schluessel): string` / `oeffneCode(chiffre, schluessel): string` (AES-256-GCM, base64url `iv.ct`).
  - `urne/krypto.ts` (kein `"use client"`, nur `globalThis.crypto.subtle`, läuft in Browser und Node):
    - `erzeugeAuszaehlschluessel(): Promise<{ oeffentlich: string; privat: string }>` — ECDH P-256; `oeffentlich` = raw base64url, `privat` = PKCS#8 base64url mit Präfix `ABST1.`.
    - `verschluesseleStimmzettel(z: Stimmzettel, oeffentlich: string, wahlId: string): Promise<string>` — Ephemeres ECDH-Paar, `deriveBits` → HKDF-SHA-256 (salt leer, info `abstimmen/urne/v1/<wahlId>`) → AES-GCM-256, iv 12 Byte; Klartext = JSON, **auf 1024 Byte aufgefüllt** (Länge verrät nichts); Format `v1.<epk>.<iv>.<ct>` base64url.
    - `zettelSchluessel(chiffre: string, privat: string, wahlId: string): Promise<string>` — leitet den AES-Schlüssel eines Zettels ab (raw base64url). `oeffneMitZettelSchluessel(chiffre: string, zettelSchluessel: string): Promise<Stimmzettel | null>` — entschlüsselt, Padding weg, JSON parsen; falsches Material → `null`.
    - `passtSchluessel(privat: string, oeffentlich: string): Promise<boolean>`.

- [ ] **Step 1: Tests schreiben**
  - `art.test.ts`: `wahlArt(1,1)==="einzeln"`, `wahlArt(2,2)==="einzeln"`, `wahlArt(3,2)==="auswahl"`.
  - `stimmzettel.test.ts`: zu viele Namen → `null`; doppelte ID → `null`; unbekannte ID → `null`; `einzeln` mit fehlender Person → `null`; Enthaltung gültig.
  - `auszaehlung.test.ts`: Ja 3/Nein 3 → nicht gewählt; Auswahl A5 B5 C2 bei 1 Platz → `gleichstand: true`, niemand gewählt; A5 B4 C4 bei 1 Platz → A gewählt, kein Gleichstand; Enthaltungen gezählt.
  - `codes.test.ts`: `normalisiereWahlcode("k7qm 3xrp-9tdo")` = normalisierte Form mit `0`; 1000 Codes eindeutig; `oeffneCode(verschliesseCode(c,k),k)===c`; anderer Schlüssel → wirft.
  - `krypto.test.ts`: Rundlauf `verschluesseleStimmzettel` → `zettelSchluessel` → `oeffneMitZettelSchluessel` liefert den Zettel; alle Chiffren gleich lang unabhängig von der Zahl gewählter Namen; anderer privater Schlüssel → `null`; andere `wahlId` → `null`; `passtSchluessel` true/false.
- [ ] **Step 2:** `pnpm vitest run src/app/m/abstimmen/_lib/wahl` → FAIL.
- [ ] **Step 3:** Implementieren wie in Interfaces.
- [ ] **Step 4:** Tests → PASS.
- [ ] **Step 5:** Commit `feat(abstimmen): Wahllogik, Wahlcodes und verschlüsselte Stimmzettel`.

---

### Task 3: Wahl-Datenbank und Server-Aktionen

**Files:**
- Modify: `_db/schema.ts`; Create: `_db/migrations/0001_wahlen.sql` (generiert, dann von Hand: `WITHOUT ROWID` + Audit-Trigger), `_lib/wahl/abfragen.ts`, `_actions/wahl.ts` (`"use server"`), `_lib/wahl/zustand.ts`
- Modify: `src/core/audit/catalog.ts` (Tabellen eintragen), `_lib/seedLokal.ts` (eine offene Demo-Wahl mit 3 Kandidierenden, 10 Codes; eine ausgezählte)
- Test: `_lib/wahl/abfragen.test.ts`, `_actions/wahl.test.ts`, `_db/geheimnis-schema.test.ts`

**Tabellen:**
- `wahlen`: `id` text PK (randomId), `besitzer_sub`, `titel`, `beschreibung`, `plaetze` int, `reihenfolge` (`"alphabetisch"|"eingabe"`), `status` (`"entwurf"|"offen"|"geschlossen"|"ausgezaehlt"`), `frist` int ms nullable, `oeffentlicher_schluessel` text nullable, `beamer_geheimnis` text (24 Zeichen), `ergebnis_oeffentlich` int bool, `erstellt` int ms.
- `wahl_kandidaten`: `id` text PK, `wahl_id` FK cascade, `name`, `zusatz` nullable, `position` int.
- `wahl_codes`: `wahl_id` FK, `hash` text UNIQUE, `lesbar` text nullable (verschlüsselt; `NULL` nach Verbrauch), `verbraucht` int 0/1, `ungueltig` int 0/1, `nummer` int (laufend je Wahl, für Druck/Liste). **Kein** Zeitstempel.
- `wahl_urne` **WITHOUT ROWID**: `id` text PK (randomId), `wahl_id`, `chiffre` text. Nichts sonst.
- `wahl_stimmzettel` **WITHOUT ROWID**: `id` text PK (randomId), `wahl_id`, `inhalt` text (JSON `Stimmzettel`). Erst nach Auszählung befüllt.
- `wahl_ergebnis`: `wahl_id` PK, `inhalt` text (JSON `Ergebnis`), `ausgezaehlt_am` int ms.
- Audit: `wahl_codes`, `wahl_urne`, `wahl_stimmzettel` `mode: "anonymous"` mit Triggern ohne Akteur/Ref/Korrelation und Zeit = **Tagesbeginn** der Wahlerstellung (aus `wahlen.erstellt`), sonst `audited`.

**Interfaces:**
- Consumes: Task 1 (`getDb`, `testDb`, `requireAbstimmenAktion`, `darfVerwalten`, `serverSchluessel`), Task 2 (alles).
- Produces (`_actions/wahl.ts`, alle `Promise<ActionErgebnis<T>>` mit `type ActionErgebnis<T> = { ok: true; daten: T } | { ok: false; fehler: string }` aus `_lib/ergebnis.ts`):
  - `wahlAnlegen(eingabe: { titel; beschreibung?; plaetze; reihenfolge; kandidaten: { name; zusatz? }[]; frist?: number | null })` → `{ id }`
  - `wahlBearbeiten(id, eingabe)` (nur `entwurf`)
  - `wahlOeffnen(id, oeffentlich: string, anzahlCodes: number)` (nur `entwurf`, ≥ 1 Kandidat, 1..500 Codes) → `{ ok }`
  - `codesNachlegen(id, anzahl)`; `codeUngueltig(id, nummer)` (nur unverbraucht)
  - `wahlSchliessen(id)`
  - `stimmeAbgeben(code: string, chiffre: string)` — **öffentlich**, kein Login; Reihenfolge: Länge/Form prüfen (Chiffre-Länge exakt wie Task 2), `RateLimiter` Fehlversuche je IP (10/10 min) → Code normalisieren, Hash → in **einer** Transaktion: Wahl `offen` und Frist nicht vorbei, `UPDATE wahl_codes SET verbraucht=1, lesbar=NULL WHERE hash=? AND verbraucht=0 AND ungueltig=0` (changes = 1 sonst Fehler), `INSERT wahl_urne`. In `withAuditContext({ actor: { kind: "anonymous" } }, …)`. Fehlertexte: „Diesen Code kennen wir nicht.", „Dieser Code wurde schon benutzt.", „Die Wahl hat noch nicht begonnen.", „Die Wahl ist beendet."
  - `urneLaden(id)` → `{ id: string; chiffre: string }[]` (nur Verwaltende, nur `geschlossen`)
  - `auszaehlen(id, zettel: { urneId: string; zettelSchluessel: string }[])` — nur `geschlossen`; prüft: Anzahl = Urne = verbrauchte Codes, jede `urneId` genau einmal, jeder Zettel entschlüsselt mit `oeffneMitZettelSchluessel` und gültig nach `pruefeStimmzettel`; dann in einer Transaktion: `wahl_stimmzettel` einfügen (Zufalls-IDs), `wahl_urne` löschen, `wahl_ergebnis` = `zaehle(...)`, Status `ausgezaehlt`. Fehler: „Dieser Schlüssel passt nicht zu dieser Wahl."
- Produces (`_lib/wahl/abfragen.ts`, server-only):
  - `wahlFuerCode(db, code): { wahlId; titel; beschreibung; art: WahlArt; plaetze; kandidaten: { id; name; zusatz }[] (Anzeige-Reihenfolge); oeffentlicherSchluessel: string | null; status: Status; codeStatus: "frei" | "benutzt" | "unbekannt" | "ungueltig" } | null`
  - `ladeWahl(db, id)`, `wahlenFuer(db, akteur)`, `beteiligung(db, id): { abgegeben: number; ausgegeben: number }`, `urneFuerAuszaehlung(db, id): { id: string; chiffre: string }[]`, `lesbareCodes(db, id): { nummer; code; verbraucht; ungueltig }[]`, `wahlPerBeamer(db, geheimnis)`, `ergebnisFuer(db, id): Ergebnis | null` (nur bei `ausgezaehlt`).
  - `effektiverStatus(wahl, jetzt): Status` in `_lib/wahl/zustand.ts` — `offen` mit abgelaufener `frist` gilt als `geschlossen` (wird beim nächsten Schreibzugriff persistiert).

- [ ] **Step 1: Tests schreiben**
  - `geheimnis-schema.test.ts`: per `PRAGMA table_info` — `wahl_urne` Spalten genau `id, wahl_id, chiffre`; `wahl_stimmzettel` genau `id, wahl_id, inhalt`; `wahl_codes` ohne Spalte mit `zeit|am|ip|erstellt`; `SELECT sql FROM sqlite_master` für Urne/Stimmzettel enthält `WITHOUT ROWID`.
  - `wahl.test.ts`: Rundlauf anlegen → öffnen (Schlüsselpaar aus Task 2) → 3 Stimmen → schließen → `auszaehlen` → `ergebnisFuer` stimmt; `ergebnisFuer` vor Auszählung `null`; zweimal derselbe Code (zwei `stimmeAbgeben` per `Promise.all`) → eine Urne-Zeile; Frist in der Vergangenheit → „Die Wahl ist beendet."; Auszählung mit Zettelschlüsseln eines fremden privaten Schlüssels → Fehler und Status bleibt `geschlossen`; Auszählung mit einem fehlenden Zettel → Fehler; fremde:r Nutzer:in ohne Admin → `Forbidden`; `lesbareCodes` nach Verbrauch ohne Klartext für verbrauchte; Audit-Outbox nach Abgabe enthält keine Zeile mit Akteur ≠ anonym.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** Schema, Migration (`pnpm exec drizzle-kit generate --config=src/app/m/abstimmen/_db/drizzle.config.ts`, dann `WITHOUT ROWID` und Trigger von Hand), Abfragen, Actions, Seed.
- [ ] **Step 4:** `pnpm vitest run src/app/m/abstimmen src/core/audit scripts` → PASS.
- [ ] **Step 5:** Commit `feat(abstimmen): Wahlen speichern, Stimmen abgeben, verschlüsselt auszählen`.

---

### Task 4: Wahl-Verwaltung (antd)

**Files:**
- Create: `(intern)/wahlen/page.tsx` (Liste), `(intern)/wahlen/neu/page.tsx`, `(intern)/wahlen/[wahlId]/page.tsx` (Zustandsseite: Entwurf bearbeiten | Offen: Beteiligung, Codes, Beamer-Link, Schließen | Geschlossen: Auszählen | Ausgezählt: Ergebnis), `(intern)/wahlen/[wahlId]/layout.tsx` (Zugriff + `notFound()` oberhalb jeder `loading.tsx`, Falle 23), `_ui/wahl/WahlFormular.tsx`, `_ui/wahl/OeffnenDialog.tsx`, `_ui/wahl/CodeListe.tsx`, `_ui/wahl/Auszaehlen.tsx`, `_ui/wahl/Beteiligung.tsx`, `(druck)/wahlen/[wahlId]/zettel/page.tsx` + `druck.css`
- Test: `_ui/wahl/*.test.tsx` mit `src/app/m/qr/_lib/test-dom.tsx`

**Interfaces:**
- Consumes: Task 3 Actions/Abfragen, Task 2 `erzeugeAuszaehlschluessel`, `zettelSchluessel`, `passtSchluessel`.
- Verhalten, das festgelegt ist:
  - `OeffnenDialog` (Client): erzeugt Schlüsselpaar im Browser; zeigt Auszählschlüssel mit „Als Datei sichern" (`auszaehlschluessel-<titel-slug>.txt`) und „Drucken" (QR + Klartext); Knopf „Wahl öffnen" erst aktiv nach Häkchen „Ich habe den Auszählschlüssel gesichert. Ohne ihn lässt sich die Wahl nicht auszählen."; sendet **nur** `oeffentlich`.
  - `CodeListe`: Zeile je Code mit Nummer, Link `https://<host>/w/<CODE>` (Host über `resolveHost`), Knopf „Kopieren"; „ausgegeben"-Häkchen nur in `localStorage` (`abstimmen:ausgegeben:<wahlId>`); Knopf „Ungültig machen" je unverbrauchtem Code; „Weitere Codes erzeugen".
  - Druck-Zettel: eigene Route, A4, 8 Karten je Seite mit Schnittlinien; je Karte Wahltitel, QR (`qrSvg`), Code gruppiert, Satz „Diese Karte gilt für eine Stimme." (Falle 18 beachten).
  - `Auszaehlen` (Client): Schlüssel per Datei oder Einfügen; `passtSchluessel` prüfen; lädt die Urne über `urneLaden(id)` (Task 3), berechnet je Zettel `zettelSchluessel`, mischt die Liste, ruft `auszaehlen`. Fortschrittsanzeige.
  - Beteiligung live: `router.refresh()` alle 5 s solange `offen` (Vorbild `feedback/_ui/Aktualisierer.tsx`).
- [ ] **Step 1:** Tests: `OeffnenDialog` — Knopf deaktiviert ohne Häkchen; gesendete Action-Argumente enthalten keinen String mit Präfix `ABST1.`. `Auszaehlen` — falscher Schlüssel zeigt „Dieser Schlüssel passt nicht zu dieser Wahl." ohne Action-Aufruf. `CodeListe` — Kopieren schreibt den vollen Link in die Zwischenablage (gemockt).
- [ ] **Step 2:** FAIL → **Step 3:** Implementieren → **Step 4:** `pnpm vitest run src/app/m/abstimmen` PASS, `pnpm typecheck` 0.
- [ ] **Step 5:** Commit `feat(abstimmen): Wahlen verwalten, Codes ausgeben, im Browser auszählen`.

---

### Task 5: Öffentliche Stimmabgabe

**Files:**
- Create: `w/layout.tsx` (ohne Shell/antd, importiert `_ui/oeffentlich.css` mit `--ab-*`, hell/dunkel über `:root[data-theme=…]`), `w/page.tsx` (Codefeld), `w/[code]/page.tsx`, `w/[code]/Stimmzettel.tsx` (Client), `w/stimmzettel.module.css`, `_ui/oeffentlich.css`
- Test: `w/[code]/Stimmzettel.test.tsx`, `w/layout.test.tsx` (Routenbudget wie `feedback/f/layout.test.tsx`)

**Interfaces:**
- Consumes: Task 3 `stimmeAbgeben`, `wahlFuerCode`, Task 2 `verschluesseleStimmzettel`.
- Verhalten: ein Bildschirm; `einzeln`: je Person drei große Tippflächen Ja/Nein/Enthaltung; `auswahl`: Namen als Tippflächen mit Zähler „noch N von P", Feld „Enthaltung"; Knopf „Stimme abgeben" → Bestätigungsblatt „Deine Stimme: … — abgeben?" mit „Ja, abgeben" / „Ändern" → Verschlüsseln im Browser → Action → Schlussbild „Deine Stimme ist gezählt." Zusage-Satz über dem Knopf exakt: „Geheim — deine Stimme wird ohne Code, Name, Gerät und Uhrzeit gezählt." Fehlerzustände mit den Texten aus Task 3. Tippflächen ≥ 56 px. Kein Zurück nach Abgabe (Ersetzen des History-Eintrags).
- [ ] **Step 1:** Tests: Knopf deaktiviert ohne Auswahl; bei P=2 dritter Name nicht wählbar; Bestätigung zeigt gewählte Namen; Action bekommt eine Chiffre (Präfix `v1.`) und nie Klartext-Namen; Fehlermeldung „Dieser Code wurde schon benutzt." erscheint.
- [ ] **Step 2–4:** FAIL → Implementieren → PASS.
- [ ] **Step 5:** Commit `feat(abstimmen): Stimme per QR-Code oder Link abgeben`.

---

### Task 6: Beamer, Ergebnisansicht und Ergebnisbild

**Files:**
- Create: `beamer/[geheimnis]/page.tsx`, `beamer/[geheimnis]/Beamer.tsx` (Client), `beamer/[geheimnis]/stand/route.ts` (GET JSON), `beamer/beamer.module.css`, `ergebnis/[geheimnis]/page.tsx` (öffentlich, nur wenn `ergebnis_oeffentlich` und `ausgezaehlt`, sonst 404), `_lib/wahl/bild.tsx` (`ImageResponse`), `(intern)/wahlen/[wahlId]/ergebnis.png/route.ts`, `ergebnis/[geheimnis]/bild.png/route.ts`, `_ui/wahl/ErgebnisKarte.tsx` (gemeinsame Darstellung ohne antd), `_ui/wahl/Teilen.tsx` (Client)
- Modify: `src/core/registry.ts` `VERTRAULICHE_ANSICHTEN` deckt `beamer`/`ergebnis` schon ab (Task 1) — prüfen.
- Test: `stand/route.test.ts`, `_lib/wahl/bild.test.tsx`, `ergebnis.png/route.test.ts`

**Interfaces:**
- Consumes: Task 3 `wahlPerBeamer`, `beteiligung`, `ergebnisFuer`.
- Produces: `zeichneErgebnisbild(wahl, ergebnis, format: "hoch" | "quer"): Promise<Response>` — `hoch` 1080×1350, `quer` 1200×630; Inhalt: Titel, Balken je Person (Gewählte hervorgehoben, Gleichstand-Hinweis „Gleichstand — Stichwahl nötig"), Beteiligung „N von M", Enthaltungen, Fußzeile Suite-Name. Fest hell (wie `core/vorschau/bild.tsx`).
- Beamer: `stand` liefert `{ status, abgegeben, ausgegeben, ergebnis?: Ergebnis }` — `ergebnis` nur bei `ausgezaehlt`; Client pollt alle 3 s; „Offen": großer Ring „12 von 20"; „Ausgezählt": Enthüllung mit Balken, die einwachsen (`prefers-reduced-motion` respektieren). `notFound()` ohne `loading.tsx` (Falle 23).
- `Teilen`: „Bild herunterladen" und „Teilen" (`navigator.canShare({ files })` → `navigator.share`, sonst Download). Hinweis bei `abgegeben < 3`: „Bei so wenigen Stimmen lässt sich erahnen, wer wie gewählt hat."
- [ ] **Step 1:** Tests: `stand` vor Auszählung ohne `ergebnis`-Schlüssel; falsches Geheimnis → 404; `ergebnis.png` vor Auszählung → 404, danach 200 `image/png`; fremde Person → 404.
- [ ] **Step 2–4:** FAIL → Implementieren → PASS.
- [ ] **Step 5:** Commit `feat(abstimmen): Beamer, Ergebnis und teilbares Ergebnisbild`.

---

### Task 7: Umfrage-Fachlogik (rein)

**Files:**
- Create: `_lib/umfrage/fragen.ts`, `_lib/umfrage/antworten.ts`, `_lib/umfrage/auswertung.ts`, `_lib/mischen.ts`
- Test: je `*.test.ts`

**Interfaces:**
- Produces:
  - `type FrageArt = "einfach" | "mehrfach" | "liste" | "janein" | "skala" | "kurztext" | "langtext" | "zahl" | "datum" | "abschnitt"`.
  - `type Frage = { id: string; art: FrageArt; titel: string; hilfe?: string; pflicht: boolean; optionen?: { id: string; text: string }[]; sonstiges?: boolean; min?: number; max?: number; skala?: { bis: 5 | 10; links?: string; rechts?: string } }` und zod-Schema `frageSchema`, `fragenSchema` (max 100 Fragen, max 50 Optionen, Texte ≤ 500).
  - `strukturSignatur(fragen: Frage[]): string` — Hash über `id`, `art`, Options-IDs, `skala.bis`, `min`, `max`, `sonstiges` (nicht über Texte).
  - `type Antwortwert = string | string[] | number | boolean | { option: string; sonstiges?: string } | null`; `pruefeAntworten(fragen: Frage[], roh: unknown): { ok: true; antworten: Record<string, Antwortwert> } | { ok: false; fehler: Record<string, string> }` — Pflicht, Typ, Option bekannt, `mehrfach` min/max Anzahl, `zahl` min/max, `datum` `JJJJ-MM-TT`, Texte ≤ 2000 (kurz ≤ 200); `abschnitt` ohne Antwort; unbekannte Schlüssel verworfen.
  - `werteAus(fragen: Frage[], antworten: Record<string, Antwortwert>[]): Auswertung[]` mit `type Auswertung = { frageId; art; anzahl: number } & ({ verteilung: { label: string; anzahl: number }[]; mittel?: number } | { texte: string[] } | { min: number; median: number; max: number })`; Freitexte über `mischeStabil`.
  - `mischeStabil<T>(liste: T[], schluessel: (t: T) => string): T[]` (FNV-1a wie `feedback/_lib/aggregation.ts` `shuffleStable`; Modul-Interna nicht importieren, nachbauen).
- [ ] **Step 1: Tests** — Pflichtfrage leer → Fehler nur bei dieser ID; `mehrfach` max 2 mit 3 → Fehler; unbekannte Option → Fehler; „Sonstiges" mit Text gültig; `strukturSignatur` gleich bei Textänderung, anders bei neuer Option; Skala-Mittel 1,2,3 → 2; Freitext-Reihenfolge unabhängig von Eingangsreihenfolge.
- [ ] **Step 2–4:** FAIL → Implementieren → PASS.
- [ ] **Step 5:** Commit `feat(abstimmen): Fragearten, Antwortprüfung und Auswertung`.

---

### Task 8: Umfrage-Datenbank und Server-Aktionen

**Files:**
- Modify: `_db/schema.ts`; Create: `_db/migrations/0002_umfragen.sql`, `_lib/umfrage/abfragen.ts`, `_actions/umfrage.ts`
- Modify: `audit/catalog.ts`, `_lib/seedLokal.ts` (eine offene Demo-Umfrage mit jeder Frageart und ~12 Antworten), `src/core/turnstile/aktionen.ts` (`umfrage`)
- Test: `_actions/umfrage.test.ts`

**Tabellen:**
- `umfragen`: `id` PK, `besitzer_sub`, `titel`, `einleitung`, `abschluss`, `fragen` text (JSON `Frage[]`), `geheimnis` text (24 Zeichen, URL), `status` (`"entwurf"|"offen"|"geschlossen"`), `frist` nullable, `erstellt`.
- `umfrage_antworten` **WITHOUT ROWID**: `id` text PK random, `umfrage_id` FK cascade, `antworten` text JSON, `tag` text `JJJJ-MM-TT`. Audit `anonymous` (Zeit = `tag`).

**Interfaces:**
- Consumes: Task 1, Task 7.
- Produces (`_actions/umfrage.ts`): `umfrageAnlegen({ titel })` → `{ id }` (Entwurf mit einer leeren Einfachauswahl-Frage); `umfrageSpeichern(id, { titel; einleitung; abschluss; fragen: Frage[]; frist? })` — wenn Antworten existieren und `strukturSignatur` sich ändert → „Diese Umfrage hat schon Antworten. Ändern kannst du nur noch Texte — für mehr dupliziere sie."; `umfrageOeffnen`, `umfrageSchliessen`, `umfrageDuplizieren(id)` → `{ id }` (neues Geheimnis, Entwurf, ohne Antworten), `umfrageLoeschen(id)`; `antwortAbgeben(geheimnis, formular: FormData)` — öffentlich: `RateLimiter` je `ip|umfrage` (30/10 min), Honigtopf `webseite` (gefüllt → Schein-`ok`), `pruefeTurnstile(…, TURNSTILE_AKTIONEN.umfrage)`, Status/Frist, `pruefeAntworten`, Insert mit `tag` aus `core/zeit`; Kontext `anonymous`.
- `abfragen.ts`: `umfragenFuer(db, akteur)`, `ladeUmfrage(db, id)`, `umfragePerGeheimnis(db, geheimnis)`, `antwortenVon(db, id): Record<string, Antwortwert>[]`, `antwortZahl(db, id)`.
- [ ] **Step 1: Tests** — Rundlauf; strukturelle Änderung nach Antwort abgelehnt, Textänderung erlaubt; Abgabe auf geschlossene Umfrage → „Diese Umfrage ist beendet."; Honigtopf gefüllt → `ok` aber keine Zeile; Schema-Test: `umfrage_antworten` Spalten genau `id, umfrage_id, antworten, tag`, `WITHOUT ROWID`.
- [ ] **Step 2–4:** FAIL → Implementieren → PASS.
- [ ] **Step 5:** Commit `feat(abstimmen): Umfragen speichern und Antworten annehmen`.

---

### Task 9: Umfrage-Baukasten (antd)

**Files:**
- Create: `(intern)/umfragen/page.tsx`, `(intern)/umfragen/[umfrageId]/layout.tsx` (Zugriff, Falle 23), `(intern)/umfragen/[umfrageId]/page.tsx`, `_ui/umfrage/Baukasten.tsx`, `_ui/umfrage/FrageKarte.tsx`, `_ui/umfrage/ArtWahl.tsx`, `_ui/umfrage/Vorschau.tsx`
- Test: `_ui/umfrage/Baukasten.test.tsx`

**Interfaces:**
- Consumes: Task 7 Typen, Task 8 Actions; öffentliche Fragedarstellung `_ui/umfrage/Formular.tsx` aus Task 10 für die Vorschau — **Task 10 vor Task 9 ausführen** oder `Formular` hier anlegen und in Task 10 nur einbinden (Ausführende entscheiden; nur eine Komponente).
- Verhalten: Kopf mit Titel/Einleitung/Abschluss; Fragen als Karten; „Frage hinzufügen" öffnet `ArtWahl` (Kacheln je Art mit Icons8-Zeichen und einem Satz); je Karte: Titel, Hilfe, Pflicht-Schalter, Optionen (Enter fügt nächste Option an, `core/formular/enter.ts` prüfen), Art wechseln (solange keine Antworten), Duplizieren, Löschen, „nach oben"/„nach unten" plus Ziehen (Falle 11 für e2e); Autospeichern mit 800 ms Ruhe und Status „Gespeichert"; rechts `Vorschau` (ab `lg`), darunter umschaltbar auf schmalen Schirmen. Kopfleiste: Status, „Öffnen"/„Schließen", „Teilen" (Link kopieren, QR anzeigen, Aushang drucken), „Duplizieren".
- [ ] **Step 1: Tests** — Frage hinzufügen fügt Karte an; Enter in letzter Option legt neue an; „nach oben" vertauscht; Art-Wechsel bei vorhandenen Antworten deaktiviert mit Hinweis.
- [ ] **Step 2–4:** FAIL → Implementieren → PASS.
- [ ] **Step 5:** Commit `feat(abstimmen): Umfrage-Baukasten mit Live-Vorschau`.

---

### Task 10: Öffentliche Umfrage

**Files:**
- Create: `u/layout.tsx` (ohne antd, `_ui/oeffentlich.css`), `u/[geheimnis]/page.tsx`, `_ui/umfrage/Formular.tsx` (Client, ohne antd, auch für die Vorschau), `u/umfrage.module.css`, `u/[geheimnis]/qr.png/route.ts`, `(druck)/umfragen/[umfrageId]/aushang/page.tsx`
- Test: `_ui/umfrage/Formular.test.tsx`, `u/layout.test.tsx` (Budget)

**Interfaces:**
- Consumes: Task 7 `pruefeAntworten` (auch clientseitig für Sofortprüfung), Task 8 `antwortAbgeben`, `core/turnstile/Turnstile`, `core/qr`.
- Props `Formular({ fragen, einleitung, abschluss, vorschau?: boolean, geheimnis?: string, siteKey?: string | null })` — `vorschau` sendet nicht.
- Verhalten: eine Seite, Fragen untereinander; Einfachauswahl/Ja-Nein als große Tippflächen, Auswahlliste natives `<select>`, Skala als Reihe von Tippflächen mit Endbeschriftungen, Datum natives `<input type=date>`; Pflicht mit „Pflicht" gekennzeichnet; beim Absenden Fehler an den Fragen und Sprung/Fokus zur ersten Lücke; danach Abschlusstext. Merker `localStorage["abstimmen:teilgenommen:<geheimnis>"]` → beim nächsten Besuch Hinweis „Du hast schon teilgenommen." mit „Trotzdem noch einmal antworten". Honigtopf-Feld `webseite`.
- [ ] **Step 1: Tests** — Absenden ohne Pflicht zeigt Fehler und fokussiert erste Lücke; `vorschau` ruft keine Action; Merker führt zum Hinweis.
- [ ] **Step 2–4:** FAIL → Implementieren → PASS.
- [ ] **Step 5:** Commit `feat(abstimmen): Umfrage per Link und QR-Code beantworten`.

---

### Task 11: Umfrage-Auswertung und Export

**Files:**
- Create: `(intern)/umfragen/[umfrageId]/auswertung/page.tsx`, `_ui/umfrage/Auswertung.tsx`, `(intern)/umfragen/[umfrageId]/export.xlsx/route.ts`
- Test: `export.xlsx/route.test.ts` (lesen nur über `core/export/test-mappe.ts`, Falle 19), `auswertung/page.test.tsx`

**Interfaces:**
- Consumes: Task 7 `werteAus`, Task 8 `antwortenVon`, `core/charts/BarChart`, `core/export/server` `xlsxAntwort` + `blatt`, `auditDelivery`.
- Verhalten: Kopf „N Antworten"; Hinweis bei N < 3 wie bei der Wahl; je Frage Karte: Balken (Auswahl, Ja/Nein, Skala mit Mittel), Freitextliste gemischt, Zahl Min/Median/Max, Datum als Verteilung je Tag. Export: Blatt „Antworten", eine Zeile je Antwort in `mischeStabil`-Reihenfolge, Spalten = Fragen (Mehrfachauswahl als „A; B"), Spalte „Tag"; Dateiname `datierterDateiname("umfrage-<slug>", jetzt)`.
- [ ] **Step 1: Tests** — Export enthält N Zeilen + Kopf, Spaltenreihenfolge = Fragen; fremde Person → 404; Auswertung zeigt Mittel bei Skala.
- [ ] **Step 2–4:** FAIL → Implementieren → PASS.
- [ ] **Step 5:** Commit `feat(abstimmen): Umfragen auswerten und exportieren`.

---

### Task 12: Abschluss — Doku, Release Note, e2e

**Files:**
- Create: `src/app/m/abstimmen/README.md` (Tabelle „Zusage ↔ Deckung" für Wahl und Umfrage inkl. ehrlicher Restgrenze aus dem Entwurf; Hinweis: `AUTH_SECRET` rotieren macht unverbrauchte Codes unlesbar), `src/app/m/portal/_lib/neuigkeiten/notizen/abstimmen/2026-12-08-wahlen-und-umfragen.ts` + Zeile in `register.ts`, `e2e/abstimmen.spec.ts`, Eintrag in `e2e/gruppen.json`
- Modify: `docs/design/wortliste.md` (Wahl, Wahlcode, Auszählschlüssel, Stimme abgeben, Umfrage im Modul Abstimmen vs. „Umfrage starten" im Dienstabend), `.env.example` (falls Turnstile-Host)
- Test: `register.test.ts` (bestehend), e2e

- [ ] **Step 1:** e2e schreiben (Ports aus `./fixtures`, `klickeWennRuhig`, `warteAufGestreamteInhalte`, `cloudTauglich`): Wahl mit 3 Kandidierenden für 1 Platz anlegen → öffnen (Schlüssel im Test aus dem Dialog lesen) → zwei Codes im Handy-Viewport (`iPhone 13`) abstimmen → dritter Versuch mit benutztem Code zeigt Meldung → schließen → Schlüssel einfügen → auszählen → Ergebnis sichtbar, `ergebnis.png` 200. Umfrage: anlegen, Einfachauswahl + Pflicht-Text, öffnen, beantworten, Auswertung zeigt 1 Antwort.
- [ ] **Step 2:** Release Note (ein Absatz, Du-Form, Wege mit Bildschirmwörtern, ohne Markdown), README, Wortliste.
- [ ] **Step 3:** Volle Prüfung: `pnpm typecheck` 0 · `pnpm lint` 0 (inkl. `pnpm anker:neu`) · `pnpm vitest run` grün · `pnpm build` 0 · `pnpm exec playwright test e2e/abstimmen.spec.ts` grün.
- [ ] **Step 4:** Commit `docs(abstimmen): README, Wortliste, Neuigkeit und e2e`.
