import { and, eq, gt, isNotNull, isNull, lt } from "drizzle-orm";
import type { DB } from "../_db/client";
import {
  artikel,
  buchungen,
  bzGeraete,
  bzKontrollen,
  chargen,
  checks,
  fachplaene,
  faecher,
  fahrzeugTemplates,
  geraete,
  lagerArtikel,
  lagerorte,
  o2Flaschen,
  o2Messungen,
  plomben,
  sollPositionen,
  templatePositionen,
  tokens,
  users,
} from "../_db/schema";
import {
  CHARGE_OHNE_VERFALL, CHECK_ABGLEICH, CHECK_MESSUNG, CHECK_NACHFUELLUNG,
  BUNDLAGER_ID, ENTNAHMEBOX_ID, ENTNAHMEBOX_KOMMENTAR, HANDLAGER_ID, PSEUDO_VERFALL,
} from "./konstanten";
import { normalisiereSchrankName } from "./schrankName";
import { AUSSONDERN_PRAEFIX, ENTNAHMEBOX_PRAEFIX } from "./vorgang";
import { nameInTasche, TASCHEN_FAECHER } from "./domain/taschen";
import { verfallSchwellen, verfallStatus } from "./domain/verfall";
import { heuteIso } from "./zeit";
import { fefoAbbuchungImBereich, type Quelle } from "./schreibpfade/abbuchung";
import { korrekturAufLagerort } from "./schreibpfade/korrektur";
import { umlagerungAusBereich, umlagerungVonOrt } from "./schreibpfade/umlagerung";
import { bestandJeArtikelAnOrt } from "./lesepfade/bestand";
import { handlagerOrte, lagerOrte } from "./lesepfade/orte";
import { verfallFuerLagerort } from "./lesepfade/verfall";
import { setzeVerfall, uebernimmVerfall } from "./schreibpfade/lagerortVerfall";
import { syncFahrzeugTemplate } from "./schreibpfade/templateSync";

/**
 * LOKALE DEMODATEN FUER `lagerbuch` — genug, dass jede Oberflaeche des Moduls
 * etwas Sinnvolles zeigt und die interessanten Zustaende (Ampel gruen/gelb/rot,
 * abgelaufen, unter Mindestbestand, offener Check, ueberfaellige MTK, niedrige
 * Flasche, gesperrter Code) sichtbar sind.
 *
 * ⚠️ SIE HAENGT BEWUSST NICHT IM BOOT-PFAD. `shouldSeed()` in `core/bootstrap.ts`
 * ist `SUITE_SEED === "1" || NODE_ENV === "development"`, und `SUITE_SEED=1` ist
 * der GENERALPROBEN-Schalter — ein Boot-Seed waere damit nicht lokal-only und
 * schriebe Demodaten in eine Probe, die den echten Import nachstellt. Diese Datei
 * wird ausschliesslich von einem separaten Skript gerufen. Der Kommentar in
 * `core/bootstrap.ts`, warum lagerbuch dort keinen Seed hat, bleibt richtig.
 *
 * KEIN "use client", KEIN Icon-Import (Fallen 6 und 7).
 *
 * ⚠️ SIE OEFFNET KEINE EIGENE VERBINDUNG. `lb_falte` haengt an der Verbindung, die
 * `_db/client.ts#getDb` aufbaut (bzw. `_db/testdb.ts#migrierteTestDb` im Test);
 * eine zweite Verbindung auf dieselbe WAL-Datei waere zugleich der Sperrkonflikt
 * und eine Verbindung OHNE die Funktion.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * ENTSCHEIDUNG: WELCHE ZEILEN UEBER DIE SCHREIBPFADE GEHEN — UND WELCHE NICHT
 * ────────────────────────────────────────────────────────────────────────────
 * Der Bestand dieses Moduls ist REKONSTRUKTIV: es gibt keine Mengenspalte, der
 * Rest einer Charge ist `SUM(buchungen.menge)` je (charge_id, lagerort_id)
 * (`_lib/lesepfade/bestand.ts`). Daraus folgt beides — was direkt eingefuegt
 * werden DARF und was nicht:
 *
 * DIREKT EINGEFUEGT werden Stammdaten (lagerorte, fahrzeug_templates,
 * template_positionen, artikel, chargen, geraete, bz_geraete, bz_kontrollen,
 * o2_flaschen, o2_messungen, checks, tokens, users) UND die ZUGANGS-Buchungen.
 * Fuer keine dieser Tabellen gibt es einen Schreibpfad; ein Zugang ist ausserdem
 * die einzige Buchungsart, die ihren eigenen Bestand ERZEUGT und deshalb keine
 * Vorbedingung verletzen kann. Nebenwirkung, die man nur direkt bekommt: die
 * Zugaenge tragen ZURUECKDATIERTE `ts`, damit das Journal eine Historie hat statt
 * eines einzigen Zeitstempels (`fefoAbbuchung` setzt intern `new Date()`).
 *
 * UEBER DIE SCHREIBPFADE laufen alle ABGAENGE und alle Fahrzeugbestaende:
 *   - `fefoAbbuchung`  — verteilt eine Entnahme FEFO ueber die Chargen AM ORT und
 *     kappt am dortigen Bestand. Von Hand geschriebene Abgaenge waeren die
 *     wahrscheinlichste Quelle eines NEGATIVEN Chargenrests und einer
 *     FEFO-Reihenfolge, die nicht zum Journal passt — beides typecheck-gruen.
 *   - `umlagerung`     — bucht das Ziel-Leg STRIKT aus der tatsaechlich gebuchten
 *     Verteilung (I3, Netto null) und traegt die `chargeId` mit, damit die
 *     Verfall-Provenienz im Fahrzeug erhalten bleibt. Zwei handgeschriebene Legs
 *     waeren genau die Stelle, an der Bestand aus dem Nichts entsteht.
 *   - `korrekturAufLagerort` — stellt I4 her (`bestandProLagerort === istMenge`)
 *     und waehlt bei diff > 0 die juengste Charge. Der MTW unten faehrt bewusst
 *     diesen Weg, damit der dokumentierte „geratene Charge"-Fall lokal ANSCHAUBAR
 *     ist; RTW und KTW werden ueber `umlagerung` bestueckt, damit ihre Chargen
 *     echte Verfallsdaten tragen.
 *   - `syncFahrzeugTemplate` — materialisiert `soll_positionen` MIT
 *     `template_position_id`. Direkt eingefuegte Soll-Zeilen ohne diese
 *     Verknuepfung legte der erste echte Sync ein zweites Mal an (§5.7).
 *   - `setzeVerfall`   — der einzige Monatsvalidator und der Upsert auf den
 *     Unique-Index (lagerort_id, artikel_id).
 *
 * ────────────────────────────────────────────────────────────────────────────
 * IDEMPOTENZ — PRO ENTITAET, NICHT UEBER EIN GEMEINSAMES GATE
 * ────────────────────────────────────────────────────────────────────────────
 * Vorbild `m/feedback/_lib/seed.ts`: ein abgebrochener Lauf ergaenzt sich beim
 * naechsten Mal selbst, statt dauerhaft unvollstaendig zu bleiben.
 *
 * ⚠️ FUER DIE JOURNALSCHREIBER GENUEGT EINE FESTE ID NICHT — `fefoAbbuchung`,
 * `umlagerung` und `korrekturAufLagerort` vergeben `newId()` je Zeile. Ein
 * zweiter Lauf buchte also erneut, und `buchungen_no_delete` macht das
 * UNUMKEHRBAR. Deshalb haengt jeder dieser Bloecke an einer festen `referenz`,
 * die VORHER abgefragt wird (`journalGebucht`). `referenz` ist genau das Feld,
 * das im Bestand schon Vorgaenge klammert (`check:<id>`, `inventur:<id>`).
 *
 * ⚠️ KEIN `INSERT OR REPLACE`, KEIN UPSERT AUF `buchungen`/`bz_kontrollen`:
 * `_db/append-only.test.ts` misst, dass das bei `recursive_triggers = 0` (dem
 * Vorgabewert, den `openModuleDatabase` NICHT umstellt) still am Trigger
 * vorbeigeht.
 *
 * NICHTS WIRD GELOESCHT UND NICHTS UEBERSCHRIEBEN. Der Handlager-Lagerort kommt
 * aus Migration 0003 und wird nur benutzt.
 */

/** Der aeussere Host. `moduleForHost` trifft `<key>.localtest.me` OHNE jede Env
 *  (`core/registry.ts:175`) — die Links unten gelten also ohne `.env`-Eintrag. */
const BASIS_URL = "http://lagerbuch.localtest.me:3000";

/** Anzeigequelle der verwaltungsseitigen Buchungen. Der Dev-Login bildet
 *  `dev:${email}` als `sub` (belegt in `m/feedback/_lib/seed.ts`). */
const SEED_SUB = "dev:demo@localtest.me";
const QUELLE_OIDC: Quelle = { quelleTyp: "oidc", quelleId: SEED_SUB };

/* ── Feste Kennungen ─────────────────────────────────────────────────────── */

const LAGER_KELLER = "lo-lager-keller";
const RTW = "fz-rtw-1";
const KTW = "fz-ktw-1";
/** IDA-450: der KTW aus Bundesbeständen, versorgt aus dem Bund-Lager. */
const KTW_BUND = "fz-ktw-bund";
const MTW = "fz-mtw-1";
/** DRK-309 — eine Tasche, damit die zweite Einheitenart lokal sichtbar ist. */
const TASCHE_SAN = "ta-san-1";
/**
 * DRK-309 — die Einheit OHNE zugeordnete Art. Sie steht hier, weil der
 * Zwischenstand aus Migration 0010 sonst lokal gar nicht vorkäme: eine frisch
 * geseedete Datenbank bekäme überall eine Art, und die Spalte „nicht
 * zugeordnet", ihr Filter und der Nachtrag am Einheitenblatt wären an keiner
 * lokalen Fläche zu sehen. Genau der Zustand, in dem jede bestehende Anlage
 * nach dem Rollout startet.
 */
const RUCKSACK_OFFEN = "ta-rucksack-1";

/** DRK-297 — Schränke unterhalb des Handlagers. */
const SCHRANK_1 = "schrank-1";
const SCHRANK_2 = "schrank-2";
const SCHRANK_GF = "schrank-gf";

const TPL_RTW = "tpl-rtw";
const TPL_KTW = "tpl-ktw";

/** IDA-441 — die Fachpläne. ⚠️ „Fach 1 – Verbandmaterial" steht links vorn und ist damit der erste
 *  Schritt im Laufweg: die Helfer-Anleitung (`e2e/anleitung/lagerbuch-helfer.anleitung.ts`)
 *  zählt dort Kompressen und Mullbinden als Erstes. */
const FP_RTW = "fp-rtw";
const FP_KTW = "fp-ktw";

const CHECK_RTW = "chk-rtw1-abgeschlossen";
const CHECK_KTW = "chk-ktw1-offen";

/** ⚠️ FESTE CODES, damit lokale QR-Links und Lesezeichen stabil bleiben. Sie
 *  stehen so im Rueckgabeprotokoll. */
const CODE_HELFER = "1000-1000-1000-1000-1000-1000-1000";
const CODE_RTW = "2000-2000-2000-2000-2000-2000-2000";
const CODE_ARTIKEL = "3000-3000-3000-3000-3000-3000-3000";
const CODE_GESPERRT = "9000-9000-9000-9000-9000-9000-9000";
/*
 * DIE ORTSCODES — DRK-406. Feste Werte, wie alle Seed-Codes: sie stehen im
 * Protokoll und auf laminierten Karten.
 *
 * ⚠️ SIE WERDEN HIER GESEEDET, obwohl die Ortsetiketten-Seite sie ohnehin
 * nachzieht. Der Grund ist die VERWALTUNGSLISTE: ohne sie zeigte
 * `/verwaltung/tokens` lokal ausschliesslich Altbestand — also genau die Form,
 * die dieses Ticket abgeloest hat —, und die neuen Griffe („Neu erzeugen", der
 * Ortsfilter) haetten keine einzige Zeile zum Ausprobieren. Man saehe sie erst,
 * nachdem man zufaellig die Etikettenseite geoeffnet hat.
 *
 * ⚠️ NICHT FUER ALLE EINHEITEN. `RUCKSACK_OFFEN` bleibt bewusst ohne Code: er
 * ist die Einheit, an der sich der NACHZUG ausprobieren laesst — wer die
 * Ortsetiketten oeffnet, sieht dort den Satz „ein neuer Zugangs-Code ist
 * entstanden" und danach die Karte damit.
 */
const CODE_ORT_HANDLAGER = "1100-1100-1100-1100-1100-1100-1100";
const CODE_ORT_RTW = "2200-2200-2200-2200-2200-2200-2200";
const CODE_ORT_KTW = "3300-3300-3300-3300-3300-3300-3300";
const CODE_ORT_MTW = "4400-4400-4400-4400-4400-4400-4400";
const CODE_ORT_TASCHE = "5500-5500-5500-5500-5500-5500-5500";
/** Ein Schrank im Handlager (IDA-295): fuehrt auf die Artikel, die dort liegen. */
const CODE_ORT_SCHRANK = "6600-6600-6600-6600-6600-6600-6600";

const A = {
  kompresse: "art-kompresse-10x10",
  mullbinde: "art-mullbinde-6",
  verbandpaeckchen: "art-verbandpaeckchen-m",
  dreiecktuch: "art-dreiecktuch",
  nacl: "art-nacl-500",
  ringer: "art-ringer-500",
  handschuh: "art-handschuh-m",
  desinfektion: "art-desinfektion-250",
  rettungsdecke: "art-rettungsdecke",
  o2maske: "art-o2-maske",
  bzstreifen: "art-bz-teststreifen",
  pflaster: "art-pflasterset",
} as const;

/* ── Zeitrechnung ────────────────────────────────────────────────────────── */

const TAG_MS = 86_400_000;

/** Ein um `tage` verschobener Zeitpunkt. */
const vor = (jetzt: Date, tage: number): Date => new Date(jetzt.getTime() - tage * TAG_MS);

/** "YYYY-MM-DD" in ZEITZONE, um `tage` verschoben — fuer `geraete.mtk_faellig`
 *  und `geraete.ablaufdatum`. Ueber `heuteIso`, nie ueber lokale Komponenten. */
const tagIso = (jetzt: Date, tage: number): string => heuteIso(new Date(jetzt.getTime() + tage * TAG_MS));

/** "YYYY-MM" in ZEITZONE, um `offset` Monate verschoben. Ueber `heuteIso`, damit
 *  die Zone dieselbe ist, gegen die `verfallStatus` spaeter rechnet. */
function monat(jetzt: Date, offset: number): string {
  const [jahr, m] = heuteIso(jetzt).split("-").map(Number);
  const gesamt = jahr * 12 + (m - 1) + offset;
  return `${Math.floor(gesamt / 12)}-${String((gesamt % 12) + 1).padStart(2, "0")}`;
}

/**
 * Die vier Verfallsmonate der Demodaten.
 *
 * ⚠️ GELB IST UEBER MONATSENDEN NICHT AN JEDEM TAG ERREICHBAR, und das ist keine
 * Nachlaessigkeit, sondern Arithmetik: das Gelb-Fenster ist
 * `(rotTage, gelbTage]`, also 25 Tage breit (31 < tage <= 56), waehrend zwei
 * aufeinanderfolgende Monatsenden 28 bis 31 Tage auseinanderliegen. Faellt das
 * naechste Monatsende auf Tag 30, liegt das uebernaechste bei 60 — das Fenster
 * wird uebersprungen. Deshalb wird gesucht statt gerechnet, und wenn nichts
 * passt, sagt das Protokoll es.
 *
 * DIE AMPELSTUFE GELB IST TROTZDEM IMMER BELEGT: `geraete.mtk_faellig`
 * (tagesgenau, Warnfenster 30 Tage), `bz_kontrollen` (Faelligkeit 31 Tage,
 * Warnfenster 5) und `o2_messungen` (35 % vom Nennfuelldruck) treffen sie
 * unabhaengig vom Kalendertag.
 */
function verfallsMonate(jetzt: Date): {
  abgelaufen: string; rot: string; gelb: string | null; gruen: string;
} {
  const schwellen = verfallSchwellen();
  let gelb: string | null = null;
  for (let offset = 1; offset <= 3 && gelb === null; offset++) {
    const kandidat = monat(jetzt, offset);
    if (verfallStatus(kandidat, schwellen, jetzt).ampel === "gelb") gelb = kandidat;
  }
  return {
    // Zwei Monate zurueck: sicher abgelaufen, unabhaengig vom Kalendertag.
    abgelaufen: monat(jetzt, -2),
    // Das Ende des LAUFENDEN Monats liegt nie mehr als 31 Tage voraus — also
    // immer rot und (bis zur letzten Sekunde) nicht abgelaufen.
    rot: monat(jetzt, 0),
    gelb,
    gruen: monat(jetzt, 14),
  };
}

/* ── Idempotenz-Helfer ───────────────────────────────────────────────────── */

/** Die bereits vorhandenen Primaerschluessel einer Tabelle. Filtert die
 *  Einfuegelisten, statt sie zu ueberschreiben. */
function vorhandeneIds(rows: { id: string }[]): Set<string> {
  return new Set(rows.map((r) => r.id));
}

/**
 * DRK-367 — ein Fixture-Name, den kein Geschwister schon traegt.
 *
 * ⚠️ DER SEED DARF AN DIESER STELLE NICHT MEHR EINFACH EINFUEGEN. Seit
 * `idx_lagerorte_name_je_parent` ist ein Schrankname unter seinem Elternort
 * eindeutig; wer lokal von Hand einen „GF-Schrank" angelegt hat, bekaeme sonst
 * beim naechsten `pnpm seed:lokal` einen UNIQUE-Verstoss — und der Lauf braeche
 * MITTENDRIN ab, weil dieser Abschnitt bewusst ohne Transaktion einfuegt. Aus
 * „idempotent und rein additiv" (CLAUDE.md) wuerde eine halb gefuellte
 * Datenbank (Befund von Codex zu PR #166).
 *
 * WARUM AUSWEICHEN UND NICHT UEBERSPRINGEN: die feste `id` des Fixtures haengt
 * an spaeteren Buchungen (`bu-zg-ringer-schrank1` und den DRK-297-Zeilen).
 * Liesse man die Zeile aus, brechen deren Fremdschluessel — derselbe Abbruch,
 * eine Stufe spaeter. Und WARUM NICHT DIE FREMDE ZEILE UMBENENNEN: ein Seed
 * fasst keine Daten an, die jemand selbst angelegt hat.
 *
 * Die Suche laeuft in JS und nicht in SQL, deshalb genuegt hier die einfache
 * Schleife — anders als in `0009_lagerorte_name_eindeutig.sql`, wo dieselbe
 * Frage als Mengenausdruck stehen muss.
 */
function freierOrtsname(belegt: Set<string>, wunsch: string): string {
  if (!belegt.has(normalisiereSchrankName(wunsch))) return wunsch;
  for (let n = 2; ; n++) {
    const kandidat = `${wunsch} (Seed ${n})`;
    if (!belegt.has(normalisiereSchrankName(kandidat))) return kandidat;
  }
}

/**
 * Hat dieser Vorgang schon gebucht? DAS Gate der Journalschreiber — eine feste
 * `id` genuegt hier nicht, weil die Schreibpfade ihre Zeilen-IDs selbst vergeben.
 */
function journalGebucht(db: DB, referenz: string): boolean {
  return db.select({ id: buchungen.id })
    .from(buchungen)
    .where(eq(buchungen.referenz, referenz))
    .get() !== undefined;
}

/* ── Der Seed ────────────────────────────────────────────────────────────── */

export async function seedLokalLagerbuch(db: DB): Promise<string[]> {
  const jetzt = new Date();
  const protokoll: string[] = [];
  const m = verfallsMonate(jetzt);
  /** Fuer Chargen, wenn heute kein Monatsende ins Gelb-Fenster faellt. */
  const gelbOderGruen = m.gelb ?? m.gruen;

  /* 1 ── Anzeigename fuer die verwaltungsseitigen Journalzeilen. */
  if (!vorhandeneIds(db.select({ id: users.id }).from(users).all()).has(SEED_SUB)) {
    db.insert(users).values({
      id: SEED_SUB, name: "Demo Verwaltung", email: "demo@localtest.me", lastLoginAt: jetzt,
    }).run();
  }

  /* 2 ── Vorlagen VOR Lagerorten: `lagerorte.template_id` zeigt rueckwaerts
   *      (`_db/schema.ts:39-41`), und `foreign_keys` ist ON. */
  const tplDa = vorhandeneIds(db.select({ id: fahrzeugTemplates.id }).from(fahrzeugTemplates).all());
  const neueTemplates = [
    { id: TPL_RTW, name: "RTW-Standardbeladung", aktiv: true, createdAt: vor(jetzt, 200) },
    { id: TPL_KTW, name: "KTW-Standardbeladung", aktiv: true, createdAt: vor(jetzt, 200) },
  ].filter((t) => !tplDa.has(t.id));
  for (const t of neueTemplates) db.insert(fahrzeugTemplates).values(t).run();

  /* 3 ── Artikel. */
  const artDa = vorhandeneIds(db.select({ id: artikel.id }).from(artikel).all());
  const artikelListe: {
    id: string; name: string; einheit: string; fach: string;
    mindestbestand: number; bestelltAt?: Date; kategorie?: string;
  }[] = [
    // `kategorie` (DRK-294) ist hier die Gruppe, `fach` bleibt, was die Alt-Daten
    // tragen. Die Rettungsdecke hat BEWUSST keine Kategorie: sie zeigt lokal,
    // dass ein Artikel ohne Kategorie durch keinen Kategorienfilter verschwindet.
    // Nur neue Zeilen bekommen sie — der Seed ist rein additiv und ueberschreibt
    // keinen vorhandenen Artikel.
    { id: A.kompresse, name: "Kompressen 10×10 cm, steril", einheit: "Pkg.", fach: "Verbandmaterial", mindestbestand: 20, kategorie: "Verbandmaterial" },
    { id: A.mullbinde, name: "Mullbinde 6 cm", einheit: "Stk.", fach: "Verbandmaterial", mindestbestand: 30, kategorie: "Verbandmaterial" },
    { id: A.verbandpaeckchen, name: "Verbandpäckchen mittel", einheit: "Stk.", fach: "Verbandmaterial", mindestbestand: 25, kategorie: "Verbandmaterial" },
    { id: A.dreiecktuch, name: "Dreiecktuch", einheit: "Stk.", fach: "Verbandmaterial", mindestbestand: 20, kategorie: "Verbandmaterial" },
    { id: A.nacl, name: "NaCl 0,9 % 500 ml", einheit: "Btl.", fach: "Infusion", mindestbestand: 10, kategorie: "Infusion" },
    { id: A.ringer, name: "Ringer-Lactat 500 ml", einheit: "Btl.", fach: "Infusion", mindestbestand: 8, kategorie: "Infusion" },
    { id: A.handschuh, name: "Einmalhandschuhe Gr. M", einheit: "Pkg.", fach: "Hygiene", mindestbestand: 15, kategorie: "Hygiene" },
    { id: A.desinfektion, name: "Händedesinfektion 250 ml", einheit: "Fl.", fach: "Hygiene", mindestbestand: 12, kategorie: "Hygiene" },
    { id: A.rettungsdecke, name: "Rettungsdecke gold/silber", einheit: "Stk.", fach: "Sonstiges", mindestbestand: 20 },
    { id: A.o2maske, name: "Sauerstoffmaske mit Reservoir", einheit: "Stk.", fach: "Sauerstoff", mindestbestand: 10, kategorie: "Sauerstoff" },
    // Bleibt unter Mindestbestand und NICHT bestellt → „unter Mindestbestand,
    // noch nicht bestellt" auf der Uebersicht und in der Bestellliste.
    { id: A.bzstreifen, name: "BZ-Teststreifen", einheit: "Dose", fach: "Diagnostik", mindestbestand: 5, kategorie: "Diagnostik" },
    // Unter Mindestbestand, aber BESTELLT — der zweite Zustand der Bestellliste.
    { id: A.pflaster, name: "Pflasterset sortiert", einheit: "Pkg.", fach: "Verbandmaterial", mindestbestand: 10, bestelltAt: vor(jetzt, 5), kategorie: "Verbandmaterial" },
  ].filter((a) => !artDa.has(a.id));
  for (const a of artikelListe) {
    db.insert(artikel).values({
      ...a, aktiv: true, bestelltAt: a.bestelltAt ?? null, kategorie: a.kategorie ?? null,
      createdAt: vor(jetzt, 200),
    }).run();
  }

  /* 4 ── Lagerorte. `handlager` kommt aus Migration 0003 und wird NUR benutzt —
   *      die Schränke unten verweisen per `parentId` darauf, die Wurzel muss
   *      also nicht extra eingefügt werden, nur schon existieren. */
  /* IDA-441 ── Fachpläne: wo welches Fach am Fahrzeug liegt. Der RTW zeigt alle Seiten — rechts
   *            läuft der Weg von hinten nach vorn, deshalb kommt „Fach 4" vor „Fach 3". */
  const fpDa = vorhandeneIds(db.select({ id: fachplaene.id }).from(fachplaene).all());
  for (const plan of [{ id: FP_RTW, name: "RTW" }, { id: FP_KTW, name: "KTW" }].filter((p) => !fpDa.has(p.id))) {
    db.insert(fachplaene).values({ ...plan, createdAt: vor(jetzt, 200) }).run();
  }
  const fachDa = vorhandeneIds(db.select({ id: faecher.id }).from(faecher).all());
  const faecherListe = [
    { id: "fa-rtw-1", fachplanId: FP_RTW, name: "Fach 1 – Verbandmaterial", seite: "links" as const, reihenfolge: 1 },
    { id: "fa-rtw-2", fachplanId: FP_RTW, name: "Fach 2 – Infusion", seite: "links" as const, reihenfolge: 2 },
    { id: "fa-rtw-heck", fachplanId: FP_RTW, name: "Heck – Geräte", seite: "heck" as const, reihenfolge: 1 },
    { id: "fa-rtw-3", fachplanId: FP_RTW, name: "Fach 3 – Hygiene", seite: "rechts" as const, reihenfolge: 1 },
    { id: "fa-rtw-4", fachplanId: FP_RTW, name: "Fach 4 – Sauerstoff", seite: "rechts" as const, reihenfolge: 2 },
    { id: "fa-rtw-5", fachplanId: FP_RTW, name: "Fach 5 – Diagnostik", seite: "innen" as const, reihenfolge: 1 },
    { id: "fa-rtw-o2", fachplanId: FP_RTW, name: "Innen – O₂-Halterung", seite: "innen" as const, reihenfolge: 2 },
    { id: "fa-rtw-ruck", fachplanId: FP_RTW, name: "Notfallrucksack", seite: "tragbar" as const, reihenfolge: 1 },
    { id: "fa-ktw-1", fachplanId: FP_KTW, name: "Fach 1 – Verbandmaterial", seite: "links" as const, reihenfolge: 1 },
    { id: "fa-ktw-2", fachplanId: FP_KTW, name: "Fach 2 – Hygiene", seite: "links" as const, reihenfolge: 2 },
    { id: "fa-ktw-3", fachplanId: FP_KTW, name: "Fach 3 – Sonstiges", seite: "rechts" as const, reihenfolge: 1 },
  ].filter((f) => !fachDa.has(f.id));
  for (const f of faecherListe) db.insert(faecher).values(f).run();
  // IDA-540: der Notfallrucksack ist eine Tasche mit eigenem Umriss; er steht im RTW innen hinten.
  const rucksack = TASCHEN_FAECHER.rucksack
    .map((f, i) => ({
      id: `fa-rtw-ruck-${i + 1}`, fachplanId: FP_RTW, name: nameInTasche("Notfallrucksack", f.name), seite: "tragbar" as const,
      reihenfolge: i + 2, schritt: i, tascheId: "fa-rtw-ruck", ...f.kasten,
    }))
    .filter((f) => !fachDa.has(f.id));
  if (rucksack.length === TASCHEN_FAECHER.rucksack.length) {
    db.update(faecher).set({ umriss: "rucksack", x: 6, y: 5, breite: 6, hoehe: 4 }).where(eq(faecher.id, "fa-rtw-ruck")).run();
    db.update(faecher).set({ x: 12, y: 5, breite: 4, hoehe: 4 }).where(eq(faecher.id, "fa-rtw-5")).run();
    db.update(faecher).set({ x: 16, y: 5, breite: 6, hoehe: 4 }).where(eq(faecher.id, "fa-rtw-o2")).run();
    for (const f of rucksack) db.insert(faecher).values(f).run();
  }

  const ortDa = vorhandeneIds(db.select({ id: lagerorte.id }).from(lagerorte).all());
  // Nur Kinder: `idx_lagerorte_name_je_parent` deckt ausschliesslich Orte mit
  // `parent_id`, Fahrzeug- und Wurzelnamen bleiben unberuehrt.
  const ortsnamenDa = new Set(
    db.select({ name: lagerorte.name, parentId: lagerorte.parentId }).from(lagerorte).all()
      .filter((o) => o.parentId !== null)
      .map((o) => normalisiereSchrankName(o.name)),
  );
  const orteListe = [
    { id: LAGER_KELLER, name: "Lager Keller", typ: "lager" as const, kennung: null, templateId: null },
    { id: RTW, name: "RTW 1", typ: "fahrzeug" as const, kennung: "HN-DRK-1101",
      templateId: TPL_RTW, einheitenart: "fahrzeug" as const, fachplanId: FP_RTW },
    { id: KTW, name: "KTW 1", typ: "fahrzeug" as const, kennung: "HN-DRK-1201",
      templateId: TPL_KTW, einheitenart: "fahrzeug" as const, fachplanId: FP_KTW },
    // Ohne Vorlage: individuell gepacktes Fahrzeug, Soll von Hand gepflegt.
    { id: MTW, name: "MTW 1", typ: "fahrzeug" as const, kennung: "HN-DRK-1401",
      templateId: null, einheitenart: "fahrzeug" as const },
    /*
     * DRK-309 — DIE TASCHE IST EIN `typ: "fahrzeug"`, UND DAS IST KEIN
     * Tippfehler. `typ` trennt den Ort vom beweglichen Bestandsträger, die
     * Art trennt Träger von Träger; die Begründung steht an der Spalte
     * (`_db/schema.ts`). Ohne den `typ` bekäme die Tasche kein Soll, keinen
     * Check und keine Buchung.
     *
     * ⚠️ OHNE KENNUNG, und das ist der fachliche Punkt der Zeile: eine
     * Tasche trägt kein Kennzeichen. Wer die Liste nur mit Fahrzeugen
     * geseedet sieht, hält `kennung` für die zweite Überschrift jeder Zeile.
     */
    { id: TASCHE_SAN, name: "Sanitätstasche 1", typ: "fahrzeug" as const,
      kennung: null, templateId: null, einheitenart: "tasche" as const },
    /*
     * ⚠️ DIESE ZEILE HAT ABSICHTLICH KEINE `einheitenart`. Sie ist der
     * Zwischenstand aus Migration 0010 in Reinform — siehe die Begründung an
     * `RUCKSACK_OFFEN`. Wer sie „vervollständigt", nimmt der lokalen Umgebung
     * den einzigen Fall, an dem sich der Nachtrag ausprobieren lässt.
     */
    { id: RUCKSACK_OFFEN, name: "Rucksack Betreuung", typ: "fahrzeug" as const,
      kennung: null, templateId: null, einheitenart: null },
    { id: SCHRANK_1, name: "Schrank 1 (Helfer)", typ: "lager" as const,
      parentId: HANDLAGER_ID, sortierung: 10, zugangshinweis: null },
    { id: SCHRANK_2, name: "Schrank 2 (Helfer)", typ: "lager" as const,
      parentId: HANDLAGER_ID, sortierung: 20, zugangshinweis: null },
    // Der Fall, um den es in DRK-297 geht: ein Ort, an den man nicht einfach
    // herangeht.
    { id: SCHRANK_GF, name: "GF-Schrank", typ: "lager" as const,
      parentId: HANDLAGER_ID, sortierung: 90,
      zugangshinweis: "Zugang nur über die GF — LvD anrufen" },
  ].filter((o) => !ortDa.has(o.id));
  for (const o of orteListe) {
    // `freierOrtsname` weicht nur bei Schraenken aus — und `ortsnamenDa` waechst
    // mit, sonst kollidierten zwei Fixtures derselben Liste miteinander.
    const name = "parentId" in o ? freierOrtsname(ortsnamenDa, o.name) : o.name;
    if ("parentId" in o) ortsnamenDa.add(normalisiereSchrankName(name));
    db.insert(lagerorte).values({ ...o, name, aktiv: true }).run();
    if (name !== o.name) {
      protokoll.push(
        `  Lagerort „${o.name}" heißt im Seed „${name}" — der Name war schon vergeben.`,
      );
    }
  }

  /* 5 ── Vorlagen-Positionen. Je Artikel GENAU EINE Position — der Check
   *      gruppiert seine Ergebnisse je Artikel, nicht je Position (§5.7.1); mit
   *      einer Position je Artikel bleibt das lokal lesbar. Zwei RTW-Positionen
   *      tragen „immer zaehlen" (IDA-223), damit der Kurzcheck sie zeigt. */
  const tpDa = vorhandeneIds(db.select({ id: templatePositionen.id }).from(templatePositionen).all());
  const tpListe = [
    { id: "tp-rtw-01", templateId: TPL_RTW, fachLabel: "Fach 1 – Verbandmaterial", sort: 10, artikelId: A.kompresse, soll: 10 },
    { id: "tp-rtw-02", templateId: TPL_RTW, fachLabel: "Fach 1 – Verbandmaterial", sort: 20, artikelId: A.mullbinde, soll: 20 },
    { id: "tp-rtw-03", templateId: TPL_RTW, fachLabel: "Fach 1 – Verbandmaterial", sort: 30, artikelId: A.verbandpaeckchen, soll: 8 },
    { id: "tp-rtw-04", templateId: TPL_RTW, fachLabel: "Fach 1 – Verbandmaterial", sort: 40, artikelId: A.dreiecktuch, soll: 6 },
    { id: "tp-rtw-05", templateId: TPL_RTW, fachLabel: "Fach 2 – Infusion", sort: 10, artikelId: A.nacl, soll: 4 },
    { id: "tp-rtw-06", templateId: TPL_RTW, fachLabel: "Fach 2 – Infusion", sort: 20, artikelId: A.ringer, soll: 2 },
    { id: "tp-rtw-07", templateId: TPL_RTW, fachLabel: "Fach 3 – Hygiene", sort: 10, artikelId: A.handschuh, soll: 4, immerZaehlen: true, sollMax: 6 },
    { id: "tp-rtw-08", templateId: TPL_RTW, fachLabel: "Fach 3 – Hygiene", sort: 20, artikelId: A.desinfektion, soll: 2 },
    { id: "tp-rtw-09", templateId: TPL_RTW, fachLabel: "Fach 4 – Sauerstoff", sort: 10, artikelId: A.o2maske, soll: 4, immerZaehlen: true },
    { id: "tp-rtw-10", templateId: TPL_RTW, fachLabel: "Fach 5 – Diagnostik", sort: 10, artikelId: A.bzstreifen, soll: 1 },
    { id: "tp-rtw-11", templateId: TPL_RTW, fachLabel: "Notfallrucksack – Deckelfach", sort: 10, artikelId: A.pflaster, soll: 1 },
    { id: "tp-rtw-12", templateId: TPL_RTW, fachLabel: "Notfallrucksack – Vorderfach", sort: 10, artikelId: A.rettungsdecke, soll: 2 },
    { id: "tp-ktw-01", templateId: TPL_KTW, fachLabel: "Fach 1 – Verbandmaterial", sort: 10, artikelId: A.kompresse, soll: 6 },
    { id: "tp-ktw-02", templateId: TPL_KTW, fachLabel: "Fach 1 – Verbandmaterial", sort: 20, artikelId: A.mullbinde, soll: 10 },
    { id: "tp-ktw-03", templateId: TPL_KTW, fachLabel: "Fach 1 – Verbandmaterial", sort: 30, artikelId: A.dreiecktuch, soll: 4 },
    { id: "tp-ktw-04", templateId: TPL_KTW, fachLabel: "Fach 2 – Hygiene", sort: 10, artikelId: A.handschuh, soll: 3 },
    { id: "tp-ktw-05", templateId: TPL_KTW, fachLabel: "Fach 2 – Hygiene", sort: 20, artikelId: A.desinfektion, soll: 1 },
    { id: "tp-ktw-06", templateId: TPL_KTW, fachLabel: "Fach 3 – Sonstiges", sort: 10, artikelId: A.rettungsdecke, soll: 4 },
  ].filter((p) => !tpDa.has(p.id));
  for (const p of tpListe) db.insert(templatePositionen).values(p).run();

  /* 6 ── Soll-Positionen. RTW und KTW ueber den Vorlagen-Sync (er setzt
   *      `template_position_id`; direkt eingefuegte Zeilen legte der erste echte
   *      Sync ein zweites Mal an). Der MTW hat keine Vorlage — seine zwei Zeilen
   *      sind manuell und tragen deshalb feste IDs. */
  const syncRtw = syncFahrzeugTemplate(db, RTW);
  const syncKtw = syncFahrzeugTemplate(db, KTW);

  const spDa = vorhandeneIds(db.select({ id: sollPositionen.id }).from(sollPositionen).all());
  const spListe = [
    { id: "sp-mtw-01", fahrzeugId: MTW, fachLabel: "Materialkiste", sort: 10, artikelId: A.rettungsdecke, soll: 10 },
    { id: "sp-mtw-02", fahrzeugId: MTW, fachLabel: "Materialkiste", sort: 20, artikelId: A.handschuh, soll: 2 },
    /*
     * DRK-309 — DIE TASCHE BEKOMMT EIN SOLL, sonst belegt der Seed nur, dass
     * sie sich ANLEGEN laesst. Das Akzeptanzkriterium des Tickets ist aber,
     * dass die Bestands- und Checklistenablaeufe fuer sie NUTZBAR sind: ohne
     * Soll druckt ihre Checkliste ein leeres Blatt, und die Liste zeigt
     * „0 Positionen" — beides sieht aus wie eine Einheit, an der noch nichts
     * geht. Ihre Faecher heissen nach Taschenfaechern, nicht nach Fahrzeug-
     * faechern; die Beschriftung ist frei und genau dafuer da.
     */
    { id: "sp-tasche-01", fahrzeugId: TASCHE_SAN, fachLabel: "Außentasche",
      sort: 10, artikelId: A.handschuh, soll: 4 },
    { id: "sp-tasche-02", fahrzeugId: TASCHE_SAN, fachLabel: "Außentasche",
      sort: 20, artikelId: A.desinfektion, soll: 1 },
    { id: "sp-tasche-03", fahrzeugId: TASCHE_SAN, fachLabel: "Hauptfach",
      sort: 10, artikelId: A.kompresse, soll: 6 },
    { id: "sp-tasche-04", fahrzeugId: TASCHE_SAN, fachLabel: "Hauptfach",
      sort: 20, artikelId: A.dreiecktuch, soll: 2 },
  ].filter((p) => !spDa.has(p.id));
  for (const p of spListe) {
    db.insert(sollPositionen).values({
      ...p, templatePositionId: null, ueberschrieben: false, entfernt: false,
    }).run();
  }

  /* 7 ── Chargen. Die Ampelstufen stehen im Namen der Konstanten, nicht in
   *      einem Kommentar an der Zeile. */
  const chDa = vorhandeneIds(db.select({ id: chargen.id }).from(chargen).all());
  const chargenListe = [
    { id: "ch-kompresse-alt", artikelId: A.kompresse, chargenNr: "K-2024-118", verfall: m.abgelaufen },
    { id: "ch-kompresse-bald", artikelId: A.kompresse, chargenNr: "K-2025-204", verfall: m.rot },
    { id: "ch-kompresse-gut", artikelId: A.kompresse, chargenNr: "K-2026-071", verfall: m.gruen },
    { id: "ch-mullbinde-bald", artikelId: A.mullbinde, chargenNr: "M-2025-330", verfall: gelbOderGruen },
    { id: "ch-mullbinde-gut", artikelId: A.mullbinde, chargenNr: "M-2026-012", verfall: m.gruen },
    { id: "ch-verbandpaeckchen-gut", artikelId: A.verbandpaeckchen, chargenNr: "VP-2026-004", verfall: m.gruen },
    { id: "ch-dreiecktuch-ohne", artikelId: A.dreiecktuch, chargenNr: CHARGE_OHNE_VERFALL, verfall: PSEUDO_VERFALL },
    { id: "ch-nacl-bald", artikelId: A.nacl, chargenNr: "N-2025-877", verfall: m.rot },
    { id: "ch-nacl-gut", artikelId: A.nacl, chargenNr: "N-2026-140", verfall: m.gruen },
    { id: "ch-ringer-gut", artikelId: A.ringer, chargenNr: "R-2026-055", verfall: m.gruen },
    { id: "ch-handschuh-gut", artikelId: A.handschuh, chargenNr: "H-2026-901", verfall: m.gruen },
    { id: "ch-desinfektion-bald", artikelId: A.desinfektion, chargenNr: "D-2025-660", verfall: gelbOderGruen },
    { id: "ch-rettungsdecke-ohne", artikelId: A.rettungsdecke, chargenNr: CHARGE_OHNE_VERFALL, verfall: PSEUDO_VERFALL },
    { id: "ch-o2maske-ohne", artikelId: A.o2maske, chargenNr: CHARGE_OHNE_VERFALL, verfall: PSEUDO_VERFALL },
    { id: "ch-bzstreifen-bald", artikelId: A.bzstreifen, chargenNr: "BZ-2025-018", verfall: m.rot },
    { id: "ch-pflaster-gut", artikelId: A.pflaster, chargenNr: "P-2026-233", verfall: m.gruen },
    // DRK-297 — der Kernfall: eine Charge, die an ZWEI Orten liegt (Schrank 1
    // UND MTW, s. Block 12b). Ringer-Lactat ist an keinem Schreibpfad sonst
    // beteiligt, der aus dem Handlager-Bereich zieht — die Verteilung bleibt
    // damit ausschliesslich das Ergebnis DIESER Umlagerung, nachvollziehbar.
    //
    // ⚠️ VERFALL BEWUSST NIEDRIGER ALS `ch-ringer-gut` (nicht derselbe Wert):
    // Block 10 (RTW-Check) laesst `korrekturAufLagerort` bei `diff > 0` die
    // JUENGSTE Charge des Artikels waehlen — OHNE Lagerortbezug (§5.3.3). Bei
    // gleichem Verfall UND gleicher `createdAt` entscheidet der Tie-Break auf
    // `id`, und "ch-ringer-schrank1" > "ch-ringer-gut" haette dort gewonnen —
    // gemessen: der RTW bekaeme dann zusaetzlich 2 Stück dieser Charge, ein
    // DRITTER, ungewollter Ort. Ein klar niedrigerer Verfall haelt
    // "ch-ringer-gut" eindeutig vorn.
    { id: "ch-ringer-schrank1", artikelId: A.ringer, chargenNr: "R-2026-190", verfall: m.rot },
    // DRK-297 — der zweite Kernfall: eine Charge AUSSCHLIESSLICH im
    // GF-Schrank, also an einem Ort mit Zugangshinweis. Sauerstoffmasken sind
    // ebenfalls an keinem Schreibpfad beteiligt, der aus dem Bereich zieht.
    { id: "ch-o2maske-gf", artikelId: A.o2maske, chargenNr: "O2M-2026-777", verfall: m.gruen },
    // ⚠️ DIE ZWEITE ABGELAUFENE CHARGE, und sie wird unten VOLLSTAENDIG
    //    ausgesondert (DRK-344). `ch-kompresse-alt` bleibt unangetastet — die
    //    Verfallsliste braucht weiter einen Fall zum Anfassen; diese hier braucht
    //    das Journal, damit die Vorgangsart „Aussonderung“ überhaupt auf dem
    //    Schirm steht.
    //
    // ⚠️ DER ARTIKEL IST MIT BEDACHT GEWAEHLT: `pflaster` kommt in KEINEM
    //    `fefoAbbuchung`-Block und in KEINER Fahrzeugvorlage vor. FEFO zieht die
    //    am fruehesten ablaufende Charge zuerst — eine neue abgelaufene Charge an
    //    einem entnommenen Artikel aenderte also still, WORAUS die Demo-Entnahmen
    //    gebucht werden. Gemessen an `verbandpaeckchen`: der Bestand lief negativ,
    //    und `seedLokal.test.ts` fing es. Am Fahrzeug waere es harmloser —
    //    `korrekturAufLagerort` waehlt bei positivem Abgleich die JUENGSTE Charge —,
    //    aber „harmloser" ist kein Grund, es darauf ankommen zu lassen.
    { id: "ch-pflaster-alt", artikelId: A.pflaster, chargenNr: "P-2024-091", verfall: m.abgelaufen },
    // DRK-339 — DER FALL DIESES TICKETS: eine ABGELAUFENE Charge, die an ZWEI
    // Orten des Handlagers liegt (Schrank 1 UND GF-Schrank, Block 8). Erst
    // damit hat die Verfallsliste lokal eine Zeile, an der sich der Ort
    // ueberhaupt WAEHLEN laesst — die uebrigen abgelaufenen Chargen liegen an
    // genau einem Ort, und dort gibt es nichts zu entscheiden.
    //
    // ⚠️ DERSELBE ARTIKEL AUS DEMSELBEN GRUND WIE `ch-o2maske-gf`: die
    // Sauerstoffmaske ist an keinem Schreibpfad beteiligt, der aus dem
    // Handlager-Bereich zieht. FEFO nimmt die am fruehesten ablaufende Charge
    // zuerst — eine neue abgelaufene Charge an einem ENTNOMMENEN Artikel
    // aenderte still, woraus die Demo-Entnahmen gebucht werden (die Lehre steht
    // bei `ch-pflaster-alt`). Und `korrekturAufLagerort` waehlt bei positivem
    // Abgleich die JUENGSTE Charge; eine abgelaufene ist nie die juengste.
    { id: "ch-o2maske-alt", artikelId: A.o2maske, chargenNr: "O2M-2024-310", verfall: m.abgelaufen },
  ].filter((c) => !chDa.has(c.id));
  for (const c of chargenListe) {
    db.insert(chargen).values({ ...c, createdAt: vor(jetzt, 150) }).run();
  }

  /* 8 ── Wareneingang. DIREKT und mit FESTEN Buchungs-IDs — die einzige
   *      Buchungsart, die ihren Bestand selbst erzeugt, und die einzige
   *      Gelegenheit, das Journal ueber mehrere Monate zu strecken.
   *
   *      `lagerortId` ist OPTIONAL und faellt auf den Handlager zurueck — die
   *      beiden DRK-297-Zeilen (Ringer nach Schrank 1, Sauerstoffmaske nach
   *      GF-Schrank) buchen bewusst direkt IN einen Schrank, nicht in den
   *      Handlager mit anschliessender Umlagerung: es ist Erstbestand, kein
   *      Transfer aus dem Handlager. */
  const zugaenge: {
    id: string; chargeId: string; artikelId: string; menge: number; vorTagen: number;
    lagerortId?: string;
  }[] = [
    { id: "bu-zg-kompresse-alt", chargeId: "ch-kompresse-alt", artikelId: A.kompresse, menge: 45, vorTagen: 140 },
    { id: "bu-zg-kompresse-bald", chargeId: "ch-kompresse-bald", artikelId: A.kompresse, menge: 40, vorTagen: 90 },
    { id: "bu-zg-kompresse-gut", chargeId: "ch-kompresse-gut", artikelId: A.kompresse, menge: 60, vorTagen: 25 },
    { id: "bu-zg-mullbinde-bald", chargeId: "ch-mullbinde-bald", artikelId: A.mullbinde, menge: 50, vorTagen: 120 },
    { id: "bu-zg-mullbinde-gut", chargeId: "ch-mullbinde-gut", artikelId: A.mullbinde, menge: 80, vorTagen: 20 },
    { id: "bu-zg-verbandpaeckchen", chargeId: "ch-verbandpaeckchen-gut", artikelId: A.verbandpaeckchen, menge: 40, vorTagen: 60 },
    { id: "bu-zg-dreiecktuch", chargeId: "ch-dreiecktuch-ohne", artikelId: A.dreiecktuch, menge: 60, vorTagen: 130 },
    { id: "bu-zg-nacl-bald", chargeId: "ch-nacl-bald", artikelId: A.nacl, menge: 12, vorTagen: 110 },
    { id: "bu-zg-nacl-gut", chargeId: "ch-nacl-gut", artikelId: A.nacl, menge: 30, vorTagen: 18 },
    { id: "bu-zg-ringer", chargeId: "ch-ringer-gut", artikelId: A.ringer, menge: 20, vorTagen: 40 },
    { id: "bu-zg-handschuh", chargeId: "ch-handschuh-gut", artikelId: A.handschuh, menge: 40, vorTagen: 35 },
    { id: "bu-zg-desinfektion", chargeId: "ch-desinfektion-bald", artikelId: A.desinfektion, menge: 18, vorTagen: 100 },
    { id: "bu-zg-rettungsdecke", chargeId: "ch-rettungsdecke-ohne", artikelId: A.rettungsdecke, menge: 80, vorTagen: 75 },
    { id: "bu-zg-o2maske", chargeId: "ch-o2maske-ohne", artikelId: A.o2maske, menge: 25, vorTagen: 55 },
    { id: "bu-zg-bzstreifen", chargeId: "ch-bzstreifen-bald", artikelId: A.bzstreifen, menge: 3, vorTagen: 95 },
    { id: "bu-zg-pflaster", chargeId: "ch-pflaster-gut", artikelId: A.pflaster, menge: 4, vorTagen: 12 },
    // DRK-297 — Erstbestand direkt in Schrank 1; ein Teil davon wandert unten
    // (Block 12b) per `umlagerung` weiter in den MTW. Die Charge liegt danach
    // an ZWEI Orten.
    { id: "bu-zg-ringer-schrank1", chargeId: "ch-ringer-schrank1", artikelId: A.ringer, menge: 16, vorTagen: 15, lagerortId: SCHRANK_1 },
    // DRK-297 — Erstbestand AUSSCHLIESSLICH im GF-Schrank. Es gibt bewusst
    // keine weitere Buchung fuer diese Charge.
    { id: "bu-zg-o2maske-gf", chargeId: "ch-o2maske-gf", artikelId: A.o2maske, menge: 8, vorTagen: 10, lagerortId: SCHRANK_GF },
    // DRK-339 — dieselbe abgelaufene Charge an ZWEI Orten. ⚠️ 3 und 5, nicht
    // 4 und 4: verschiedene Zahlen, von denen keine das Doppelte der anderen
    // ist — sonst laege eine Zusicherung versehentlich richtig.
    { id: "bu-zg-o2maske-alt-s1", chargeId: "ch-o2maske-alt", artikelId: A.o2maske, menge: 3, vorTagen: 170, lagerortId: SCHRANK_1 },
    { id: "bu-zg-o2maske-alt-gf", chargeId: "ch-o2maske-alt", artikelId: A.o2maske, menge: 5, vorTagen: 170, lagerortId: SCHRANK_GF },
    { id: "bu-zg-pflaster-alt", chargeId: "ch-pflaster-alt", artikelId: A.pflaster, menge: 8, vorTagen: 150 },
  ];
  const buDa = vorhandeneIds(db.select({ id: buchungen.id }).from(buchungen).all());
  for (const z of zugaenge.filter((z) => !buDa.has(z.id))) {
    db.insert(buchungen).values({
      id: z.id, ts: vor(jetzt, z.vorTagen), typ: "zugang",
      artikelId: z.artikelId, chargeId: z.chargeId, lagerortId: z.lagerortId ?? HANDLAGER_ID,
      menge: z.menge, quelleTyp: "oidc", quelleId: SEED_SUB,
      referenz: null, kommentar: "Wareneingang (Demodaten)",
    }).run();
  }

  /* 9 ── Entnahmen aus dem Handlager — ueber `fefoAbbuchung`, damit die
   *      Verteilung ueber die Chargen die echte FEFO-Reihenfolge hat. */
  const REF_SANI = "seed:entnahme-sanitaetsdienst";
  if (!journalGebucht(db, REF_SANI)) {
    db.transaction((tx) => {
      for (const [artikelId, menge] of [
        [A.kompresse, 12], [A.mullbinde, 15], [A.handschuh, 6], [A.desinfektion, 3],
      ] as const) {
        fefoAbbuchungImBereich(tx, {
          artikelId, menge, quelle: { quelleTyp: "token", quelleId: CODE_HELFER },
          kommentar: "Sanitätsdienst Stadtfest", referenz: REF_SANI,
        });
      }
    });
  }

  const REF_UEBUNG = "seed:entnahme-uebungsdienst";
  if (!journalGebucht(db, REF_UEBUNG)) {
    db.transaction((tx) => {
      for (const [artikelId, menge] of [[A.verbandpaeckchen, 5], [A.nacl, 2]] as const) {
        fefoAbbuchungImBereich(tx, {
          artikelId, menge, quelle: QUELLE_OIDC,
          kommentar: "Übungsdienst Gruppe 2", referenz: REF_UEBUNG,
        });
      }
    });
  }

  /* 10 ── Der abgeschlossene RTW-Check. Er ist der Grund, aus dem der RTW seinen
   *       Bestand hat: erst `korrekturAufLagerort` auf die GEZAEHLTE Menge (I4),
   *       dann `umlagerung` fuer die Nachfuellung aus dem Handlager — genau die
   *       Reihenfolge aus `checkAbschluss` (`_actions/check.ts`). Das Ergebnis-JSON wird aus
   *       den TATSAECHLICHEN Rueckgabewerten gebaut, nicht erfunden.
   *
   *       ⚠️ Idempotenzgate ist die Referenz `check:<fester Id>`, nicht die
   *       Check-Zeile: die Buchungen entstehen VOR ihr. */
  const REF_CHECK_RTW = `check:${CHECK_RTW}`;
  const gezaehltRtw: Record<string, number> = {
    [A.kompresse]: 4, [A.mullbinde]: 8, [A.verbandpaeckchen]: 3, [A.dreiecktuch]: 6,
    [A.nacl]: 1, [A.ringer]: 2, [A.handschuh]: 2, [A.desinfektion]: 0,
    [A.o2maske]: 4, [A.bzstreifen]: 1,
  };
  const nachfuellRtw: Record<string, number> = {
    [A.kompresse]: 6, [A.mullbinde]: 6, [A.verbandpaeckchen]: 5, [A.nacl]: 3, [A.handschuh]: 2,
  };
  const checkAbgeschlossenAm = vor(jetzt, 3);

  if (!journalGebucht(db, REF_CHECK_RTW)) {
    const sollRtw = db.select().from(sollPositionen)
      .where(eq(sollPositionen.fahrzeugId, RTW)).all()
      .filter((s) => !s.entfernt);

    const quelle: Quelle = { quelleTyp: "token", quelleId: CODE_RTW };
    const artikelErgebnis: Record<string, unknown>[] = [];

    db.transaction((tx) => {
      for (const s of sollRtw) {
        const ist = gezaehltRtw[s.artikelId] ?? 0;
        const { diff } = korrekturAufLagerort(tx, {
          artikelId: s.artikelId, lagerortId: RTW, istMenge: ist,
          quelle, kommentar: CHECK_ABGLEICH, referenz: REF_CHECK_RTW,
        });
        const gewuenscht = nachfuellRtw[s.artikelId] ?? 0;
        const gebucht = gewuenscht > 0
          ? umlagerungAusBereich(tx, {
              artikelId: s.artikelId, menge: gewuenscht,
              vonBereich: handlagerOrte(tx), nachLagerortId: RTW,
              quelle, kommentar: CHECK_NACHFUELLUNG, referenz: REF_CHECK_RTW,
            }).umgelagert
          : 0;
        artikelErgebnis.push({
          artikelId: s.artikelId, positionen: 1, sollSumme: s.soll, istSumme: ist,
          recordedVorher: ist - diff, korrektur: diff,
          nachfuellGewuenscht: gewuenscht, nachfuellGebucht: gebucht,
        });
      }

      /* Der im Fahrzeug GEMELDETE Verfall — die Kompensation aus §4.11. Sie ist
       * kein Beiwerk: weil `korrekturAufLagerort` die Charge raet, ist „wann
       * laeuft das Zeug im RTW ab?" ueber Chargen NICHT beantwortbar. */
      setzeVerfall(tx, { lagerortId: RTW, artikelId: A.kompresse, verfall: m.rot, quelle, jetzt: checkAbgeschlossenAm });
      setzeVerfall(tx, { lagerortId: RTW, artikelId: A.nacl, verfall: gelbOderGruen, quelle, jetzt: checkAbgeschlossenAm });
      setzeVerfall(tx, { lagerortId: RTW, artikelId: A.mullbinde, verfall: m.gruen, quelle, jetzt: checkAbgeschlossenAm });

      tx.insert(checks).values({
        id: CHECK_RTW, fahrzeugId: RTW, quelleTyp: "token", quelleId: CODE_RTW,
        startedAt: new Date(checkAbgeschlossenAm.getTime() - 1_500_000),
        completedAt: checkAbgeschlossenAm,
        // Feldnamen und `version: 2` wie `schreibeCheckZeile` (`checkAbschluss`) — sie sind
        // Vertrag; ein umbenanntes Feld macht jede Auswertung stumm 0 (§4.10).
        ergebnis: JSON.stringify({
          version: 2,
          positionen: sollRtw.map((s) => ({
            sollPositionId: s.id, artikelId: s.artikelId, soll: s.soll,
            ist: gezaehltRtw[s.artikelId] ?? 0,
          })),
          artikel: artikelErgebnis,
          geraete: [
            { geraetId: "ger-defi-rtw1", vorhanden: true, zustand: "In Ordnung", bemerkung: null },
            { geraetId: "ger-absaug-rtw1", vorhanden: true, zustand: "Gebrauchsspuren", bemerkung: "Saugleistung prüfen" },
          ],
          flaschen: [
            { flascheId: "o2-rtw1-a", druckBar: 70, nennfuelldruckBar: 200 },
            { flascheId: "o2-rtw1-b", druckBar: 40, nennfuelldruckBar: 200 },
          ],
          verfall: [
            { artikelId: A.kompresse, verfall: m.rot, ampel: "rot", abgelaufen: false },
            { artikelId: A.nacl, verfall: gelbOderGruen, ampel: m.gelb ? "gelb" : "gruen", abgelaufen: false },
            { artikelId: A.mullbinde, verfall: m.gruen, ampel: "gruen", abgelaufen: false },
          ],
        }),
      }).run();
    });
  }

  /* 11 ── KTW: vollstaendig bestueckt ueber `umlagerung` (keine geratene Charge,
   *        die Verfalls-Provenienz wandert mit) — und ein OFFENER Check dazu.
   *        Offene Checks erzeugt `check.ts` heute nie, das Schema sieht die
   *        Bauform aber ausdruecklich vor (`completed_at IS NULL`, §4.4). */
  const REF_KTW = "seed:nachfuellung-ktw1";
  if (!journalGebucht(db, REF_KTW)) {
    db.transaction((tx) => {
      for (const [artikelId, menge] of [
        [A.kompresse, 6], [A.mullbinde, 10], [A.dreiecktuch, 4],
        [A.handschuh, 3], [A.desinfektion, 1], [A.rettungsdecke, 4],
      ] as const) {
        umlagerungAusBereich(tx, {
          artikelId, menge, vonBereich: handlagerOrte(tx), nachLagerortId: KTW,
          quelle: QUELLE_OIDC, kommentar: "Erstbestückung KTW 1", referenz: REF_KTW,
        });
      }
      setzeVerfall(tx, { lagerortId: KTW, artikelId: A.mullbinde, verfall: gelbOderGruen, quelle: QUELLE_OIDC, jetzt });
    });
  }
  if (db.select({ id: checks.id }).from(checks).where(eq(checks.id, CHECK_KTW)).get() === undefined) {
    db.insert(checks).values({
      id: CHECK_KTW, fahrzeugId: KTW, quelleTyp: "token", quelleId: CODE_HELFER,
      startedAt: new Date(jetzt.getTime() - 3_600_000), completedAt: null, ergebnis: null,
    }).run();
  }

  /* 12 ── MTW: individuell gepackt, Bestand ueber `korrekturAufLagerort`.
   *        BEWUSST dieser Weg — er ist die eine Stelle, an der die Charge
   *        GERATEN wird (§5.3.3), und lokal soll dieser Fall anschaubar sein:
   *        der MTW-Bestand haengt an der juengsten Charge des Artikels, nicht an
   *        einer, die je im Fahrzeug lag. Deshalb steht daneben eine eigene
   *        `lagerort_verfall`-Meldung. */
  const REF_MTW = "seed:inventur-mtw1";
  if (!journalGebucht(db, REF_MTW)) {
    db.transaction((tx) => {
      korrekturAufLagerort(tx, {
        artikelId: A.rettungsdecke, lagerortId: MTW, istMenge: 7,
        quelle: QUELLE_OIDC, kommentar: "Bestandsaufnahme MTW", referenz: REF_MTW,
      });
      korrekturAufLagerort(tx, {
        artikelId: A.handschuh, lagerortId: MTW, istMenge: 2,
        quelle: QUELLE_OIDC, kommentar: "Bestandsaufnahme MTW", referenz: REF_MTW,
      });
      setzeVerfall(tx, { lagerortId: MTW, artikelId: A.rettungsdecke, verfall: m.gruen, quelle: QUELLE_OIDC, jetzt });
    });
  }

  /* 12a ── DRK-309: DIE TASCHE BEKOMMT BESTAND — ueber DENSELBEN Schreibpfad
   *         wie der MTW, und genau das ist die Aussage. Das Akzeptanzkriterium
   *         lautet „die Bestands- und Checklistenablaeufe sind auch fuer
   *         Taschen nutzbar"; belegt ist das nicht dadurch, dass eine Tasche
   *         ANLEGBAR ist, sondern dadurch, dass `umlagerung` sie als Ziel
   *         nimmt — sie ist fuer jeden Schreibpfad ein `typ: "fahrzeug"`.
   *
   *         ⚠️ `umlagerung` STATT `korrekturAufLagerort`: die Tasche wird aus
   *         dem Handlager GEPACKT, nicht gezaehlt. Damit haengt ihr Bestand an
   *         echten Chargen aus dem Handlager statt an der geratenen juengsten
   *         (§5.3.3) — der Fall, den der MTW daneben schon zeigt. */
  const REF_TASCHE = "seed:umlagerung-tasche-san1";
  if (!journalGebucht(db, REF_TASCHE)) {
    db.transaction((tx) => {
      for (const [artikelId, menge] of [
        [A.handschuh, 4], [A.desinfektion, 1], [A.kompresse, 6], [A.dreiecktuch, 2],
      ] as const) {
        umlagerungAusBereich(tx, {
          artikelId, menge, vonBereich: handlagerOrte(tx), nachLagerortId: TASCHE_SAN,
          quelle: QUELLE_OIDC, kommentar: "Sanitätstasche gepackt", referenz: REF_TASCHE,
        });
      }
    });
  }

  /* 12b ── DRK-297: eine Charge an ZWEI Orten. Ein Teil des Ringer-Bestands aus
   *        Schrank 1 (Block 8) wandert per `umlagerung` in den MTW — danach
   *        liegt „ch-ringer-schrank1" sowohl in Schrank 1 als auch im MTW.
   *        `umlagerungVonOrt` ist bewusst der Einzelort-Weg, nicht
   *        `umlagerungAusBereich` mit `handlagerOrte(tx)`: es geht um GENAU
   *        diesen Schrank, nicht den ganzen Bereich. Seit DRK-354 sind das zwei
   *        Funktionen, damit der Unterschied nicht mehr an diesem Kommentar
   *        haengt. */
  const REF_RINGER_SCHRANK = "seed:umlagerung-ringer-schrank1-mtw";
  if (!journalGebucht(db, REF_RINGER_SCHRANK)) {
    db.transaction((tx) => {
      umlagerungVonOrt(tx, {
        artikelId: A.ringer, menge: 6, vonOrt: SCHRANK_1, nachLagerortId: MTW,
        quelle: QUELLE_OIDC, kommentar: "Ergänzung MTW aus Schrank 1", referenz: REF_RINGER_SCHRANK,
      });
    });
  }

  /* 12c ── DIE AUSSONDERUNG. Acht abgelaufene Pflastersets gehen vollständig
   *         aus dem Handlager — derselbe Vorgang, den `_actions/aussondern.ts`
   *         schreibt, und in derselben Form: `typ: "korrektur"` plus das Praefix
   *         `aussondern:` in der Referenz (DRK-344).
   *
   *         ⚠️ OHNE DIESE ZEILEN GAEBE ES LOKAL NICHTS ZU SEHEN. Die ganze
   *         Anzeige haengt an einem Praefix, das im Seed bis hierher nirgends
   *         vorkam — „Aussonderung“ stuende im Auswahlfeld und liefe auf eine
   *         leere Tabelle. Dieselbe Luecke bliebe fuer jeden Playwright-Lauf.
   *
   *         ⚠️ DIREKTES INSERT, NICHT `fefoAbbuchung`: die Aktion trifft GENAU
   *         die gewaehlte Charge und nicht die frueheste des Artikels. Eine
   *         FEFO-Abbuchung naehme hier dieselbe (sie ist die aelteste), aber der
   *         Seed soll den Vorgang abbilden, nicht einen, der zufaellig gleich
   *         ausgeht. Feste Buchungs-Id, also ist `buDa` schon das Idempotenzgate.
   *
   *         Netto null auf dem Bestand: der Zugang oben bucht +8, diese Zeile −8.
   *         Damit aendert der Block keine Zahl, die anderswo im Protokoll steht —
   *         und die Charge faellt aus der Verfallsliste, weil ihr Rest 0 ist.
   *         Genau so sieht eine erledigte Aussonderung aus. */
  const BU_AUSSONDERUNG = "bu-aussondern-verbandpaeckchen";
  if (!buDa.has(BU_AUSSONDERUNG)) {
    db.insert(buchungen).values({
      id: BU_AUSSONDERUNG, ts: vor(jetzt, 3), typ: "korrektur",
      artikelId: A.pflaster, chargeId: "ch-pflaster-alt",
      lagerortId: HANDLAGER_ID, menge: -8,
      quelleTyp: "oidc", quelleId: SEED_SUB,
      referenz: `${AUSSONDERN_PRAEFIX}${HANDLAGER_ID}`,
      kommentar: "Verfallskontrolle, entsorgt",
    }).run();
  }

  /* 12d ── DIE ENTNAHMEBOX (DRK-314). Sechs Kuehlkompressen, die jemand zu viel
   *         auf dem RTW gefunden und in die Kiste in der Halle gelegt hat.
   *
   *         ⚠️ OHNE DIESE ZEILEN GAEBE ES LOKAL NICHTS ZU SEHEN. Die
   *         Verwaltungsseite, die Herkunftsspalte und der Reiter „Box" haengen
   *         alle an Buchungen mit dem Praefix `entnahmebox:`, und das kam im
   *         Seed bis hierher nirgends vor — die Seite stuende leer, und
   *         dieselbe Luecke bliebe fuer jeden Playwright-Lauf.
   *
   *         ⚠️ UEBER `umlagerungVonOrt()`, NICHT ueber zwei Inserts: die
   *         Netto-Null-Eigenschaft und die mitwandernde Charge sind genau das,
   *         was der Seed abbilden soll. Zwei von Hand geschriebene Zeilen
   *         gingen beim naechsten Griff an diesem Schreibpfad auseinander.
   *
   *         DER BESTAND DES RTW SINKT DADURCH um diese sechs Stueck — das ist
   *         der Punkt: die Kiste ist der Zwischenzustand zwischen Einheit und
   *         Handlager, und beide Zahlen muessen ihn zeigen. */
  const REF_BOX = `${ENTNAHMEBOX_PRAEFIX}${RTW}`;
  if (!journalGebucht(db, REF_BOX)) {
    db.transaction((tx) => {
      // ⚠️ `…VonOrt` (DRK-354): GENAU dieser RTW, nicht sein Teilbaum.
      umlagerungVonOrt(tx, {
        artikelId: A.kompresse, menge: 6, vonOrt: RTW, nachLagerortId: ENTNAHMEBOX_ID,
        quelle: { quelleTyp: "token", quelleId: CODE_HELFER },
        kommentar: ENTNAHMEBOX_KOMMENTAR, referenz: REF_BOX,
      });
    });
  }

  /* ⚠️ UND DIE GEMELDETE VERFALLSANGABE FOLGT (DRK-377, Codex zu PR #194).
   *
   * Ohne diesen Aufruf faehrt der Seed an der Regel vorbei, und zwar genau an
   * der, die das Ticket herstellt: `bucheInEntnahmebox` ruft
   * `verfallFolgtDemMaterial`, der Block darueber aber bucht ueber
   * `umlagerungVonOrt` DIREKT. Die Kompressen tragen am RTW eine Meldung
   * (Abschnitt 12a, `m.rot`) — in der Kiste stuende ohne den Aufruf „—" in der
   * Spalte „Gemeldet", und die Box fehlte in der Verfallsuebersicht. Der
   * auffaelligste Zustand des Moduls waere lokal nicht zu sehen, und fuer
   * jeden Playwright-Lauf ebenso wenig.
   *
   * ⚠️ AUSSERHALB DES BUCHUNGS-RIEGELS, UND DAS IST DER PUNKT (Codex zu
   * PR #194, P2). Stuende er darin, liefe er auf einer Datenbank, die den
   * Vorgang schon kennt, NIE — `pnpm seed:lokal lagerbuch` ist aber „idempotent
   * und rein additiv" (CLAUDE.md), also muss ein zweiter Lauf genau solche
   * Luecken nachtragen. Jede bestehende Demo-Datenbank haette die Meldung sonst
   * dauerhaft nicht.
   *
   * ⚠️ ZWEI BEDINGUNGEN, UND JEDE HAT EINEN EIGENEN BEFUND HINTER SICH (Codex
   * zu PR #194, drei Runden auf diesen Zeilen). „Ausserhalb des Riegels" heisst
   * „bei JEDEM Lauf" — damit wird der Aufruf selbst zum Schreiber, und ein
   * Schreiber, der bei jedem Lauf feuert, ist genau das, was „rein additiv"
   * verbietet:
   *
   *   BESTAND > 0 — sonst erfindet der Nachtrag einen Zustand. Wer die
   *   geseedete Box einraeumt und danach erneut seedet, bekaeme eine Meldung
   *   fuer eine LEERE Kiste zurueck.
   *
   *   NOCH KEINE MELDUNG AN DER BOX — sonst SCHREIBT der Nachtrag um. Der
   *   RTW-Check im Seed ist zwar geriegelt, seine Meldung also stabil; ein
   *   ECHTER Check in einer benutzten Demo-Datenbank aendert sie aber, und ein
   *   frueheres Datum gewaenne in `uebernimmVerfall`. Die Kiste truege danach
   *   eine Beobachtung, die am RTW gemacht wurde, NACHDEM das Material ihn
   *   verlassen hat.
   *
   *   NIE ETWAS AUS DER KISTE HERAUSGEBUCHT — sonst traegt der Nachtrag die
   *   Meldung an FREMDES Material. Wer die geseedeten sechs Kompressen
   *   einraeumt und spaeter welche aus einer anderen Einheit hineinlegt, hat
   *   wieder Bestand und keine Meldung: die beiden Proben darueber sagen beide
   *   ja, und der Nachtrag haengte die heutige RTW-Beobachtung an Material,
   *   das nie am RTW war.
   *
   * ⚠️ DAS IST DIE GENAUESTE ZUORDNUNG, DIE DAS JOURNAL HERGIBT, und die Grenze
   * gehoert hingeschrieben: eine Buchung sagt, WIEVIEL an einen Ort kam, nicht
   * WELCHE Packung noch dort liegt. „Seit dem Seed ist nichts herausgegangen"
   * ist der schaerfste Beleg dafuer, dass der geseedete Beitrag noch da ist —
   * exakt ist er nicht, er ist nur nie zu grosszuegig.
   *
   * ⚠️ ALLE DREI PROBEN SIND ZUSTAENDE, NICHT DIE BUCHUNG. `journalGebucht`
   * sagt nur, dass der Vorgang EINMAL stattgefunden hat — in jedem der vier
   * Faelle wahr, die hier nacheinander schiefgingen, und deshalb wertlos als
   * Riegel.
   *
   * ⚠️ `uebernimmVerfall` UND NICHT `verfallFolgtDemMaterial`: EIN NACHTRAG
   * KOPIERT, ER BEWEGT NICHT. Die zweite Haelfte jener Funktion raeumt die
   * Meldung am Quellort ab, sobald dort nichts mehr liegt — richtig fuer eine
   * echte Abgabe, falsch hier. Die drei Proben oben sagen nichts ueber den
   * Bestand am RTW; hat ein spaeterer Check ihn auf null gebracht, loeschte
   * dieser Aufruf die RTW-Meldung, und der Seed naehme etwas weg, statt etwas
   * nachzutragen. „Rein additiv" heisst genau das nicht.
   *
   * Es bleibt eine GETEILTE Funktion und kein nachgebauter Schritt — derselbe
   * Grund, aus dem der Block oben `umlagerungVonOrt` ruft statt zwei Inserts zu
   * schreiben. Nur eben die Haelfte, die hier gilt.
   *
   * ⚠️ `0013_box_verfall_nachtrag.sql` TRIFFT DIESELBE WAHL AUS DEMSELBEN
   * GRUND, und die Begruendung steht dort ausgeschrieben: die Einheit ist
   * laengst wieder bestueckt, ihre Zeile beschreibt eine Packung, die HEUTE
   * dort liegt. Beide Nachtraege kopieren; nur die Bewegung selbst raeumt ab.
   *
   * ⚠️ ES GIBT EINEN ZWEITEN NACHTRAG, UND ER IST NICHT DERSELBE:
   * `0013_box_verfall_nachtrag.sql` traegt dieselbe Luecke auf ECHTEN
   * Datenbanken nach, einmal beim Rollout. Auf einer Demo-Datenbank laeuft er
   * vorher und macht diesen Block meist zum No-Op — das ist Absicht und kein
   * Grund, einen von beiden zu streichen: die Migration laeuft EINMAL je
   * Datenbank, dieser Block bei JEDEM `pnpm seed:lokal`. Wer nur die Migration
   * behielte, verloere die Luecke wieder, sobald jemand die Boxmeldung von Hand
   * loescht; wer nur diesen Block behielte, traege in Produktion nie etwas nach,
   * weil der Seed dort nicht laeuft.
   *
   * ⚠️ IHRE RIEGEL STEHEN BEWUSST ANDERSHERUM. Hier darf nichts ERFUNDEN
   * werden — der Fehlschlag waere eine Demo-Datenbank, die etwas behauptet, was
   * nie passiert ist. Dort darf kein Warnsignal VERLOREN gehen — der Fehlschlag
   * waere eine abgelaufene Packung ohne Hinweis. Deshalb ist diese Probe eng und
   * jene grosszuegig; die Begruendung steht im Kopf der Migration. */
  const inDerBox = bestandJeArtikelAnOrt(db, ENTNAHMEBOX_ID).get(A.kompresse) ?? 0;
  const boxMeldung = verfallFuerLagerort(db, ENTNAHMEBOX_ID).get(A.kompresse);
  const jeHerausgebucht = db.select({ id: buchungen.id }).from(buchungen)
    .where(and(
      eq(buchungen.lagerortId, ENTNAHMEBOX_ID),
      eq(buchungen.artikelId, A.kompresse),
      lt(buchungen.menge, 0),
    ))
    .get() !== undefined;
  /* ⚠️ UND DIE VIERTE PROBE: DIE MELDUNG MUSS AELTER SEIN ALS DIE ABGABE
   * (Codex zu PR #194). Die drei oben pruefen die KISTE, keine von ihnen die
   * ZEIT. Ein echter RTW-Check in einer benutzten Demo-Datenbank ueberschreibt
   * die einzige Zeile der Einheit — `lagerort_verfall` fuehrt keine Historie —,
   * und der Nachtrag truege diese Beobachtung dann auf aelteres Kistenmaterial,
   * das sie nie beschrieben hat. Dasselbe, was Migration 0013 mit ihren beiden
   * Zeitproben abweist; hier ist der Fehlschlag eine Demo-Datenbank, die eine
   * Zuordnung behauptet, die es nie gab.
   *
   * ⚠️ STRIKT `<` UND NICHT `<=`: beide Zeiten sind Sekunden, Gleichstand ist
   * also kein Beweis fuer „davor" — derselbe Grund wie in 0013. Der Seed
   * verliert dadurch nichts, seine Ablesung liegt echt vor der Abgabe
   * (gemessen: alle Faelle in `seedLokal.test.ts` bleiben gruen). */
  const aelteteBoxZugang = db.select({ ts: buchungen.ts }).from(buchungen)
    .where(and(
      eq(buchungen.lagerortId, ENTNAHMEBOX_ID),
      eq(buchungen.artikelId, A.kompresse),
      gt(buchungen.menge, 0),
    ))
    .orderBy(buchungen.ts)
    .get();
  const meldungAelterAlsAbgabe = aelteteBoxZugang !== undefined
    && (verfallFuerLagerort(db, RTW).get(A.kompresse)?.erfasstAt?.getTime() ?? Infinity)
      < aelteteBoxZugang.ts.getTime();

  /* ⚠️ UND DIE FUENFTE: DIE KISTENWARE MUSS VOM RTW STAMMEN (Codex zu PR #194).
   * Die vier Proben oben pruefen Bestand, fehlende Meldung, Abgaenge und Zeit —
   * keine davon die HERKUNFT. Liegen in der Kiste Kompressen aus einer anderen
   * Einheit und ist der eigene Abschnitt 12d geriegelt, treffen alle vier zu,
   * und der Nachtrag schriebe die RTW-Meldung auf fremdes Material.
   *
   * Migration 0013 hat genau diese Probe von Anfang an (`b.referenz =
   * 'entnahmebox:' || lv.lagerort_id`); dem Seed hat sie gefehlt. `REF_BOX`
   * traegt dieselbe Zeichenkette — das Praefix nennt die QUELLE, nicht das
   * Ziel, und ist damit hier die tragende Eigenschaft.
   *
   * ⚠️ DIESE PROBE IST ARGUMENTIERT, NICHT GEMESSEN — und das steht hier, weil
   * ein fehlender Test sonst wie ein vergessener aussieht. Der Fall verlangt
   * eine Datenbank, in der `REF_BOX` fuer IRGENDEINEN Artikel existiert,
   * waehrend die Kompressen aus einer anderen Einheit kamen. Nach einem Seed
   * ist er nicht mehr herstellbar: `journalGebucht(REF_BOX)` ist genau dann
   * wahr, wenn 12d gelaufen ist — und dann gibt es die Kompressen-Buchung. Und
   * `buchungen` ist append-only, eine bestehende Zeile laesst sich weder
   * umschreiben noch loeschen (der Trigger wirft „journal ist append-only").
   * Erreichbar ist er nur ueber einen Nutzer, der vor dem ersten Seed
   * IRGENDEINEN RTW-Artikel in die Kiste gibt — `bucheInEntnahmebox` schreibt
   * dieselbe Referenz. Wer diese Probe testbar machen will, hebt die
   * Entscheidung in eine eigene Funktion; das waere der Weg, nicht ein Test,
   * der aus dem falschen Grund gruen ist. */
  // IDA-441: eine gewachsene Datenbank bekommt den Plan nachgereicht — nur, wo noch keiner steht.
  for (const [ort, plan] of [[RTW, FP_RTW], [KTW, FP_KTW]] as const) {
    db.update(lagerorte).set({ fachplanId: plan })
      .where(and(eq(lagerorte.id, ort), isNull(lagerorte.fachplanId))).run();
  }

  const vomRtwGeliefert = db.select({ id: buchungen.id }).from(buchungen)
    .where(and(
      eq(buchungen.lagerortId, ENTNAHMEBOX_ID),
      eq(buchungen.artikelId, A.kompresse),
      gt(buchungen.menge, 0),
      eq(buchungen.referenz, REF_BOX),
    ))
    .get() !== undefined;

  if (inDerBox > 0 && !boxMeldung && !jeHerausgebucht && meldungAelterAlsAbgabe
      && vomRtwGeliefert) {
    db.transaction((tx) => {
      uebernimmVerfall(tx, {
        vonLagerortId: RTW, nachLagerortId: ENTNAHMEBOX_ID, artikelId: A.kompresse,
      });
    });
  }

  /* 13 ── Geraete: je eine Zeile fuer rot (ueberfaellig), gelb (im Warnfenster),
   *        gruen und GRAU (kein Datum gepflegt → `keinDatum`, kein Fehlalarm). */
  const gerDa = vorhandeneIds(db.select({ id: geraete.id }).from(geraete).all());
  const geraeteListe = [
    { id: "ger-defi-rtw1", typ: "medizin" as const, barcode: "4012345678901", name: "AED LIFEPAK CR2", lagerortId: RTW, fachLabel: "Notfallrucksack – Hauptfach", anmerkung: null, mtkFaellig: tagIso(jetzt, 18), beschreibung: null, ablaufdatum: null, immerPruefen: true },
    { id: "ger-absaug-rtw1", typ: "medizin" as const, barcode: "4012345678918", name: "Absaugpumpe ACCUVAC Rescue", lagerortId: RTW, fachLabel: "Heck – Geräte", anmerkung: "Saugleistung beim letzten Check auffällig", mtkFaellig: tagIso(jetzt, -12), beschreibung: null, ablaufdatum: null },
    { id: "ger-beatmung-ktw1", typ: "medizin" as const, barcode: "4012345678925", name: "Beatmungsbeutel-Set Erwachsene", lagerortId: KTW, fachLabel: "Fach 3 – Sonstiges", anmerkung: null, mtkFaellig: tagIso(jetzt, 210), beschreibung: null, ablaufdatum: null },
    { id: "ger-funk-mtw1", typ: "objekt" as const, barcode: "4012345678932", name: "Handfunkgerät", lagerortId: MTW, anmerkung: null, mtkFaellig: null, beschreibung: "Digitalfunk, Akku im Ladeschacht", ablaufdatum: null },
    /*
     * IDA-447: genug Geräte am RTW, damit der Kurzcheck im Wechsel zieht — AED und corpuls C3 jedes
     * Mal (die Entscheidung vom 05.12.2026), von den übrigen sechs vier je Check. Die Handlampen sind
     * Geräte mit eigener Nummer; als Material bleiben sie über die Soll-Bestückung möglich.
     */
    { id: "ger-c3-rtw1", typ: "medizin" as const, barcode: "4012345678949", hiorgId: "123K00201", name: "corpuls C3", lagerortId: RTW, fachLabel: "Heck – Geräte", anmerkung: null, mtkFaellig: tagIso(jetzt, 140), beschreibung: null, ablaufdatum: null, immerPruefen: true },
    { id: "ger-lampe1-rtw1", typ: "objekt" as const, barcode: "4012345678956", name: "Handlampe 1", lagerortId: RTW, fachLabel: "Heck – Geräte", anmerkung: null, mtkFaellig: null, beschreibung: "Akkulampe, Ladeschale links", ablaufdatum: null },
    { id: "ger-lampe2-rtw1", typ: "objekt" as const, barcode: "4012345678963", name: "Handlampe 2", lagerortId: RTW, fachLabel: "Heck – Geräte", anmerkung: null, mtkFaellig: null, beschreibung: "Akkulampe, Ladeschale rechts", ablaufdatum: null },
    { id: "ger-spineboard-rtw1", typ: "objekt" as const, barcode: "4012345678970", name: "Spineboard", lagerortId: RTW, fachLabel: "Heck – Geräte", anmerkung: null, mtkFaellig: null, beschreibung: "Mit Kopffixierung und Gurtspinne", ablaufdatum: null },
    { id: "ger-funk-rtw1", typ: "objekt" as const, barcode: "4012345678987", name: "Handfunkgerät", lagerortId: RTW, fachLabel: "Notfallrucksack – Seitentasche links", anmerkung: null, mtkFaellig: null, beschreibung: "Digitalfunk", ablaufdatum: null },
    { id: "ger-tragestuhl-rtw1", typ: "objekt" as const, barcode: "4012345678994", name: "Tragestuhl", lagerortId: RTW, fachLabel: "Heck – Geräte", anmerkung: null, mtkFaellig: null, beschreibung: null, ablaufdatum: null },
    // IDA-461: der Kasten steht im Schritt „Geräte"; sein Datum läuft in gut einem Jahr ab.
    { id: "ger-verbandkasten-rtw1", typ: "objekt" as const, barcode: null, name: "KFZ-Verbandkasten", lagerortId: RTW, fachLabel: null, anmerkung: null, mtkFaellig: null, beschreibung: "DIN 13164, im Fahrerhaus", ablaufdatum: tagIso(jetzt, 400) },
    { id: "ger-warnwesten-lager", typ: "objekt" as const, barcode: null, name: "Warnwesten-Satz (6 Stk.)", lagerortId: LAGER_KELLER, anmerkung: null, mtkFaellig: null, beschreibung: "EN ISO 20471, Klasse 2", ablaufdatum: tagIso(jetzt, 25) },
  ].filter((g) => !gerDa.has(g.id));
  for (const g of geraeteListe) {
    db.insert(geraete).values({ ...g, aktiv: true, createdAt: vor(jetzt, 180) }).run();
  }

  /* 14 ── BZ-Geraete. Das KTW-Geraet ist NIE GEPRUEFT — `bzFaelligkeit` liefert
   *        dafuer `ampel: "rot"` bei `ueberfaellig: false`, die Falle aus §5.11. */
  const bzDa = vorhandeneIds(db.select({ id: bzGeraete.id }).from(bzGeraete).all());
  const bzListe = [
    {
      id: "bz-rtw1", barcode: "4015630000018", hiorgId: "123K00202", name: "Accu-Chek Guide (RTW 1)", lagerortId: RTW,
      // IDA-433: das Fach auf dem Fahrzeug; das KTW-Gerät bleibt ohne, damit „Ohne Fach" lokal zu sehen ist.
      fachLabel: "Fach 5 – Diagnostik" as string | null,
      streifenLot: "L-2026-0815", level1Label: "Kontrolle 1 (niedrig)", level1Min: 40, level1Max: 70,
      level2Label: "Kontrolle 2 (hoch)", level2Min: 250, level2Max: 350,
    },
    {
      id: "bz-ktw1", barcode: "4015630000025", name: "Accu-Chek Guide (KTW 1)", lagerortId: KTW, fachLabel: null,
      streifenLot: null, level1Label: "Kontrolle 1 (niedrig)", level1Min: 40, level1Max: 70,
      level2Label: "Kontrolle 2 (hoch)", level2Min: 250, level2Max: 350,
    },
  ].filter((b) => !bzDa.has(b.id));
  for (const b of bzListe) {
    db.insert(bzGeraete).values({
      ...b, aktiv: true, createdAt: vor(jetzt, 180),
      /*
       * DRK-311: das RTW-Geraet traegt einen Aufmerksamkeitshinweis, das
       * KTW-Geraet nicht — nebeneinander ist der gelbe Status in der Liste zu
       * sehen UND die Gegenprobe, dass er nicht ueberall steht.
       *
       * ⚠️ Der HINWEIS haengt am RTW-Geraet, die BEMERKUNG steht an dessen
       * letzter Kontrolle („Level 2 außerhalb …") — zwei verschiedene Texte an
       * derselben Zeile. Genau daran sieht man lokal, dass es zwei Spalten und
       * nicht eine ist: eine Bemerkung ist keine Warnung.
       */
      ...(b.id === "bz-rtw1"
        ? {
          beachtungHinweis: "Gehäuse hat einen Riss — beim nächsten Einsatz prüfen.",
          beachtungSeit: vor(jetzt, 12),
        }
        : {}),
    }).run();
  }

  /* 15 ── BZ-Kontrollen. APPEND-ONLY: Trigger sperren UPDATE und DELETE, also
   *        wird VORHER gefragt und nie mit `INSERT OR REPLACE` gearbeitet
   *        (der laeuft bei `recursive_triggers = 0` still am Trigger vorbei,
   *        gemessen in `_db/append-only.test.ts`).
   *
   *        IDA-379: die Frist laeuft nur von einer BESTANDENEN, nicht
   *        stornierten Kontrolle. Vor 27 Tagen schlug Level 2 fehl, zwei
   *        Stunden spaeter bestand die Wiederholung → faellig in 5 Tagen →
   *        GELB (Intervall 31 Tage, Warnfenster 5). Die juengste Zeile ist
   *        eine stornierte Fehleingabe: sie steht durchgestrichen im Logbuch
   *        und verschiebt nichts. */
  const bzkDa = vorhandeneIds(db.select({ id: bzKontrollen.id }).from(bzKontrollen).all());
  const refSnapshotRtw = JSON.stringify({
    // ⚠️ SIEBEN SCHLUESSEL IN DIESER REIHENFOLGE (`_db/schema.ts:318-323`).
    streifenLot: "L-2026-0815",
    level1Label: "Kontrolle 1 (niedrig)", level1Min: 40, level1Max: 70,
    level2Label: "Kontrolle 2 (hoch)", level2Min: 250, level2Max: 350,
  });
  const bzkListe = [
    {
      id: "bzk-rtw1-01", geraetId: "bz-rtw1", ts: vor(jetzt, 58),
      level1Wert: 52, level1ImBereich: true, level2Wert: 298, level2ImBereich: true,
      sticks: 50, lanzetten: 100, batterieGewechselt: false,
      kommentar: null, bestanden: true,
    },
    {
      id: "bzk-rtw1-02", geraetId: "bz-rtw1", ts: vor(jetzt, 27),
      level1Wert: 58, level1ImBereich: true, level2Wert: 361, level2ImBereich: false,
      sticks: 42, lanzetten: 88, batterieGewechselt: true,
      kommentar: "Level 2 außerhalb — Streifen neu kalibriert, Wiederholung folgt.",
      bestanden: false,
    },
    {
      id: "bzk-rtw1-03", geraetId: "bz-rtw1", ts: new Date(vor(jetzt, 27).getTime() + 2 * 3_600_000),
      level1Wert: 55, level1ImBereich: true, level2Wert: 305, level2ImBereich: true,
      sticks: 40, lanzetten: 86, batterieGewechselt: false,
      kommentar: "Wiederholung nach Kalibrierung.", bestanden: true,
    },
    {
      // Storniert schon beim Anlegen: der Riegel aus 0025 gilt fuer UPDATE,
      // ein INSERT mit Vermerk ist dieselbe Zeile in einem Schritt.
      id: "bzk-rtw1-04", geraetId: "bz-rtw1", ts: vor(jetzt, 3),
      level1Wert: 12, level1ImBereich: false, level2Wert: 30, level2ImBereich: false,
      sticks: 40, lanzetten: 86, batterieGewechselt: false,
      kommentar: "Am falschen Gerät erfasst.", bestanden: false,
      storniertAt: vor(jetzt, 3), storniertVon: SEED_SUB,
    },
  ].filter((k) => !bzkDa.has(k.id));
  for (const k of bzkListe) {
    db.insert(bzKontrollen).values({
      ...k, quelleTyp: "oidc", quelleId: SEED_SUB,
      kompresseVerfall: m.gruen, refSnapshot: refSnapshotRtw,
    }).run();
  }

  /* 16 ── Sauerstoff. Nennfuelldruck 200 bar; die Messungen unten treffen
   *        gruen (90 %), gelb (35 %) und rot (20 %).
   *
   *        DIE FUENFTE FLASCHE TRAEGT DEN FACHLICHEN STREITFALL AUS DRK-308: sie
   *        haelt 300 bar statt 200, und ihr Wechselwert steht auf 17 % — die
   *        ABSOLUTE Lesart der Gespraechsnotiz („50 bar"), so nah an dieser
   *        Flasche, wie ganze Prozent sie treffen. Daneben zeigen die vier
   *        200-bar-Flaschen die relative Lesart mit denselben 25 %, die dort
   *        50 bar ERGEBEN. Wer beide Zeilen nebeneinander sieht, sieht den
   *        Unterschied, um den es geht.
   *
   *        ⚠️ 17 % SIND 51 BAR, NICHT 50 (`floor(300 * 17 / 100)`). 50/300 sind
   *        16,67 %, und ganze Prozent treffen das nicht: 16 % waeren 48 bar. Die
   *        absolute Lesart ist auf dieser Flasche also NICHT exakt darstellbar —
   *        eine Ungenauigkeit von einem bar, aber sie gehoert benannt, weil die
   *        Oberflaeche die bar-Zahl als die massgebliche zeigt. Faellt die
   *        Abstimmung auf „absolut", ist die Antwort nicht eine Nachkommastelle,
   *        sondern der Wert in BAR statt in Prozent (Frage steht in DRK-308).
   *
   *        ⚠️ SIE IST EINE EIGENE ID, KEIN GEAENDERTER BESTANDSWERT. Dieser Seed
   *        ist rein additiv (`filter(!flDa.has(id))`): eine Zeile, die es schon
   *        gibt, wird NICHT aktualisiert. Haengte der abweichende Wert an einer
   *        bestehenden Flasche, erschiene er nur in frischen Datenbanken und in
   *        keiner gewachsenen — still, weil alles andere gruen bleibt.
   *
   *        Ihre Messung ist bewusst gruen: die drei Ampelfarben oben bleiben so
   *        erhalten. */
  const flDa = vorhandeneIds(db.select({ id: o2Flaschen.id }).from(o2Flaschen).all());
  /*
   * IDA-448: der Verfall vom Etikett — am RTW eine abgelaufene und eine, die diesen Monat abläuft
   * (das Monatsende liegt immer innerhalb der 56 Tage), am KTW keiner („nicht erfasst").
   */
  const flaschenListe = [
    {
      id: "o2-rtw1-a", name: "O₂ 2 l (RTW 1, Tragetasche)", lagerortId: RTW, groesseLiter: 2,
      fachLabel: "Notfallrucksack – Hauptfach", verfall: monat(jetzt, -2),
    },
    {
      id: "o2-rtw1-b", name: "O₂ 10 l (RTW 1, Halterung)", lagerortId: RTW, groesseLiter: 10,
      fachLabel: "Innen – O₂-Halterung", verfall: monat(jetzt, 0),
    },
    // IDA-441: ohne Fach — so ist die Warnung „ohne Fach" am KTW lokal zu sehen.
    { id: "o2-ktw1-a", name: "O₂ 2 l (KTW 1)", lagerortId: KTW, groesseLiter: 2 },
    {
      id: "o2-lager-01", name: "O₂ 10 l (Reserve Keller)", lagerortId: LAGER_KELLER, groesseLiter: 10,
      verfall: monat(jetzt, 36),
    },
    {
      id: "o2-lager-02", name: "O₂ 10 l (Reserve Keller, 300 bar)", lagerortId: LAGER_KELLER,
      groesseLiter: 10, nennfuelldruckBar: 300, wechselAbProzent: 17, verfall: monat(jetzt, 48),
    },
  ].filter((f) => !flDa.has(f.id));
  for (const f of flaschenListe) {
    db.insert(o2Flaschen).values({
      // `wechselAbProzent` nur, wo die Zeile ihn nennt — sonst greift die
      // Vorbelegung aus dem Schema, und genau das ist der Regelfall.
      nennfuelldruckBar: 200, aktiv: true, createdAt: vor(jetzt, 190), ...f,
    }).run();
  }

  const msDa = vorhandeneIds(db.select({ id: o2Messungen.id }).from(o2Messungen).all());
  const messungenListe = [
    { id: "o2m-rtw1-a-01", flascheId: "o2-rtw1-a", ts: vor(jetzt, 20), druckBar: 180, kommentar: "Routineprüfung" },
    { id: "o2m-rtw1-a-02", flascheId: "o2-rtw1-a", ts: checkAbgeschlossenAm, druckBar: 70, kommentar: `${CHECK_MESSUNG} ${REF_CHECK_RTW}` },
    { id: "o2m-rtw1-b-01", flascheId: "o2-rtw1-b", ts: checkAbgeschlossenAm, druckBar: 40, kommentar: `${CHECK_MESSUNG} ${REF_CHECK_RTW}` },
    { id: "o2m-ktw1-a-01", flascheId: "o2-ktw1-a", ts: vor(jetzt, 5), druckBar: 190, kommentar: null },
    { id: "o2m-lager-01-01", flascheId: "o2-lager-01", ts: vor(jetzt, 30), druckBar: 200, kommentar: "Neu gefüllt" },
    // 200 von 300 bar = 67 % — gruen. Ihr Wechselwert (17 % = 51 bar) liegt weit
    // darunter; die Zeile zeigt den abweichenden Wert, ohne eine Ampel zu kippen.
    { id: "o2m-lager-02-01", flascheId: "o2-lager-02", ts: vor(jetzt, 28), druckBar: 200, kommentar: "Neu gefüllt" },
  ].filter((x) => !msDa.has(x.id));
  for (const x of messungenListe) {
    db.insert(o2Messungen).values({ ...x, quelleTyp: "oidc", quelleId: SEED_SUB }).run();
  }

  /* 16b ── Plomben (IDA-222). Am RTW eine STEHENDE Plombe ueber dem
   *        Infusionsfach (der Kurzcheck liest sie ab, statt zu zaehlen) und
   *        eine nie gesetzte; am KTW eine nie gesetzte — dort zieht der
   *        Kurzcheck das Fach wie jedes andere. Die Nummer „4711-001" ist
   *        Demo-Wissen, wie die Zugangs-Codes darunter. */
  const plDa = vorhandeneIds(db.select({ id: plomben.id }).from(plomben).all());
  const plombenListe = [
    { id: "pl-rtw1-infusion", lagerortId: RTW, bezeichnung: "Infusionskoffer",
      fachLabel: "Fach 2 – Infusion", nummer: "4711-001", gesetztAt: vor(jetzt, 6), sortierung: 0 },
    { id: "pl-rtw1-kinder", lagerortId: RTW, bezeichnung: "Kindernotfalltasche",
      fachLabel: null, nummer: null, gesetztAt: null, sortierung: 1 },
    { id: "pl-ktw1-verband", lagerortId: KTW, bezeichnung: "Verbandkasten",
      fachLabel: "Fach 1 – Verbandmaterial", nummer: null, gesetztAt: null, sortierung: 0 },
  ].filter((p) => !plDa.has(p.id));
  for (const p of plombenListe) {
    db.insert(plomben).values({ ...p, aktiv: true, createdAt: vor(jetzt, 30) }).run();
  }

  /* 16c ── IDA-379: EINE ABGELAUFENE CHARGE, DIE NUR NOCH DRAUSSEN LIEGT. Fünf
   *         Pflastersets gehen in den Handlager und von dort vollständig in
   *         den MTW 1 (3) und die Sanitätstasche 1 (2). Im Handlager bleibt
   *         nichts — genau der Fall, der bis IDA-379 auf der Verfall-Seite
   *         ganz fehlte, während die Artikel-Schublade ihn zeigte.
   *
   *         ⚠️ DERSELBE ARTIKEL AUS DEMSELBEN GRUND WIE `ch-pflaster-alt`:
   *         `pflaster` kommt in keinem `fefoAbbuchung`-Block und in keiner
   *         Fahrzeugvorlage vor; eine weitere abgelaufene Charge aendert also
   *         nicht still, woraus andere Bloecke buchen. Und der Block steht
   *         HINTER allen anderen Buchungsbloecken, mit fester Quellcharge
   *         (`chargeId`) — auch das haelt ihn aus jeder FEFO-Wahl heraus.
   *
   *         Idempotenzgate: die feste Zugangs-Id fuer Charge und Zugang, die
   *         Referenz fuer die Umlagerung. */
  const CH_PFLASTER_DRAUSSEN = "ch-pflaster-draussen";
  if (!chDa.has(CH_PFLASTER_DRAUSSEN)) {
    db.insert(chargen).values({
      id: CH_PFLASTER_DRAUSSEN, artikelId: A.pflaster, chargenNr: "P-2024-140",
      verfall: m.abgelaufen, createdAt: vor(jetzt, 160),
    }).run();
  }
  const BU_ZG_PFLASTER_DRAUSSEN = "bu-zg-pflaster-draussen";
  if (!buDa.has(BU_ZG_PFLASTER_DRAUSSEN)) {
    db.insert(buchungen).values({
      id: BU_ZG_PFLASTER_DRAUSSEN, ts: vor(jetzt, 160), typ: "zugang",
      artikelId: A.pflaster, chargeId: CH_PFLASTER_DRAUSSEN, lagerortId: HANDLAGER_ID,
      menge: 5, quelleTyp: "oidc", quelleId: SEED_SUB,
      referenz: null, kommentar: "Wareneingang (Demodaten)",
    }).run();
  }
  const REF_PFLASTER_DRAUSSEN = "seed:umlagerung-pflaster-einheiten";
  if (!journalGebucht(db, REF_PFLASTER_DRAUSSEN)) {
    db.transaction((tx) => {
      for (const [nach, menge] of [[MTW, 3], [TASCHE_SAN, 2]] as const) {
        umlagerungVonOrt(tx, {
          artikelId: A.pflaster, chargeId: CH_PFLASTER_DRAUSSEN, menge,
          vonOrt: HANDLAGER_ID, nachLagerortId: nach, quelle: QUELLE_OIDC,
          kommentar: "Einheiten bestückt", referenz: REF_PFLASTER_DRAUSSEN,
        });
      }
    });
  }

  /* 16d ── IDA-450: DAS BUND-LAGER. Ein KTW aus Bundesbeständen, der aus dem Bund-Lager
   *        nachgefüllt wird, dazu Fach und Mindestmenge dreier Artikel im Bund-Lager und ein
   *        Wareneingang dorthin. Die Mullbinden liegen absichtlich unter der Mindestmenge, damit
   *        die Bestellung im Bund-Lager etwas vorschlägt. Die Wurzel legt die Migration an. */
  if (!ortDa.has(KTW_BUND)) {
    db.insert(lagerorte).values({
      id: KTW_BUND, name: "KTW Bund", typ: "fahrzeug", kennung: "HN-DRK-1202", aktiv: true,
      templateId: TPL_KTW, einheitenart: "fahrzeug", fachplanId: FP_KTW, versorgungslagerId: BUNDLAGER_ID,
    }).run();
    syncFahrzeugTemplate(db, KTW_BUND);
  }
  const laDa = vorhandeneIds(db.select({ id: lagerArtikel.id }).from(lagerArtikel).all());
  for (const z of [
    { id: "la-bund-kompresse", artikelId: A.kompresse, fach: "B-01", mindestbestand: 20 },
    { id: "la-bund-mullbinde", artikelId: A.mullbinde, fach: "B-02", mindestbestand: 30 },
    { id: "la-bund-handschuh", artikelId: A.handschuh, fach: "B-03", mindestbestand: 10 },
  ].filter((z) => !laDa.has(z.id))) {
    db.insert(lagerArtikel).values({ ...z, lagerId: BUNDLAGER_ID, bestelltAt: null }).run();
  }
  const buBundDa = vorhandeneIds(db.select({ id: buchungen.id }).from(buchungen).all());
  for (const z of [
    { id: "bu-zg-bund-kompresse", chargeId: "ch-kompresse-gut", artikelId: A.kompresse, menge: 40 },
    { id: "bu-zg-bund-mullbinde", chargeId: "ch-mullbinde-gut", artikelId: A.mullbinde, menge: 12 },
    { id: "bu-zg-bund-handschuh", chargeId: "ch-handschuh-gut", artikelId: A.handschuh, menge: 25 },
  ].filter((z) => !buBundDa.has(z.id))) {
    db.insert(buchungen).values({
      id: z.id, ts: vor(jetzt, 8), typ: "zugang", artikelId: z.artikelId, chargeId: z.chargeId,
      lagerortId: BUNDLAGER_ID, menge: z.menge, quelleTyp: "oidc", quelleId: SEED_SUB,
      referenz: null, kommentar: "Wareneingang Bund-Lager (Demodaten)",
    }).run();
  }
  // Bestückt aus dem Bund-Lager — derselbe Weg, den der Check beim Nachfüllen geht.
  const REF_KTW_BUND = "seed:bestueckung-ktw-bund";
  if (!journalGebucht(db, REF_KTW_BUND)) {
    db.transaction((tx) => {
      for (const [artikelId, menge] of [[A.kompresse, 6], [A.mullbinde, 8], [A.handschuh, 3]] as const) {
        umlagerungAusBereich(tx, {
          artikelId, menge, vonBereich: lagerOrte(tx, BUNDLAGER_ID), nachLagerortId: KTW_BUND,
          quelle: QUELLE_OIDC, kommentar: "Erstbestückung KTW Bund", referenz: REF_KTW_BUND,
        });
      }
    });
  }

  /* 17 ── Zugangs-Codes. FESTE Codes — sie stehen im Protokoll und auf
   *        laminierten Kaertchen. `aktiv` wird NICHT pauschal gesetzt: der
   *        gesperrte Code ist der einzige Widerruf, den es gibt. */
  const tkDa = vorhandeneIds(db.select({ id: tokens.id }).from(tokens).all());
  /*
   * ⚠️ DREI FILTER, NICHT EINER — und die zwei zusaetzlichen sind seit DRK-406
   * die Bedingung dafuer, dass der Seed ueberhaupt noch idempotent ist
   * (gefunden in der Durchsicht). Bis dahin entstand ein Zugangs-Code nur hier;
   * seit dem Ticket entsteht er auch beim ANLEGEN einer Einheit und beim
   * OEFFNEN der Ortsetiketten — mit einem GEZOGENEN Code, den dieser Seed nicht
   * kennt.
   *
   * ⚠️ „Die feste Id fehlt" heisst damit nicht mehr „der Platz ist frei".
   * Hat der Ort laengst einen aktiven Code, schlaegt das `INSERT` gegen
   * `idx_tokens_ort_aktiv` an; hat die Ziehung zufaellig denselben Wert
   * gezogen, gegen die Eindeutigkeit von `tokens.code`. Beide Male bricht der
   * Lauf MITTENDRIN ab, und die Zusage „idempotent und rein additiv"
   * (CLAUDE.md, „Lokale Demodaten") waere gebrochen — zurueck bleibt eine halb
   * gefuellte Datenbank.
   *
   * ⚠️ UEBERSPRINGEN UND NICHT UEBERSCHREIBEN: der vorhandene Code klebt
   * womoeglich schon auf einer gedruckten Karte. Ein Seed, der ihn ersetzt,
   * macht sie still ungueltig.
   */
  const ortBesetzt = new Set(
    db.select({ ortId: tokens.ortId }).from(tokens)
      .where(and(isNotNull(tokens.ortId), eq(tokens.aktiv, true))!)
      .all()
      .map((z) => z.ortId as string),
  );
  const codeBelegt = new Set(
    db.select({ code: tokens.code }).from(tokens).all().map((z) => z.code),
  );
  const tokenListe = [
    { id: "tok-helfer", code: CODE_HELFER, label: "Helfer Bereitschaft (Demo)", zielTyp: null, zielId: null, aktiv: true, lastUsedAt: vor(jetzt, 2) },
    { id: "tok-rtw1", code: CODE_RTW, label: "RTW 1 – Fahrzeug-Check", zielTyp: "fahrzeug" as const, zielId: RTW, aktiv: true, lastUsedAt: checkAbgeschlossenAm },
    { id: "tok-kompresse", code: CODE_ARTIKEL, label: "Regaletikett Kompressen 10×10", zielTyp: "artikel" as const, zielId: A.kompresse, aktiv: true, lastUsedAt: null },
    { id: "tok-gesperrt", code: CODE_GESPERRT, label: "Verlorenes Kärtchen (gesperrt)", zielTyp: null, zielId: null, aktiv: false, lastUsedAt: vor(jetzt, 60) },
  ].filter((t) => !tkDa.has(t.id) && !codeBelegt.has(t.code));
  for (const t of tokenListe) {
    db.insert(tokens).values({
      ...t, ortId: null, scopeLagerortId: null, createdAt: vor(jetzt, 90), createdBy: SEED_SUB,
    }).run();
  }

  /* 17b ── Die ORTSCODES (DRK-406): je ein Code fuer den Handlager, Schrank 1
   *        (IDA-295) und vier der fuenf Einheiten. `ziel_typ`/`ziel_id` folgen der Zeile — der
   *        Handlager landet auf der Artikelliste und hat deshalb KEIN Ziel,
   *        eine Einheit fuehrt in ihren Check. Die Begruendung steht an
   *        `zielSpalten` (`_lib/schreibpfade/ortCodes.ts`). */
  const ortCodeListe = [
    { id: "ortcode-handlager", code: CODE_ORT_HANDLAGER, label: "Handlager", ortId: HANDLAGER_ID, zielTyp: null, zielId: null },
    { id: "ortcode-schrank1", code: CODE_ORT_SCHRANK, label: "Schrank 1 (Helfer)", ortId: SCHRANK_1, zielTyp: null, zielId: null },
    { id: "ortcode-rtw1", code: CODE_ORT_RTW, label: "RTW 1", ortId: RTW, zielTyp: "fahrzeug" as const, zielId: RTW },
    { id: "ortcode-ktw1", code: CODE_ORT_KTW, label: "KTW 1", ortId: KTW, zielTyp: "fahrzeug" as const, zielId: KTW },
    { id: "ortcode-mtw1", code: CODE_ORT_MTW, label: "MTW 1", ortId: MTW, zielTyp: "fahrzeug" as const, zielId: MTW },
    { id: "ortcode-tasche", code: CODE_ORT_TASCHE, label: "Sanitätstasche 1", ortId: TASCHE_SAN, zielTyp: "fahrzeug" as const, zielId: TASCHE_SAN },
  ].filter((t) => !tkDa.has(t.id) && !ortBesetzt.has(t.ortId) && !codeBelegt.has(t.code));
  for (const t of ortCodeListe) {
    db.insert(tokens).values({
      ...t, aktiv: true, lastUsedAt: null, scopeLagerortId: null,
      createdAt: vor(jetzt, 90), createdBy: SEED_SUB,
    }).run();
  }

  /* 18 ── Protokoll. */
  protokoll.push(
    `lagerbuch: Demodaten geprüft/ergänzt (Stand ${heuteIso(jetzt)}).`,
    `Stammdaten: ${orteListe.length} Lagerorte, ${neueTemplates.length} Vorlagen, ` +
      `${tpListe.length} Vorlagen-Positionen, ${artikelListe.length} Artikel, ` +
      `${chargenListe.length} Chargen, ${zugaenge.filter((z) => !buDa.has(z.id)).length} Wareneingänge neu.`,
    `Soll-Positionen: RTW +${syncRtw.hinzugefuegt}/~${syncRtw.aktualisiert}, ` +
      `KTW +${syncKtw.hinzugefuegt}/~${syncKtw.aktualisiert}, MTW ${spListe.length} manuell neu.`,
    `Ausstattung: ${geraeteListe.length} Geräte, ${bzListe.length} BZ-Geräte, ` +
      `${bzkListe.length} BZ-Kontrollen, ${flaschenListe.length} O₂-Flaschen, ` +
      `${messungenListe.length} O₂-Messungen, ${tokenListe.length} Zugangscodes und ` +
      `${ortCodeListe.length} Ortscodes neu.`,
    "",
    "Verfallsampel — belegte Stufen:",
    `  abgelaufen  Chargen mit Verfall ${m.abgelaufen} (Kompressen, Handlager)`,
    `  rot         Chargen mit Verfall ${m.rot} (Kompressen, NaCl, BZ-Teststreifen)`,
    m.gelb
      ? `  gelb        Chargen mit Verfall ${m.gelb} (Mullbinde, Händedesinfektion)`
      : "  gelb        über Monatsenden heute NICHT erreichbar (das Gelb-Fenster ist " +
        "25 Tage breit, zwei Monatsenden liegen 28–31 Tage auseinander) — " +
        "gelb zeigen stattdessen AED-MTK, BZ-Kontrolle und O₂-Flasche 2 l",
    `  grün        Chargen mit Verfall ${m.gruen}; „ohne Verfall" = ${PSEUDO_VERFALL}`,
    `  ausgesondert Charge P-2024-091 (Pflasterset) — im Journal unter „Aussonderung“`,
    "  draußen     Charge P-2024-140 (Pflasterset), abgelaufen, nur in MTW 1 und " +
      "Sanitätstasche 1 — Verwaltung → Verfall",
    `  Entnahmebox 6 Kühlkompressen aus RTW 1 — Verwaltung → Entnahmebox`,
    `  Gerät rot   Absaugpumpe RTW 1, MTK seit ${tagIso(jetzt, -12)} überfällig`,
    `  Gerät gelb  AED RTW 1, MTK am ${tagIso(jetzt, 18)}`,
    `  Gerät grau  Handfunkgerät MTW 1 (kein Datum gepflegt)`,
    "  O₂ rot/gelb/grün  10 l RTW 1 (20 %), 2 l RTW 1 (35 %), 2 l KTW 1 (95 %)",
    "",
    "Schränke (DRK-297):",
    "  Schrank 1   Ringer-Lactat, Charge R-2026-190: 10 Stk. hier UND 6 Stk. im MTW 1 " +
      "— dieselbe Charge liegt an zwei Orten.",
    "  GF-Schrank  Sauerstoffmaske, Charge O2M-2026-777: 8 Stk. AUSSCHLIESSLICH hier " +
      '("Zugang nur über die GF — LvD anrufen").',
    "",
    "Aussondern je Schrank (DRK-339):",
    "  Sauerstoffmaske, Charge O2M-2024-310 (abgelaufen): 3 Stk. in Schrank 1, " +
      "5 Stk. im GF-Schrank — die Verfallsliste fragt dort beim Aussondern den Ort ab.",
    "",
    `Feste Zugangscodes (Gate-Eingabe UND QR-Nutzlast):`,
    `  ${CODE_HELFER}  Helfer allgemein → Artikel-Liste`,
    `  ${CODE_RTW}  RTW 1 → Fahrzeug-Check, vorausgewählt`,
    `  ${CODE_ARTIKEL}  Regaletikett Kompressen → Artikel-Detail`,
    `  ${CODE_GESPERRT}  gesperrt (aktiv = false) — muss abgewiesen werden`,
    "",
    "Ortscodes (DRK-406) — jede Ortskarte trägt genau einen:",
    `  ${CODE_ORT_HANDLAGER}  Handlager → Entnahme, OHNE Box und OHNE Check`,
    `  ${CODE_ORT_SCHRANK}  Schrank 1 → nur die Artikel in diesem Schrank, sonst wie der Handlager`,
    `  ${CODE_ORT_RTW}  RTW 1 → Check, volle Reichweite`,
    `  ${CODE_ORT_KTW}  KTW 1`,
    `  ${CODE_ORT_MTW}  MTW 1`,
    `  ${CODE_ORT_TASCHE}  Sanitätstasche 1`,
    "  Rucksack Betreuung hat BEWUSST keinen — beim Öffnen der Ortsetiketten",
    "  entsteht er, und die Seite sagt es.",
    "",
    "Lokale Adressen (äußere Pfadform auf dem Modul-Host):",
    `  ${BASIS_URL}/                      Gate (Code eintippen)`,
    `  ${BASIS_URL}/t/${CODE_HELFER}               Code einlösen (QR-Weg)`,
    `  ${BASIS_URL}/t/${CODE_RTW}               Code einlösen → RTW-Check`,
    `  ${BASIS_URL}/t/${CODE_ORT_HANDLAGER}               Regal-Code — nur Entnahme, kein Box-/Check-Reiter`,
    `  ${BASIS_URL}/a/${A.kompresse}   Artikel-Detail`,
    `  ${BASIS_URL}/helfer                Helfer-Startseite (nach Einlösung)`,
    `  ${BASIS_URL}/verwaltung            Übersicht mit Kennzahlen`,
    `  ${BASIS_URL}/verwaltung/artikel`,
    `  ${BASIS_URL}/verwaltung/verfall`,
    `  ${BASIS_URL}/verwaltung/fahrzeuge`,
    `  ${BASIS_URL}/verwaltung/lagerorte        Schränke samt Verteilung und Zugangshinweis`,
    `  ${BASIS_URL}/verwaltung/vorlagen`,
    `  ${BASIS_URL}/verwaltung/checks     ein abgeschlossener, ein offener Check`,
    `  ${BASIS_URL}/verwaltung/bz`,
    `  ${BASIS_URL}/verwaltung/sauerstoff`,
    `  ${BASIS_URL}/verwaltung/geraete`,
    `  ${BASIS_URL}/verwaltung/bestellung`,
    `  ${BASIS_URL}/verwaltung/inventur`,
    `  ${BASIS_URL}/verwaltung/journal`,
    `  ${BASIS_URL}/verwaltung/tokens`,
    `  ${BASIS_URL}/verwaltung/etiketten          Artikeletiketten — Bogen je Regalfach`,
    `  ${BASIS_URL}/verwaltung/ortsetiketten      Ortskarte je Handlager, Schrank und Einheit MIT Code, 8 je A4-Blatt`,
    `  ${BASIS_URL}/o/${HANDLAGER_ID}                    Ortsetikett → Artikelliste`,
    `  ${BASIS_URL}/g/4012345678901               Geraete-Barcode → Geraete-Detail`,
    `  ${BASIS_URL}/g/4015630000018               Geraete-Barcode → BZ-Detail`,
    "",
    "⚠️ /g/<barcode> und /t/<code> sind ZWEI Namensraeume und nicht austauschbar: " +
      "/t/ nimmt den sechsstelligen Zugangscode (denselben, den das Gate auf der " +
      "Modulwurzel entgegennimmt), /g/ den Barcode vom Typenschild eines Geraets. " +
      "Ein unbekannter Barcode antwortet mit 200 und nennt den gescannten Code, " +
      "nicht mit 404 (Entscheidung 8-C2).",
  );

  return protokoll;
}
