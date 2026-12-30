import { startAuditBackgroundWork } from "@/core/audit/transfer";
import { auditRetentionDays } from "@/core/audit/retention";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { openModuleDatabase, moduleDbPath, getModuleDb } from "@/core/db";
import { MODULES, einstiegsHostFehler } from "@/core/registry";
import { validateHostConfig } from "@/core/hosts";
import { validateGroupConfig } from "@/core/groups";
import * as portalSchema from "@/app/m/portal/_db/schema";
import { seedPortal } from "@/app/m/portal/_lib/seed";
import * as qrSchema from "@/app/m/qr/_db/schema";
import { seedQr } from "@/app/m/qr/_lib/seed";
import * as feedbackSchema from "@/app/m/feedback/_db/schema";
import { seedFeedback } from "@/app/m/feedback/_lib/seed";
import { turnstileKonfigFehler } from "@/core/turnstile/server";
import { filesBootFehler, starteFilesHintergrund } from "@/app/m/files/_lib/boot";
import { lagerbuchBootFehler } from "@/app/m/lagerbuch/_lib/boot";
import { radioBootFehler, starteRadioHintergrund } from "@/app/m/radio/_lib/boot";
import { uavBootFehler } from "@/app/m/uav/_lib/boot";
import { starteAufgabenScanArbeiter } from "@/app/m/aufgaben/_lib/scan";
import { starteEinsatzbuchHintergrund } from "@/app/m/einsatzbuch/_lib/anbindung/aufraeumen";
import { starteFaelligkeitenTakt } from "@/app/m/portal/_lib/faelligkeiten/takt";
import { starteFeedbackHintergrund } from "@/app/m/feedback/_lib/ehrlich/hintergrund";
import { starteGemeinschaftHintergrund } from "@/app/m/gemeinschaft/_lib/hintergrund";
import { starteWartungHintergrund } from "@/app/m/wartung/_lib/lagerbuchLauf";
import { starteLagerbuchHintergrund } from "@/app/m/lagerbuch/_lib/maengel/fotoFrist";
import { starteFahrzeugeHintergrund } from "@/app/m/fahrzeuge/_lib/hintergrund";
import { lokalHttpFehler } from "@/core/lokalHttp";
// Module mit eigener SQLite-DB + Migrationen. Neue Module hier eintragen.
// Migrations-Pfad ist cwd-relativ: Dev = Repo-Root, Prod = /app (Dockerfile
// kopiert den Ordner an genau diesen Pfad in das standalone-Image).
export const MODULE_MIGRATIONS: { key: string; migrationsFolder: string }[] = [
  { key: "portal", migrationsFolder: "src/app/m/portal/_db/migrations" },
  { key: "qr", migrationsFolder: "src/app/m/qr/_db/migrations" },
  { key: "feedback", migrationsFolder: "src/app/m/feedback/_db/migrations" },
  // files: bewusst OHNE Schema-Import und OHNE Seed unten. Der Schema-Import
  // wäre toter Code — `migrateAllModules()` migriert schema-frei, einziger
  // Konsument der Importe ist `seedAllModules()`. Und ein Seed-Abgabelink wäre
  // in einer Generalprobe ein gültiger anonymer Schreibzugang.
  { key: "files", migrationsFolder: "src/app/m/files/_db/migrations" },
  // lagerbuch: bewusst OHNE Schema-Import und OHNE Seed unten — dieselbe Begründung
  // wie bei `files` (der Schema-Import wäre toter Code), plus ein zweiter, härterer
  // Grund: `seedAllModules()` ist die einzige core-Stelle, die
  // `getModuleDb(<key>, schema)` ruft, und eine solche Verbindung kennte die
  // registrierte SQLite-Funktion `lb_falte` NICHT (Modul-Spec §5.13.2). Die
  // Handlager-Zeile gehört ohnehin nicht hierher: sie ist eine Migrationszeile
  // (0003_handlager.sql), keine Testdatenzeile.
  { key: "lagerbuch", migrationsFolder: "src/app/m/lagerbuch/_db/migrations" },
  // aufgaben: bewusst OHNE Schema-Import und OHNE Seed unten (Betreiberentscheidung vom
  // 2026-08-13, weicht vom urspruenglichen Plan ab) — schaerfer als bei `files` und `lagerbuch`,
  // aus einem eigenen Grund: `personen` IST die Autorisierungstabelle dieses Moduls.
  // `akteurFuerSession()` loest die handelnde Person daraus auf, `rolle` entscheidet ueber
  // `/routinen` und ueber das Einstellen fuer andere, und `erstellerId`/`prueferId` jeder Aufgabe
  // zeigen auf eine `personen.id` — ein Boot-Seed legte hier also keine Testdaten an, sondern
  // benannte Rollentraeger. (Die KOORDINATION kommt seit dem 2026-08-15 nicht mehr aus dieser
  // Tabelle, sondern aus der Auth-Gruppe, `_lib/zugang.ts`s `akteurFuer` — an der Begruendung
  // gegen einen Boot-Seed aendert das nichts, der Rest der Tabelle traegt sie weiter.) Und `shouldSeed()` ist bei `SUITE_SEED=1` auch in der GENERALPROBE wahr,
  // dieselbe Linie, aus der `files` und `lagerbuch` ausgenommen sind. Das lokale Seed-Skript
  // deckt den Entwicklungsbetrieb vollstaendig ab; ein Boot-Seed waere hier Risiko ohne Gegenwert.
  { key: "aufgaben", migrationsFolder: "src/app/m/aufgaben/_db/migrations" },
  // radio: bewusst OHNE Schema-Import und OHNE Seed in `seedAllModules()`. Der
  // Schema-Import waere toter Code (`migrateAllModules()` migriert schema-frei), und der
  // Seed-Ausschluss hat denselben harten Grund wie bei `files`: `shouldSeed()` ist bei
  // `SUITE_SEED=1` auch in der GENERALPROBE wahr, und eine geseedete Zeile in
  // `zugangscodes` ist ein gueltiger ANONYMER SCHREIBZUGANG — jemand kann damit ohne
  // Anmeldung Geraete ausleihen und zurueckgeben. Das lokale Seed-Skript deckt den
  // Entwicklungsbetrieb vollstaendig ab.
  { key: "radio", migrationsFolder: "src/app/m/radio/_db/migrations" },
  // uav: OHNE Schema-Import und OHNE Boot-Seed — ein geseedeter Teilnehmer-Code wäre in einer
  // Generalprobe (SUITE_SEED=1) ein gültiger anonymer Zugang. Das lokale Seed-Skript deckt Dev ab.
  { key: "uav", migrationsFolder: "src/app/m/uav/_db/migrations" },
  // einsatzbuch: OHNE Boot-Seed — ab Stufe 2 liegt hier das Schlüsselpaar der Einsätze, und
  // ein Seed in einer Generalprobe (SUITE_SEED=1) legte ein bekanntes Test-Paar an. Das lokale
  // Seed-Skript deckt Dev ab.
  { key: "einsatzbuch", migrationsFolder: "src/app/m/einsatzbuch/_db/migrations" },
  // kommplan: OHNE Boot-Seed — die Beispielpläne sind Entwicklungsdaten; das lokale Seed-Skript deckt Dev ab.
  { key: "kommplan", migrationsFolder: "src/app/m/kommplan/_db/migrations" },
  // helfer: OHNE Boot-Seed — die Demo-Helfer sind Entwicklungsdaten (der Demo-Modus selbst ist ein
  // Schalter im Modul, kein Seed); das lokale Seed-Skript deckt Dev ab.
  { key: "helfer", migrationsFolder: "src/app/m/helfer/_db/migrations" },
  // fahrzeuge: OHNE Boot-Seed — die Beispielfahrzeuge sind Entwicklungsdaten; das lokale Seed-Skript deckt Dev ab.
  { key: "fahrzeuge", migrationsFolder: "src/app/m/fahrzeuge/_db/migrations" },
  // schichtplan: OHNE Boot-Seed — die Beispielplanung ist Entwicklungsdaten; das lokale Seed-Skript deckt Dev ab.
  { key: "schichtplan", migrationsFolder: "src/app/m/schichtplan/_db/migrations" },
  // gemeinschaft: OHNE Boot-Seed — Events, Mitglieder und Anfragen der Demo sind Entwicklungsdaten.
  { key: "gemeinschaft", migrationsFolder: "src/app/m/gemeinschaft/_db/migrations" },
  // wartung: OHNE Boot-Seed — Gruppen, Arten und Geräte der Demo sind Entwicklungsdaten.
  { key: "wartung", migrationsFolder: "src/app/m/wartung/_db/migrations" },
  // verpflegung: OHNE Boot-Seed und ohne Startbestand — Lagerorte und Artikel legt die Verpflegungsgruppe an.
  { key: "verpflegung", migrationsFolder: "src/app/m/verpflegung/_db/migrations" },
  // lagemonitor: OHNE Boot-Seed — die Beispielanzeige ist Entwicklungsdaten; das lokale Seed-Skript deckt Dev ab.
  { key: "lagemonitor", migrationsFolder: "src/app/m/lagemonitor/_db/migrations" },
  // veranstaltungen: OHNE Boot-Seed — die Beispielveranstaltungen sind Entwicklungsdaten; das lokale Seed-Skript deckt Dev ab.
  { key: "veranstaltungen", migrationsFolder: "src/app/m/veranstaltungen/_db/migrations" },
  { key: "abstimmen", migrationsFolder: "src/app/m/abstimmen/_db/migrations" }, // OHNE Boot-Seed — Demodaten nur über das lokale Seed-Skript.
  { key: "wiki", migrationsFolder: "src/app/m/wiki/_db/migrations" }, // OHNE Boot-Seed: ein geseedeter Freigabelink wäre in einer Generalprobe ein gültiger Lesezugang.
];

/**
 * Datenbanken, die `core` selbst führt — nicht ein Modul.
 *
 * WARUM EINE ZWEITE LISTE UND KEIN EINTRAG IN `MODULE_MIGRATIONS`: der Test der
 * lokalen Demodaten unter `scripts/` verlangt für JEDEN Eintrag dort einen
 * Seed. Für eine Widerrufstabelle gibt es keinen sinnvollen — eine geseedete
 * Zeile sperrte den Dev-Nutzer aus. Statt die Zusage „jedes Modul mit eigener
 * Datenbank hat einen Seed" aufzuweichen, bekommt `core` eine eigene Liste.
 *
 * (Der Name jener Testdatei steht hier bewusst NICHT ausgeschrieben: sie selbst
 * scannt diese Datei nach ihm und schlägt sonst fehl — der Riegel gegen einen
 * aus Bequemlichkeit an den Boot gehängten Demodaten-Lauf.)
 *
 * Das Dreieck gilt trotzdem: Migrationsordner, Eintrag hier, COPY-Zeile im
 * Dockerfile. `bootstrap.test.ts` prüft beide Listen.
 */
export const CORE_MIGRATIONS: { key: string; migrationsFolder: string }[] = [
  { key: "konto", migrationsFolder: "src/core/konto/_db/migrations" },
  { key: "audit", migrationsFolder: "src/core/audit/_db/migrations" },
];

/**
 * Bricht den Boot ab, wenn `SUITE_HOST_*` nicht zu den bekannten Modulen passt
 * (Tippfehler im Variablennamen, doppelt vergebener Host, Protokoll/Port im
 * Wert). Fail fast: eine stille Fehlkonfiguration führte sonst dazu, dass eine
 * Domain auf den Portal-Fallback läuft und dort das falsche Modul zeigt.
 *
 * `async` seit dem Modul `files`: seine Boot-Prüfung 6 legt die Blob-Ablage an
 * und liest eine Probedatei zurück (Spec §5.6, §9.4) — das geht nur mit `await`.
 * Der Aufrufer MUSS awaiten; ohne das wird aus dem Startabbruch eine
 * unbehandelte Rejection, die nichts abbricht (bewacht in `bootstrap.test.ts`).
 */
export async function assertHostConfig(): Promise<void> {
  const keys = MODULES.map((m) => m.key);
  const errors = [
    ...validateHostConfig(keys), ...einstiegsHostFehler(), ...turnstileKonfigFehler(), ...lokalHttpFehler(),
    ...validateGroupConfig(keys),
    ...(await filesBootFehler()),
    // lagerbuch: greift nur bei gesetztem SUITE_HOST_LAGERBUCH und WIRFT NIE (Spec §10.5).
    // Ein Wurf naehme den GANZEN Prozess mit — alle elf Eintraege in `registry.ts:53-213`.
    ...(await lagerbuchBootFehler()),
    // radio: greift nur bei gesetztem SUITE_HOST_RADIO und WIRFT NIE (Spec §7.3.2).
    // Sie läuft VOR migrateAllModules() (`src/instrumentation.ts:55` vor `:56`) und liest
    // deshalb KEINE Tabelle — bewacht in `src/app/m/radio/_lib/boot.test.ts`.
    ...(await radioBootFehler()),
    // uav: greift nur bei gesetztem SUITE_HOST_UAV und WIRFT NIE (Spec 2026-08-28 §5).
    // Sie läuft VOR migrateAllModules() und liest deshalb KEINE Tabelle.
    ...(await uavBootFehler()),
  ];
  if (errors.length > 0) {
    throw new Error(`Ungültige Host-Konfiguration:\n  - ${errors.join("\n  - ")}`);
  }
}

// Schema-freies Migrieren: eigene Verbindung öffnen, migrieren, schließen.
// Muss vor dem ersten Request abgeschlossen sein (Instrumentation register()).
export function migrateAllModules(): void {
  auditRetentionDays();
  for (const m of [...MODULE_MIGRATIONS, ...CORE_MIGRATIONS]) {
    const sqlite = openModuleDatabase(moduleDbPath(m.key));
    migrate(drizzle(sqlite), { migrationsFolder: m.migrationsFolder });
    sqlite.close();
  }
}

// Seed nur in Dev/CI/Generalprobe — nie in echter Prod.
export function shouldSeed(): boolean {
  return process.env.SUITE_SEED === "1" || process.env.NODE_ENV === "development";
}

/**
 * Alles, was ein Modul einmal je Prozess im Hintergrund startet — gerufen aus
 * `src/instrumentation.ts` NACH `migrateAllModules()`, weil die Arbeiter
 * Tabellen lesen.
 *
 * Bewusst getrennt von `migrateAllModules()`: ein Migrationslauf ist auch aus
 * einem Import-Skript oder einem Test sinnvoll (`scripts/import/*.ts`), ein
 * Hintergrundarbeiter dort nie.
 */
export function startBackgroundWork(): void {
  startAuditBackgroundWork();
  starteFilesHintergrund();
  // Wiederaufnahme liegen gebliebener `offen`-Dateien nach einem Absturz
  // (Aufgabe 18) — synchron und wirft nie, siehe `_lib/scan.ts`.
  starteAufgabenScanArbeiter();
  // radio: Retention-Timer + Bestandswarnung. Purgt NICHT bei t=0 (§7.3.5) — der erste
  // Lauf liegt RADIO_HISTORIE_ERSTLAUF_MINUTEN spaeter, weil jeder Lauf ein Loeschereignis
  // ist und nicht mit dem Deploy zusammenfallen soll. Synchron und wirft nie.
  // Kein Blockkommentar in diesem Rumpf: `bootstrap.test.ts` sichert das zu, weil sein
  // Zeilenfilter nur die Form `//` kennt.
  starteRadioHintergrund();
  // einsatzbuch: Aufräum-Takt für abgelaufene Einmalcodes und Sitzungen (Stufe 6, Task 7,
  // Entscheidung 10) — alle zehn Minuten, synchron und wirft nie, siehe `_lib/anbindung/aufraeumen.ts`.
  starteEinsatzbuchHintergrund();
  // portal: der wöchentliche Push „Was steht an" (IDA-297) — nur mit eingerichtetem ntfy, synchron und
  // wirft nie, siehe `portal/_lib/faelligkeiten/takt.ts`.
  starteFaelligkeitenTakt();
  // feedback: Löschfrist für erledigte Mitteilungen in „Ehrlich gesagt" (IDA-314) — alle sechs Stunden,
  // synchron und wirft nie, siehe `feedback/_lib/ehrlich/hintergrund.ts`.
  starteFeedbackHintergrund();
  // gemeinschaft: Löschfrist für Bar-Anfragen mit dem Anlass „Test" (IDA-375) — alle sechs Stunden, synchron und
  // wirft nie, siehe `gemeinschaft/_lib/hintergrund.ts`.
  starteGemeinschaftHintergrund();
  // wartung: Abgleich mit den Geräten des Lagerbuchs (IDA-477) — alle zehn Minuten, synchron und wirft nie,
  // siehe `wartung/_lib/lagerbuchLauf.ts`.
  starteWartungHintergrund();
  // lagerbuch und fahrzeuge: Löschfrist für Fotos erledigter Mängel (IDA-523) — alle sechs Stunden, synchron und
  // wirft nie; ohne `MANGELFOTOS_LOESCHEN_NACH_MONATEN` löscht sie nichts, siehe `core/mangelfotos/frist.ts`.
  starteLagerbuchHintergrund();
  starteFahrzeugeHintergrund();
}

export async function seedAllModules(): Promise<void> {
  await seedPortal(getModuleDb("portal", portalSchema));
  await seedQr(getModuleDb("qr", qrSchema));
  await seedFeedback(getModuleDb("feedback", feedbackSchema));
}
