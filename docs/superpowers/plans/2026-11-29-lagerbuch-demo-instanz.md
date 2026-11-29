# Lagerbuch-Demo-Instanz Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Aus einer Sicherung der echten `lagerbuch.db` eine Übungsdatenbank mit n Kopien eines Fahrzeugs und eigenen QR-Codes erzeugen, und die Instanz, die sie ausliefert, sichtbar als „Dienstabend“ kennzeichnen.

**Architecture:** Reine Bibliothek `lagerbuch/_lib/demo/` (bekommt `db` als Parameter, wie alle Schreibpfade), ein dünnes CLI `scripts/demo-lagerbuch.ts`, das lokal per `tsx` auf einer **Kopie** der Sicherung läuft und die fertige Datei plus QR-Bogen ablegt, und ein Band im Lagerbuch-Layout, das an `SUITE_DEMO=1` hängt. Der Compose-Stack der Demo liegt auf dem Server, nicht im Repo.

**Tech Stack:** Next.js 16, Drizzle + better-sqlite3, Vitest, `qrcode` 1.5.4, `tsx`.

**Spec:** `docs/superpowers/specs/2026-11-29-lagerbuch-demo-instanz-design.md`

## Global Constraints

- Sichtbares Wort ist „Dienstabend“, nie „Demo“. Bezeichner, Dateien, Variablen: `demo`.
- Das Skript öffnet die Quelle nie schreibend: Es kopiert sie zuerst und arbeitet nur auf der Kopie.
- Geschrieben wird nur über `openModuleDatabase` (`core/db`) plus `lb_falte`, weil die Audit-Trigger `suite_audit_*()` brauchen. Vorbild: `_db/testdb.ts`.
- `buchungen` ist append-only: nur `INSERT`.
- Ohne `SUITE_DEMO=1` ändert sich an der Oberfläche nichts. Gelesen zur Laufzeit (`process.env.SUITE_DEMO`), nicht hinter `NODE_ENV` (Falle 21).
- Kein Rot für das Band (Falle 3), keine `--ant-*`-Variablen in eigenem Markup (Falle 2), kein antd-Compound-Zugriff in Server Components (Falle 1).
- Keine Migration, keine Release-Notiz, kein neues Paket.
- Commits: `feat(lagerbuch): …` / `docs(lagerbuch): …`, Body mit `Zunder: https://zunder.rubeen.dev/#/aufgabe/ufm51kr8mqwwmpmndsds26be`.

## Review Focus

1. Fahrzeug nicht gefunden oder Kennung mehrdeutig → Abbruch mit klarer Meldung, nichts geschrieben (Task 1).
2. Zweiter Lauf auf einer schon vorbereiteten Datenbank → Abbruch, keine doppelten Kopien (Task 1).
3. `kopien` < 1 oder > 26 → Abbruch (Teams heißen A–Z) (Task 1).
4. Artikel mit Bestand 0 oder negativ am Original → keine Anfangsbuchung mit Menge 0; negativer Bestand wird 1:1 übernommen (Task 1).
5. Zieldatei existiert schon → wird mit Zeitstempel beiseitegelegt, nie überschrieben (Task 2).

---

### Task 1: Klon-Bibliothek

**Files:**
- Create: `src/app/m/lagerbuch/_lib/demo/vorbereiten.ts`
- Test: `src/app/m/lagerbuch/_lib/demo/vorbereiten.test.ts`

**Interfaces:**
- Produces:

```ts
export type DemoTeam = { team: string; fahrzeugId: string; name: string; code: string };
export type DemoOrt = { art: "handlager" | "schrank" | "entnahmebox"; ortId: string; name: string; code: string };
export type DemoErgebnis = { original: { id: string; name: string }; teams: DemoTeam[]; orte: DemoOrt[] };
export const DEMO_ANFANG_REFERENZ = "demo:anfang";
/** fahrzeug: `lagerorte.id` oder `kennung` oder exakter `name`. Wirft `Error` mit deutscher Meldung. */
export function bereiteDemoVor(db: DB, eingabe: { fahrzeug: string; kopien: number; jetzt?: Date }): DemoErgebnis;
```

Alles in **einer** `db.transaction`. Reihenfolge und Regeln stehen im Spec, Abschnitt „Aufsetz-Skript“, Schritte 3–5, samt der Liste, was geklont, mitkopiert und leer gelassen wird. Zusätzlich festgelegt:

- Kopie heißt `"<Name des Originals> – Team A"` … `Team Z`; `kennung` der Kopie `"<kennung>-A"` (bzw. `null`, wenn das Original keine hat); `typ`, `einheitenart`, `templateId`, `zugangshinweis`, `sortierung` wie Original; `stammId` `null`.
- Anfangsbuchung je `(artikelId, chargeId)` mit `SUM(menge) != 0` am Original: Typ `korrektur`, Referenz `DEMO_ANFANG_REFERENZ`, Quelle wie eine Verwaltungsbuchung des Systems (Feldbelegung aus `_lib/schreibpfade/korrektur.ts` ablesen).
- Fahrzeug-Code je Team: Token **ohne** `ortId`, mit `zielTyp: "fahrzeug"`, `zielId: <Kopie>`, `label: "Team A"`. Damit hat das Team volle Reichweite (Check, Box, Entnahme) und steht überall als Akteur. Ob das Entnahme-Ziel damit vorbelegt ist, in `_lib/helferZugang.ts` nachlesen und im Test festhalten.
- Ortscodes: je ein Token mit `ortId` für `HANDLAGER_ID`, jeden **aktiven** Schrank darunter (`handlagerOrte`) und `ENTNAHMEBOX_ID`; `label: "Dienstabend <Ortsname>"`.
- Codes mit dem vorhandenen Generator des Moduls erzeugen (der, den `_actions/tokens.ts` bzw. `ortCodes.ts` benutzt), `createdBy: "demo"`.
- Vorher: alle vorhandenen Tokens `aktiv = false`, `audit_outbox` leeren.
- Nachher: Original `aktiv = false`.
- Schon vorbereitet = es gibt eine Buchung mit Referenz `DEMO_ANFANG_REFERENZ` → `Error("Diese Datenbank ist schon für den Dienstabend vorbereitet.")`.

- [ ] **Step 1: Failing tests** gegen `migrierteTestDb()`, Fixture: ein Fahrzeug `RTW 1` (Kennung `RTW1`) mit 2 Soll-Positionen, Bestand 5 und 3 (eine davon mit Charge), 1 Plombe, 1 Gerät mit Barcode, 1 O2-Flasche mit einer Messung, 1 abgeschlossener Check, 1 aktives Token; Handlager mit 2 Schränken (einer stillgelegt) und Bestand; Entnahmebox.

```ts
it("klont das Fahrzeug je Team mit Soll, Bestand, Plombe, Gerät, Flasche und Historie")
// 2 Kopien: Namen "RTW 1 – Team A"/"… B"; je Kopie sollPositionen == Original;
// bestandJeArtikelAnOrt(Kopie) == Original (5 und 3, Charge erhalten);
// geraete.barcode der Kopie null; 1 checks-Zeile und 1 o2Messung je Kopie.
it("lässt Bestand und Buchungen des Originals unverändert und legt es still")
it("deaktiviert alle alten Tokens und leert audit_outbox")
it("legt je Team ein Fahrzeug-Token und je Ort einen Ortscode an")
// teams.length 2, orte: handlager, 1 schrank (der aktive), entnahmebox; alle Codes verschieden, aktiv.
it("bricht ab bei unbekanntem Fahrzeug, bei kopien 0 und 27, und beim zweiten Lauf")
// je: toThrow, danach keine neue lagerorte-Zeile.
it("schreibt keine Anfangsbuchung für Bestand 0 und übernimmt negativen Bestand")
```

- [ ] **Step 2:** `pnpm vitest run src/app/m/lagerbuch/_lib/demo` → FAIL (Modul fehlt).
- [ ] **Step 3:** `bereiteDemoVor` implementieren.
- [ ] **Step 4:** Tests grün; dazu `pnpm vitest run src/app/m/lagerbuch/_db/append-only.test.ts`.
- [ ] **Step 5:** Commit `feat(lagerbuch): Fahrzeug für den Dienstabend klonen und Übungscodes anlegen`.

### Task 2: QR-Bogen und CLI

**Files:**
- Create: `src/app/m/lagerbuch/_lib/demo/bogen.ts`, `src/app/m/lagerbuch/_lib/demo/bogen.test.ts`, `scripts/demo-lagerbuch.ts`, `scripts/demo-lagerbuch.test.ts`
- Modify: `package.json` (Script `"demo:lagerbuch": "tsx scripts/demo-lagerbuch.ts"`)

**Interfaces:**
- Consumes: `bereiteDemoVor`, `DemoErgebnis` aus Task 1.
- Produces:

```ts
/** Eigenständige HTML-Seite, A4, QR als Inline-SVG (qrcode.toString, type "svg"). */
export async function demoBogenHtml(e: DemoErgebnis, basis: string): Promise<string>;
/** Kopiert quelle → <ziel>/lagerbuch.db, migriert, bereitet vor, schreibt <ziel>/dienstabend-codes.html. */
export async function setzeDemoAuf(o: { quelle: string; ziel: string; fahrzeug: string; kopien: number; basis: string }): Promise<DemoErgebnis>;
```

- Bogen: je Code ein Kasten mit 4 mm farbigem Rahmen (`#1d4ed8`, Blau, kein Rot), oben ein gefülltes Band „Dienstabend“, darunter QR (45 mm), darunter Team bzw. Ortsname und der gruppierte Code (`gruppiereCode`). Reihenfolge: Teams, Handlager, Schränke, Entnahmebox. `@page` mit ausgeschriebenen Maßen (Falle 18). URL: `${basis}/t/${code}`.
- CLI-Argumente: `--quelle <datei> --ziel <ordner> --fahrzeug <id|kennung|name> --kopien <n> --basis <https://host>`; alle Pflicht, sonst Aufrufhilfe und Exit 1.
- `setzeDemoAuf`: bricht ab, wenn `quelle` in `ziel` liegt; eine vorhandene `<ziel>/lagerbuch.db` wird zu `lagerbuch.<YYYYMMDD-HHmmss>.db` umbenannt (samt `-wal`/`-shm` entfernt); Kopie per `VACUUM INTO` aus einer `readonly` geöffneten Quelle (nimmt das WAL mit); dann `openModuleDatabase`, `lb_falte`, `migrate` (`MIGRATIONS_ORDNER`), `bereiteDemoVor`, `wal_checkpoint(TRUNCATE)`, schließen.
- Ausgabe auf stdout: Teams und Orte mit Adresse, Pfade der beiden Dateien.

- [ ] **Step 1: Failing tests**

```ts
// bogen.test.ts
it("zeigt je Code einen Kasten mit 'Dienstabend', Beschriftung und der Adresse /t/<code>")
it("enthält das Wort 'Demo' nicht")
// demo-lagerbuch.test.ts (Quelle = migrierteTestDb-Datei mit dem Fixture aus Task 1)
it("lässt die Quelldatei bytegleich")            // sha256 vorher == nachher
it("legt eine vorhandene Zieldatei mit Zeitstempel beiseite")
it("bricht ab, wenn die Quelle im Zielordner liegt")
it("schreibt lagerbuch.db und dienstabend-codes.html in den Zielordner")
```

- [ ] **Step 2:** `pnpm vitest run src/app/m/lagerbuch/_lib/demo scripts/demo-lagerbuch.test.ts` → FAIL.
- [ ] **Step 3:** Implementieren.
- [ ] **Step 4:** Tests grün; `pnpm vitest run scripts/seed-lokal.test.ts` (verbietet Verdrahtung in den Boot-Pfad) bleibt grün.
- [ ] **Step 5:** Commit `feat(lagerbuch): Übungsdatenbank und QR-Bogen für den Dienstabend erzeugen`.

### Task 3: Band „Dienstabend“

**Files:**
- Create: `src/app/m/lagerbuch/_ui/DemoBand.tsx`, `src/app/m/lagerbuch/_ui/DemoBand.test.tsx`
- Modify: `src/app/m/lagerbuch/layout.tsx`

**Interfaces:**
- Produces: `export function DemoBand(): React.ReactNode` (Server Component, kein antd), `export function istDemo(env?: Record<string, string | undefined>): boolean` in derselben Datei ohne `"use client"`.

Text exakt: `Dienstabend: Hier wird nur zur Übung gebucht.` Durchgehendes Band oben, `role="status"`, eigene Farben (Blau `#1d4ed8` auf Weiß `#ffffff`, in Hell und Dunkel gleich), bleibt beim Scrollen sichtbar (`position: sticky; top: 0`), im Druck ausgeblendet. Das Layout rendert es als erstes Kind, wenn `istDemo()`.

- [ ] **Step 1: Failing tests** (Harness `src/app/m/qr/_lib/test-dom.tsx`):

```ts
it("istDemo ist nur bei SUITE_DEMO=1 wahr")     // undefined, "", "0", "true" → false
it("zeigt den Text mit role=status")
it("das Layout rendert das Band nur mit SUITE_DEMO=1")
```

- [ ] **Step 2–4:** FAIL → implementieren → grün; `pnpm typecheck && pnpm lint`.
- [ ] **Step 5:** Commit `feat(lagerbuch): Band „Dienstabend“ auf der Übungsinstanz`.

### Task 4: Runbook

**Files:**
- Create: `docs/runbooks/lagerbuch-demo.md`

Inhalt: Zweck und Grenzen (aus dem Spec); Sicherung holen (`docker cp` aus dem Backup-Sidecar, `tar` entpacken, nur `lagerbuch.db`); `pnpm demo:lagerbuch …` lokal; Stack stoppen, Datei nach `/data/iuk-suite-demo/` legen, Stack starten; Bogen drucken, Codes aufhängen, echte Kärtchen und Schranketiketten abdecken; Auswertung über Journal und Check-Historie; nach dem Abend Stack stoppen. Die Stack-Datei selbst als Listing (wird beim Einrichten auf dem Server ergänzt).

- [ ] **Step 1:** Schreiben, `pnpm vitest run src/core/kommentaranker.test.ts`, Commit `docs(lagerbuch): Runbook für die Übungsinstanz`.

### Abschluss

- [ ] `pnpm typecheck && pnpm lint && pnpm vitest run && pnpm build`
- [ ] `pnpm exec playwright test e2e/lagerbuch*.spec.ts` (Layout angefasst)
