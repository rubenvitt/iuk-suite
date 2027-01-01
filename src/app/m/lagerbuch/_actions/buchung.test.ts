import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { migrierteTestDb, type TestDb } from "../_db/testdb";
import { artikel, buchungen, chargen, lagerorte, tokens } from "../_db/schema";
import { BUNDLAGER_ID, HANDLAGER_ID, PSEUDO_VERFALL } from "../_lib/konstanten";
import { RIEGEL_TEXTE, darfErneuern, leerText } from "../_lib/actionTypen";
import { BESTANDSFLAECHEN } from "../_lib/revalidierung";
import { VOLLE_REICHWEITE } from "../_lib/helferBereich";

/**
 * DIE DREI BUCHUNGSWEGE — Teil 5, T114 (vorgezogen vor Welle 7 von Teil 4).
 *
 * Was diese Datei traegt, und warum jeweils GENAU HIER:
 *
 *   - I5: der Zugang lehnt eine artikelFREMDE Charge ab. Traeger ist der
 *     Fall „Charge gehoert zu Artikel B, gebucht wird auf A" — ohne die
 *     Pruefung entstuende Bestand, den FEFO nie wiederfindet.
 *   - `bestelltAt` wird beim Zugang genullt. Der Test setzt die Markierung
 *     VORHER und weist sie nach — sonst waere `toBeNull()` auch dann gruen,
 *     wenn nie eine Markierung dagewesen waere.
 *   - Ein Ziel-FAHRZEUG macht aus der Entnahme eine UMLAGERUNG mit Netto null.
 *     Zugesichert wird nicht nur die Summe (die ist auf einer leeren
 *     Trefferliste ebenfalls 0), sondern dass BEIDE Legs da sind.
 *   - Das Handlager als Ziel ist VERBRAUCH. Zugesichert wird nicht nur die
 *     Abwesenheit der Umlagerung (die faellt auch dann weg, wenn gar nichts
 *     gebucht wird), sondern dass die Entnahme-Zeile entsteht.
 *   - Der Rueckgabewert von `requireHelferSchreibend` wird AUSGEWERTET: die
 *     beiden Riegelfaelle antworten mit ihrem GRUND und schreiben nichts.
 *   - `gebucht === 0` ist ein FEHLER mit dem ARTIKELNAMEN im Satz, kein
 *     gruener Haken auf leerem Handlager.
 *   - Der Helfer-Weg fragt den ADMIN-Riegel nicht. Das ist hier ein
 *     VERHALTENStest (der Admin-Riegel wirft), kein Quelltext-Scan: ein Scan
 *     auf die Schreibweise fixierte nur einen Namen und liefe bei jeder
 *     Umbenennung ins Leere.
 *
 * ⚠️ KEIN Quelltext-Scan in dieser Datei → auch keine lokale Kopie von
 * `ohneKommentare()` (N-5). Jede Zusage haengt am Verhalten.
 *
 * ⚠️ N-1 (Sitzungs-Secret) greift hier NICHT: `_lib/helferZugang` ist
 * vollstaendig gemockt, `createHelferSitzung` wird auf keinem Pfad erreicht.
 */

/**
 * Die Vorrichtung liegt in `vi.hoisted`, wie im Bestand
 * (`_actions/check.test.ts:78-81`, `_actions/gate.test.ts:71`): `vi.mock` wird
 * an den Dateikopf gehoben, ein Modulebenen-`const` waere zu diesem Zeitpunkt
 * noch in der temporalen Totzone — der Import von `./buchung` liefe dann in
 * einen `ReferenceError` statt in den Test.
 */
const { revalidiert, riegel, adminRiegel } = vi.hoisted(() => ({
  revalidiert: [] as string[],
  riegel: vi.fn<(db: unknown) => Promise<unknown>>(),
  adminRiegel: vi.fn<() => Promise<unknown>>(),
}));

vi.mock("next/cache", () => ({
  revalidatePath: (p: string) => { revalidiert.push(p); },
}));

/*
 * Das ZIELCOOKIE — die Buchung am Regal liest es, weil das Ziel aus der Insel
 * eine Behauptung des Clients ist und das Cookie die Erinnerung des Servers.
 */
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (name === "helfer_ziel" && zielCookie !== undefined ? { name, value: zielCookie } : undefined) }),
}));

vi.mock("../_lib/helferZugang", () => ({
  requireHelferSchreibend: (db: unknown) => riegel(db),
}));

vi.mock("../_lib/zugang", () => ({
  requireLagerbuchAdmin: () => adminRiegel(),
}));

/**
 * `getDb()` darf in diesem Lauf NIE fallen: jeder Aufruf uebergibt `t.db`
 * ausdruecklich. Ein Wurf statt eines Stubs macht einen vergessenen
 * db-Parameter laut statt still — sonst oeffnete der Test die ECHTE Moduldatei
 * unter `.data/` und schriebe hinein (`_actions/check.test.ts:96-99`).
 */
vi.mock("../_db/client", () => ({
  getDb: () => { throw new Error("getDb() im Test — jeder Aufruf uebergibt t.db"); },
}));

import {
  bucheZugang, bucheEntnahme, bucheEntnahmeHelfer, bucheUmlagerung, bucheAuffuellung,
  macheEntnahmeRueckgaengig,
} from "./buchung";

let t: TestDb;

const VIEWER = { sub: "u-admin", groups: ["lagerbuch"], name: "A. Verwaltung", email: null };

const ZUGANG_OK = {
  ok: true,
  zugang: {
    /*
     * DRK-305: `herkunft` ist der Diskriminator, aus dem `journalQuelle`,
     * `zugangsKennung` und `zugangsAkteur` ihre Antwort ziehen
     * (`_lib/zugangHerkunft.ts`). Eine Attrappe OHNE das Feld schreibt still
     * `quelleTyp: "oidc"` mit `quelleId: undefined` — die Action liefe durch,
     * und die gepruefte Journalzeile truege eine Quelle, die auf nichts
     * aufloest.
     */
    herkunft: "token" as const,
    tokenId: "tk1",
    code: "482-137",
    label: "RTW 1",
    laeuftAb: new Date(Date.now() + 3_600_000),
    fahrzeugBindung: null,
    reichweite: VOLLE_REICHWEITE,
  },
};

/**
 * DRK-300 — die AUSDRÜCKLICHE Verbrauchswahl. Sie steht in jedem Aufruf, der
 * ohne Fahrzeug bucht, und das ist keine Umständlichkeit: seit DRK-300 ist ein
 * FEHLENDES Ziel kein Verbrauch mehr, sondern „noch nichts gewählt" — und das
 * bucht nicht.
 */
const VERBRAUCH = { art: "verbrauch" } as const;

/**
 * Der rohe Cookie-Wert der Anfrage. Er trägt die Kärtchen-Kennung `tk1` —
 * dieselbe, die `ZUGANG_OK` führt.
 */
let zielCookie: string | undefined;

const JETZT = new Date("2026-06-15T10:00:00Z");

beforeEach(() => {
  // IDA-378: `bucheZugang` weist abgelaufene Chargen ab, die Entnahme ueberspringt
  // sie. Ohne feste Uhr liefen
  // die Verfallsmonate dieser Datei mit dem Kalender ab, und Zugangsfaelle
  // kippten auf die Abweisung. Nur `Date` — Zeitgeber bleiben echt.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(JETZT);
  revalidiert.length = 0;
  zielCookie = "tk1|verbrauch";
  riegel.mockResolvedValue(ZUGANG_OK);
  adminRiegel.mockResolvedValue(VIEWER);
  t = migrierteTestDb("lagerbuch-actions-buchung-");
  // ⚠️ `handlager` wird NICHT eingefuegt: Migration `0003_handlager.sql:16`
  // legt die Zeile an, ein zweiter Insert scheitert mit
  // `UNIQUE constraint failed`. Und `lagerorte` traegt KEIN `createdAt`
  // (`_db/schema.ts:32-43`) — der Plan druckt es ab (Regel 1, Befund 4).
  t.db.insert(lagerorte).values([
    { id: "fz-1", name: "RTW 1", typ: "fahrzeug", aktiv: true },
    { id: "fz-alt", name: "RTW alt", typ: "fahrzeug", aktiv: false },
    { id: "lager-2", name: "Aussenlager", typ: "lager", aktiv: true },
  ]).run();
  expect(t.db.select().from(lagerorte).all().some((l) => l.id === HANDLAGER_ID)).toBe(true);
  t.db.insert(artikel).values([
    { id: "art-1", name: "Mullbinde", einheit: "Stk", fach: "A-01",
      mindestbestand: 5, aktiv: true, createdAt: JETZT },
    // Der Artikel OHNE Bestand — er traegt den `leer`-Zweig und mit seinem
    // Namen die Zusage „der Satz nennt den Artikel".
    { id: "art-2", name: "Wärmedecke", einheit: "Stk", fach: "A-02",
      mindestbestand: 0, aktiv: true, createdAt: JETZT },
  ]).run();
  t.db.insert(chargen).values([
    { id: "ch-1", artikelId: "art-1", chargenNr: "L1", verfall: "2027-03", createdAt: JETZT },
  ]).run();
  // 10 Stueck Mullbinde im Handlager — direkt gesetzt, nicht ueber eine Action:
  // sonst haengt jeder Entnahme-Test am Zugang.
  t.db.insert(buchungen).values([
    { id: "b-seed", ts: JETZT, typ: "zugang", artikelId: "art-1", chargeId: "ch-1",
      lagerortId: HANDLAGER_ID, menge: 10, quelleTyp: "system", quelleId: "seed",
      referenz: null, kommentar: null },
  ]).run();
});

// ⚠️ `t.schliessen()`, NICHT `t.aufraeumen()`: `TestDb` hat genau `db`, `sqlite`
// und `schliessen` (Befund 11).
afterEach(() => { t.schliessen(); vi.clearAllMocks(); vi.useRealTimers(); });

/**
 * DIE PFADE, DIE EINE BUCHUNG AUSRAEUMT — seit DRK-374 die MODULWEITE Liste.
 *
 * ⚠️ HIER STAND DIE LISTE BIS DRK-374 AUSGESCHRIEBEN, mit der Begruendung „ein
 * Test, der dieselbe Konstante importiert, waere zu jeder Aenderung gruen". Das
 * Argument stimmt und traegt weiterhin — aber nur an EINER Stelle: der Sollwert
 * steht jetzt woertlich in `_lib/revalidierung.test.ts`, zusammen mit der
 * Liste. Haetten ihn alle sieben Schreibertests, waere „eine neue Flaeche"
 * wieder eine Aenderung an acht Stellen, nur in `*.test.ts` statt in
 * `_actions/`. Was HIER geprueft wird, ist die Frage, die nur dieser Test
 * beantworten kann: nimmt dieser Schreiber die Liste, und welche ID gibt er mit?
 *
 * Vier Review-Befunde in Folge haben je eine fehlende Flaeche gemeldet
 * (`verwaltung/bestellung`, `verwaltung/verfall`, `auffuellen`, dazu
 * `verwaltung/journal` und `verwaltung/lagerorte`), weil jeder Schreiber seine
 * eigene Liste fuehrte. Die Reihenfolge gehoert weiter zur Zusicherung: beide
 * Zugangswege raeumen WOERTLICH dasselbe aus.
 */
const ZUGANG_PFADE = () => [...BESTANDSFLAECHEN];

/** Alle Zeilen, die eine Action geschrieben hat — die Saatzeile bleibt draussen. */
function geschrieben() {
  return t.db.select().from(buchungen).all().filter((b) => b.quelleId !== "seed");
}
function fehlerVon(erg: { ok: boolean }) {
  return (erg as { ok: false; fehler: string }).fehler;
}
function feldFehlerVon(erg: { ok: boolean }) {
  return (erg as { ok: false; feldFehler?: Record<string, string> }).feldFehler;
}
function helferFehler(erg: { ok: boolean }) {
  return erg as { ok: false; grund: string; text: string };
}

describe("bucheZugang", () => {
  it("legt eine neue Charge an und bucht sie auf das Handlager", async () => {
    const erg = await bucheZugang(
      { artikelId: "art-1", menge: 10, neueCharge: { chargenNr: "L42", verfall: "2027-06" } },
      t.db,
    );
    expect(erg.ok).toBe(true);

    const neue = t.db.select().from(chargen).all().filter((c) => c.id !== "ch-1");
    expect(neue).toHaveLength(1);
    expect(neue[0]).toMatchObject({ artikelId: "art-1", chargenNr: "L42", verfall: "2027-06" });

    const b = geschrieben();
    expect(b).toHaveLength(1);
    // `quelleId` ist der `sub` des Viewers — die Verdrahtung Riegel → Journal.
    expect(b[0]).toMatchObject({
      typ: "zugang", menge: 10, artikelId: "art-1", chargeId: neue[0]!.id,
      lagerortId: HANDLAGER_ID, quelleTyp: "oidc", quelleId: "u-admin",
    });
    /*
     * INNERE Pfade, in dieser Reihenfolge (§3). Ein aeusserer Pfad trifft
     * nichts und wirft dabei nicht.
     *
     * ⚠️ DER BESTELLVORSCHLAG IST SEIT DEM CODEX-BEFUND P2 ZU PR #174 DABEI.
     * Ein Zugang nullt `bestelltAt` — nuetzt aber nichts, solange der Client
     * auf eine zwischengespeicherte Liste zurueckfaellt, die den gelieferten
     * Artikel weiter als „bestellt" fuehrt; solange er das tut, schlaegt ihn
     * die Bestellliste nie wieder vor. `markiereBestellt` raeumt denselben
     * Pfad aus demselben Grund: zwei Schreiber DERSELBEN Spalte duerfen sich
     * darin nicht unterscheiden.
     */
    expect(revalidiert).toEqual(ZUGANG_PFADE());
  });

  it("I5: lehnt eine Charge ab, die zu einem ANDEREN Artikel gehoert", async () => {
    /*
     * Ohne diese Pruefung entstuende „phantom, un-withdrawable Bestand": die
     * Buchung laege auf Artikel A, die Charge auf Artikel B. Der Bestand von A
     * stiege, und FEFO faende die Charge nie. Teil 3 hat die Invariante
     * ausdruecklich an Teil 5 abgegeben.
     */
    t.db.insert(chargen).values({
      id: "ch-fremd", artikelId: "art-2", chargenNr: "X", verfall: "2027-01", createdAt: JETZT,
    }).run();

    const erg = await bucheZugang({ artikelId: "art-1", menge: 1, chargeId: "ch-fremd" }, t.db);

    expect(erg.ok).toBe(false);
    expect(fehlerVon(erg)).toMatch(/gehört nicht zu diesem Artikel/);
    // Die Transaktion laeuft VOLLSTAENDIG zurueck.
    expect(geschrieben()).toEqual([]);
    expect(revalidiert).toEqual([]);
  });

  it("bucht auf eine Charge, die zu DIESEM Artikel gehoert", async () => {
    // Die Gegenprobe zu I5: die Pruefung darf den erlaubten Fall nicht mitfangen.
    const erg = await bucheZugang({ artikelId: "art-1", menge: 4, chargeId: "ch-1" }, t.db);
    expect(erg.ok).toBe(true);
    expect(geschrieben()).toHaveLength(1);
    expect(geschrieben()[0]).toMatchObject({ chargeId: "ch-1", menge: 4, typ: "zugang" });
  });

  it("setzt bestelltAt zurueck — Grundlage von „Ware offenbar eingetroffen“", async () => {
    // ⚠️ BEIDE Artikel werden markiert, nicht nur der gebuchte. Sonst traegt
    // die Zusicherung am Ende nichts: `art-2` waere ohne diese Zeile vor UND
    // nach dem Aufruf `null` (die Spalte ist nullable ohne Default,
    // `_db/schema.ts:78`), und ein `toBeNull()` darauf koennte konstruktiv nie
    // fehlschlagen.
    t.db.update(artikel).set({ bestelltAt: JETZT })
      .where(inArray(artikel.id, ["art-1", "art-2"])).run();
    // Ohne diese Vorbedingung waere `toBeNull()` unten auch dann gruen, wenn
    // nie eine Bestellmarkierung dagewesen waere — je Artikel eine, sonst
    // verschoebe ein fehlgeschlagenes Update auf `art-2` die Luecke nur.
    expect(t.db.select().from(artikel).where(eq(artikel.id, "art-1")).get()?.bestelltAt)
      .not.toBeNull();
    expect(t.db.select().from(artikel).where(eq(artikel.id, "art-2")).get()?.bestelltAt)
      .not.toBeNull();

    await bucheZugang(
      { artikelId: "art-1", menge: 1, neueCharge: { chargenNr: "L1", verfall: "2027-01" } },
      t.db,
    );

    expect(t.db.select().from(artikel).where(eq(artikel.id, "art-1")).get()?.bestelltAt)
      .toBeNull();
    /*
     * Und NUR bei diesem Artikel — DIE Zeile mit der Schadenswirkung.
     * Traeger ist das `.where(eq(artikel.id, v.artikelId))` in `buchung.ts`.
     * Ohne die Eingrenzung verloere JEDER Artikel des Bestands seine
     * Bestellmarkierung, sobald IRGENDWO ein Zugang gebucht wird: stiller
     * Datenverlust ueber die ganze Tabelle, der vorherige Wert ist NICHT
     * rekonstruierbar (`_db/schema.ts:76-77`), und die „Ware offenbar
     * eingetroffen"-Anzeige (§5.5) verloere fuer ALLE Positionen ihre
     * Grundlage. Der unveraenderte Zeitwert, nicht nur „irgendetwas nicht
     * Null": die Markierung soll UEBERLEBEN, nicht ersetzt werden.
     */
    expect(t.db.select().from(artikel).where(eq(artikel.id, "art-2")).get()?.bestelltAt?.getTime())
      .toBe(JETZT.getTime());
  });

  it("verlangt GENAU eine Chargenangabe — mit dem Grund am Feld", async () => {
    // ⚠️ `ok === false` ALLEIN traegt die Regel NICHT: ohne das `refine` liefe
    // der Fall „gar keine Charge" in ein NOT-NULL der Datenbank und waere
    // ebenfalls `ok:false`. Der Traeger ist der FELDFEHLER.
    const ohne = await bucheZugang({ artikelId: "art-1", menge: 1 }, t.db);
    expect(ohne.ok).toBe(false);
    expect(feldFehlerVon(ohne)?.chargeId).toBe("Wähl genau eine Charge.");

    const beides = await bucheZugang(
      { artikelId: "art-1", menge: 1, chargeId: "ch-1",
        neueCharge: { chargenNr: "L", verfall: "2027-01" } },
      t.db,
    );
    expect(beides.ok).toBe(false);
    expect(feldFehlerVon(beides)?.chargeId).toBe("Wähl genau eine Charge.");

    expect(geschrieben()).toEqual([]);
    expect(revalidiert).toEqual([]);
  });

  it("lehnt einen Verfall ab, der nicht YYYY-MM ist", async () => {
    const erg = await bucheZugang(
      { artikelId: "art-1", menge: 1, neueCharge: { chargenNr: "L", verfall: "06/2027" } },
      t.db,
    );
    expect(erg.ok).toBe(false);
    expect(feldFehlerVon(erg)?.["neueCharge.verfall"]).toMatch(/muss ein Monat sein/);
    // Ohne die Regex laege jetzt eine Charge mit unlesbarem Verfall in der DB —
    // und mit ihr eine kaputte Ampel und eine kaputte FEFO-Sortierung.
    expect(t.db.select().from(chargen).all()).toHaveLength(1);
  });

  it("lehnt eine Menge von 0 oder weniger ab", async () => {
    for (const menge of [0, -3]) {
      const erg = await bucheZugang(
        { artikelId: "art-1", menge, neueCharge: { chargenNr: "L", verfall: "2027-01" } },
        t.db,
      );
      expect(erg.ok).toBe(false);
      expect(feldFehlerVon(erg)?.menge).toMatch(/mindestens 1/);
    }
    expect(geschrieben()).toEqual([]);
  });
});

/**
 * IDA-378 — WARENEINGANG OHNE NUMMER, OHNE VERFALL, UND ABGELAUFEN NUR NACH
 * RUECKFRAGE. Die Uhr steht auf `JETZT` (2026-06): 2026-05 ist abgelaufen,
 * 2026-06 laeuft noch bis Monatsende.
 */
describe("bucheZugang — IDA-378", () => {
  it("nimmt eine leere Chargennummer an und bucht auf „ohne Nummer“", async () => {
    const erg = await bucheZugang(
      { artikelId: "art-1", menge: 2, neueCharge: { chargenNr: "  ", verfall: "2027-06" } },
      t.db,
    );
    expect(erg.ok).toBe(true);
    const neu = t.db.select().from(chargen).where(eq(chargen.verfall, "2027-06")).all();
    expect(neu).toHaveLength(1);
    expect(neu[0]).toMatchObject({ chargenNr: "ohne Nummer" });
    expect(geschrieben()[0]).toMatchObject({ chargeId: neu[0]!.id, menge: 2 });
  });

  it("nimmt „ohne Verfall“ als PSEUDO_VERFALL an — nie abgelaufen", async () => {
    const erg = await bucheZugang(
      { artikelId: "art-1", menge: 1, neueCharge: { chargenNr: "", verfall: PSEUDO_VERFALL } },
      t.db,
    );
    expect(erg.ok).toBe(true);
    expect(t.db.select().from(chargen).where(eq(chargen.verfall, PSEUDO_VERFALL)).get())
      .toMatchObject({ chargenNr: "ohne Verfall" });
  });

  it("weist eine NEUE abgelaufene Charge ohne Bestaetigung mit einem Satz ab", async () => {
    const erg = await bucheZugang(
      { artikelId: "art-1", menge: 1, neueCharge: { chargenNr: "ALT", verfall: "2026-05" } },
      t.db,
    );
    expect(erg.ok).toBe(false);
    expect(fehlerVon(erg)).toBe(
      "Verfall 05/2026 ist abgelaufen – bestätige den Zugang, um trotzdem zu buchen.",
    );
    expect(geschrieben()).toEqual([]);
    expect(t.db.select().from(chargen).where(eq(chargen.chargenNr, "ALT")).get()).toBeUndefined();
  });

  it("weist eine GEWAEHLTE abgelaufene Charge ohne Bestaetigung ab", async () => {
    t.db.insert(chargen).values({
      id: "ch-alt", artikelId: "art-1", chargenNr: "L0", verfall: "2026-05", createdAt: JETZT,
    }).run();
    const erg = await bucheZugang({ artikelId: "art-1", menge: 1, chargeId: "ch-alt" }, t.db);
    expect(erg.ok).toBe(false);
    expect(fehlerVon(erg)).toMatch(/^Verfall 05\/2026 ist abgelaufen/);
    expect(geschrieben()).toEqual([]);
  });

  it("bucht abgelaufen MIT Bestaetigung — neu wie gewaehlt", async () => {
    t.db.insert(chargen).values({
      id: "ch-alt", artikelId: "art-1", chargenNr: "L0", verfall: "2026-05", createdAt: JETZT,
    }).run();
    const gewaehlt = await bucheZugang(
      { artikelId: "art-1", menge: 1, chargeId: "ch-alt", abgelaufenBestaetigt: true }, t.db);
    const neu = await bucheZugang(
      { artikelId: "art-1", menge: 2, abgelaufenBestaetigt: true,
        neueCharge: { chargenNr: "ALT", verfall: "2020-01" } },
      t.db,
    );
    expect(gewaehlt.ok).toBe(true);
    expect(neu.ok).toBe(true);
    expect(geschrieben()).toHaveLength(2);
  });

  it("fragt im laufenden Monat nicht — abgelaufen ist erst das Monatsende", async () => {
    const erg = await bucheZugang(
      { artikelId: "art-1", menge: 1, neueCharge: { chargenNr: "JUNI", verfall: "2026-06" } },
      t.db,
    );
    expect(erg.ok).toBe(true);
  });
});

describe("bucheEntnahme", () => {
  it("IDA-378: null gebucht (nur Abgelaufenes oder nichts da) ist ein Fehler, keine Erfolgsmeldung", async () => {
    const erg = await bucheEntnahme({ artikelId: "art-2", menge: 1 }, t.db);
    expect(erg).toEqual({
      ok: false, fehler: "Nichts gebucht: im Handlager liegt davon nichts Verwendbares.",
    });
  });

  it("bucht ohne Ziel per FEFO aus dem Handlager ab", async () => {
    const erg = await bucheEntnahme({ artikelId: "art-1", menge: 3, kommentar: "Einsatz" }, t.db);

    expect(erg.ok).toBe(true);
    expect((erg as { ok: true; wert: { gebucht: number } }).wert.gebucht).toBe(3);
    const b = geschrieben();
    expect(b).toHaveLength(1);
    // VORZEICHENBEHAFTET: ein Abgang ist negativ.
    expect(b[0]).toMatchObject({
      typ: "entnahme", menge: -3, chargeId: "ch-1", lagerortId: HANDLAGER_ID,
      quelleTyp: "oidc", quelleId: "u-admin", kommentar: "Einsatz",
    });
    // Ohne Ziel-Fahrzeug bleibt `lagerortId` leer — kein Ortsschirm.
    expect(revalidiert).toEqual(ZUGANG_PFADE());
  });

  it("mit Ziel-Fahrzeug wird daraus eine Umlagerung — mit BEIDEN Legs, netto null", async () => {
    const erg = await bucheEntnahme({ artikelId: "art-1", menge: 4, zielLagerortId: "fz-1" }, t.db);
    expect(erg.ok).toBe(true);

    const um = geschrieben().filter((b) => b.typ === "umlagerung");
    // ⚠️ Die Summe ALLEIN traegt nichts: auf einer LEEREN Trefferliste ist sie
    // ebenfalls 0. Erst die Laenge macht daraus eine Zusage.
    expect(um).toHaveLength(2);
    expect(um.reduce((s, b) => s + b.menge, 0)).toBe(0);
    expect(um.find((b) => b.lagerortId === HANDLAGER_ID)).toMatchObject({ menge: -4 });
    // Der Verbrauch bleibt am Fahrzeug und sinkt erst beim naechsten Check.
    expect(um.find((b) => b.lagerortId === "fz-1")).toMatchObject({ menge: 4, chargeId: "ch-1" });
    // Die einzige Klammer zwischen den beiden Legs (§5.14.4).
    expect(um.every((b) => b.referenz === "entnahme-ziel:fz-1")).toBe(true);
    // KEIN Verbrauch: sonst zaehlte das Reporting eine interne Verschiebung
    // als Entnahme.
    expect(geschrieben().some((b) => b.typ === "entnahme")).toBe(false);
  });

  it("lehnt ein INAKTIVES Fahrzeug als Ziel ab", async () => {
    const erg = await bucheEntnahme({ artikelId: "art-1", menge: 1, zielLagerortId: "fz-alt" }, t.db);
    expect(erg.ok).toBe(false);
    expect(fehlerVon(erg)).toMatch(/Das Ziel gibt es nicht mehr/);
    expect(geschrieben()).toEqual([]);
    expect(revalidiert).toEqual([]);
  });

  it("lehnt ein UNBEKANNTES Ziel ab — mit dem fachlichen Satz, nicht mit dem der Datenbank", async () => {
    // ⚠️ `ok === false` allein traegt hier nichts: ohne die Pruefung schlaegt
    // der Fremdschluessel zu und die Action antwortet ebenfalls mit `false` —
    // dann aber mit „FOREIGN KEY constraint failed".
    const erg = await bucheEntnahme(
      { artikelId: "art-1", menge: 1, zielLagerortId: "gibtsnicht" }, t.db);
    expect(erg.ok).toBe(false);
    expect(fehlerVon(erg)).toMatch(/Das Ziel gibt es nicht mehr/);
    expect(geschrieben()).toEqual([]);
  });

  it("lehnt einen LAGERORT ab, der kein Fahrzeug ist", async () => {
    const erg = await bucheEntnahme(
      { artikelId: "art-1", menge: 1, zielLagerortId: "lager-2" }, t.db);
    expect(erg.ok).toBe(false);
    expect(fehlerVon(erg)).toMatch(/Das Ziel gibt es nicht mehr/);
    expect(geschrieben()).toEqual([]);
  });

  it("das Handlager als Ziel ist KEINE Umlagerung, sondern Verbrauch", async () => {
    const erg = await bucheEntnahme(
      { artikelId: "art-1", menge: 2, zielLagerortId: HANDLAGER_ID }, t.db);

    // ⚠️ „keine Umlagerungszeile" allein traegt nichts — die faellt auch dann
    // weg, wenn die Action das Handlager als Fahrzeug ABWEIST und gar nichts
    // bucht. Der Traeger ist die ENTNAHME-Zeile.
    expect(erg.ok).toBe(true);
    expect((erg as { ok: true; wert: { gebucht: number } }).wert.gebucht).toBe(2);
    expect(geschrieben()).toHaveLength(1);
    expect(geschrieben()[0]).toMatchObject({ typ: "entnahme", menge: -2, lagerortId: HANDLAGER_ID });
    expect(geschrieben().some((b) => b.typ === "umlagerung")).toBe(false);
  });
});

/**
 * DRK-297 — der Zugang bekommt einen Zielort. `ARTIKEL_A`/`CHARGE_A`/`RTW1`
 * aus dem Aufgabenbrief heissen in dieser Datei `art-1`/`ch-1`/`fz-1` (die
 * bestehenden Fixture-Namen aus dem `beforeEach` oben, `fz-1` ist dort schon
 * ein AKTIVES Fahrzeug) — inhaltsgleich, an die vorhandene Vorrichtung
 * angepasst statt eine zweite parallele anzulegen.
 */
describe("bucheZugang mit Zielort (DRK-297)", () => {
  beforeEach(() => {
    t.db.insert(lagerorte).values([
      { id: "schrank-1", name: "Schrank 1", typ: "lager", parentId: HANDLAGER_ID, aktiv: true },
      { id: "schrank-alt", name: "Schrank alt", typ: "lager", parentId: HANDLAGER_ID, aktiv: false },
    ]).run();
  });

  it("bucht in den gewaehlten Schrank", async () => {
    const erg = await bucheZugang(
      { artikelId: "art-1", menge: 5, chargeId: "ch-1", zielLagerortId: "schrank-1" },
      t.db,
    );
    expect(erg.ok).toBe(true);
    expect(geschrieben()).toHaveLength(1);
    expect(geschrieben()[0]).toMatchObject({ typ: "zugang", lagerortId: "schrank-1" });
  });

  it("ohne Zielort landet der Zugang auf der Wurzel", async () => {
    const erg = await bucheZugang({ artikelId: "art-1", menge: 5, chargeId: "ch-1" }, t.db);
    expect(erg.ok).toBe(true);
    expect(geschrieben()[0]).toMatchObject({ typ: "zugang", lagerortId: HANDLAGER_ID });
  });

  /** DREI BEDINGUNGEN, EIN SATZ — dieselbe Form wie bei `bucheEntnahme`:
   *  ohne die Pruefung entschiede der Fremdschluessel und meldete
   *  „FOREIGN KEY constraint failed", was der Verwaltenden nichts sagt. */
  it("weist ein Fahrzeug als Zugangsziel ab", async () => {
    const erg = await bucheZugang(
      { artikelId: "art-1", menge: 5, chargeId: "ch-1", zielLagerortId: "fz-1" },
      t.db,
    );
    expect(erg).toMatchObject({ ok: false });
    expect(geschrieben()).toEqual([]);
  });

  it("weist einen stillgelegten Schrank ab", async () => {
    const erg = await bucheZugang(
      { artikelId: "art-1", menge: 5, chargeId: "ch-1", zielLagerortId: "schrank-alt" },
      t.db,
    );
    expect(erg).toMatchObject({ ok: false });
    expect(geschrieben()).toEqual([]);
  });
});

/**
 * DER DEAKTIVIERTE ARTIKEL — DRK-380.
 *
 * Die Entscheidung ist eine RICHTUNG, keine Sperre: auf einen deaktivierten
 * Artikel geht kein Material mehr ZU, sein Restbestand laesst sich aber weiter
 * abbuchen und umlagern. Deshalb haengen hier BEIDE Haelften — eine Datei, die
 * nur das Abweisen zusichert, waere auch dann gruen, wenn jemand spaeter alle
 * vier Buchungsarten sperrte und damit den Restbestand einfroere.
 *
 * ⚠️ DIE ZUSICHERUNG STEHT FUER BEIDE ZUGANGSWEGE, nicht nur fuer einen. Genau
 * das war der Befund, aus dem das Ticket entstand: eine Pruefung allein in
 * `bucheAuffuellung` waere die einzige Buchungsaktion des Moduls mit dieser
 * Regel, und derselbe Wareneingang aus dem Artikel-Drawer ginge weiter durch —
 * zwei Wahrheiten ueber denselben Vorgang.
 */
describe("DRK-380 — auf einen deaktivierten Artikel geht kein Material zu", () => {
  beforeEach(() => {
    t.db.insert(lagerorte).values([
      { id: "schrank-1", name: "Schrank 1", typ: "lager", parentId: HANDLAGER_ID, aktiv: true },
    ]).run();
    t.db.update(artikel).set({ aktiv: false }).where(eq(artikel.id, "art-1")).run();
  });

  it("bucheZugang weist ihn ab — mit einem Satz, nicht mit einem Wurf", async () => {
    const erg = await bucheZugang({ artikelId: "art-1", menge: 5, chargeId: "ch-1" }, t.db);
    expect(erg).toMatchObject({ ok: false });
    expect(fehlerVon(erg)).toMatch(/deaktiviert/);
    expect(geschrieben()).toEqual([]);
  });

  it("bucheAuffuellung weist ihn ab — mit `eingabe`, NICHT als Wurf", async () => {
    const erg = await bucheAuffuellung(
      {
        artikelId: "art-1", menge: 1, zielLagerortId: "schrank-1",
        charge: { art: "vorhanden", chargeId: "ch-1" },
      },
      t.db,
    );
    expect(helferFehler(erg).grund).toBe("eingabe");
    expect(helferFehler(erg).text).toMatch(/deaktiviert/);
    expect(geschrieben()).toEqual([]);
  });

  /**
   * ⚠️ DIE ABWEISUNG LEGT AUCH KEINE CHARGE AN. Der Zweig „Neue Charge" ist
   * der teurere: `zugangBuchen` legte die `chargen`-Zeile frueher an, als es
   * die Pruefung gab, und ein Rollback, der eine halb gebaute Lieferung
   * hinterliesse, waere still — die Chargenliste zeigte danach ein Los, auf
   * dem nie etwas lag.
   */
  it("legt dabei auch keine neue Charge an", async () => {
    await bucheZugang(
      {
        artikelId: "art-1", menge: 5,
        neueCharge: { chargenNr: "L-NEU", verfall: "2028-01" },
      },
      t.db,
    );
    expect(t.db.select().from(chargen).where(eq(chargen.chargenNr, "L-NEU")).get())
      .toBeUndefined();
  });

  /**
   * ⚠️ DIE GEGENPROBE IST DIE HAELFTE, DIE DEN RESTBESTAND RETTET. „Deaktiviert"
   * ist der Rueckfall des Loeschpfades fuer einen Artikel MIT Historie; wer den
   * Abgang mitsperrte, machte den vorhandenen Bestand unabbuchbar, und
   * `postenAmOrt` zeigt inaktive Artikel ausdruecklich weiter an, WEIL genau
   * sie aus der Kiste genommen werden muessen.
   */
  it("laesst die Entnahme zu — der Restbestand bleibt abbuchbar", async () => {
    const erg = await bucheEntnahme({ artikelId: "art-1", menge: 3 }, t.db);
    expect(erg).toMatchObject({ ok: true });
    expect(geschrieben()).toHaveLength(1);
    expect(geschrieben()[0]).toMatchObject({ typ: "entnahme", menge: -3 });
  });

  it("laesst die Umlagerung zu — Material darf weiter einsortiert werden", async () => {
    const erg = await bucheUmlagerung(
      {
        artikelId: "art-1", chargeId: "ch-1", menge: 2,
        vonLagerortId: HANDLAGER_ID, nachLagerortId: "schrank-1",
      },
      t.db,
    );
    expect(erg).toMatchObject({ ok: true });
    expect(geschrieben().every((b) => b.typ === "umlagerung")).toBe(true);
    expect(geschrieben().reduce((n, b) => n + b.menge, 0)).toBe(0);
  });
});

describe("bucheEntnahmeHelfer", () => {
  it("bucht mit quelleTyp token und dem CODE als quelleId", async () => {
    const erg = await bucheEntnahmeHelfer(
      { artikelId: "art-1", menge: 2, ziel: VERBRAUCH }, t.db);

    expect(erg.ok).toBe(true);
    expect((erg as { ok: true; wert: { gebucht: number } }).wert.gebucht).toBe(2);
    const b = geschrieben();
    expect(b).toHaveLength(1);
    // Der CODE, nicht die Token-Kennung: das Journal zeigt ihn als Klarnamen.
    expect(b[0]).toMatchObject({
      typ: "entnahme", menge: -2, lagerortId: HANDLAGER_ID,
      quelleTyp: "token", quelleId: "482-137",
    });
    expect(revalidiert).toEqual(ZUGANG_PFADE());
  });

  /**
   * DIE CHARGENWAHL — DRK-418.
   *
   * ⚠️ DIE ZWEITE CHARGE VERFAELLT FRUEHER ALS `ch-1`. Ohne diesen Unterschied
   * traefe FEFO ohnehin dieselbe Zeile, und jede Zusicherung hier waere von der
   * Vorgabe erfuellt — sie pruefte, dass die Wahl WIRKT, und bliebe gruen, wenn
   * sie ignoriert wuerde.
   */
  function zweiteCharge(): void {
    t.db.insert(chargen).values([
      // IDA-378: 09/2026 statt 01/2026 — eine ABGELAUFENE Charge nimmt FEFO
      // seither nicht mehr, und der Fall hier ist „verfaellt frueher".
      { id: "ch-frueh", artikelId: "art-1", chargenNr: "L0", verfall: "2026-09",
        createdAt: JETZT },
    ]).run();
    t.db.insert(buchungen).values([
      { id: "b-seed-frueh", ts: JETZT, typ: "zugang", artikelId: "art-1",
        chargeId: "ch-frueh", lagerortId: HANDLAGER_ID, menge: 6,
        quelleTyp: "system", quelleId: "seed", referenz: null, kommentar: null },
    ]).run();
  }

  it("ohne Angabe bucht weiterhin FEFO — die zuerst verfallende Charge", async () => {
    zweiteCharge();
    const erg = await bucheEntnahmeHelfer(
      { artikelId: "art-1", menge: 2, ziel: VERBRAUCH }, t.db);

    expect(erg.ok).toBe(true);
    expect(geschrieben()).toHaveLength(1);
    expect(geschrieben()[0]).toMatchObject({ chargeId: "ch-frueh", menge: -2 });
  });

  it("mit Angabe bucht GENAU diese Charge, auch wenn eine andere frueher verfaellt", async () => {
    zweiteCharge();
    const erg = await bucheEntnahmeHelfer(
      { artikelId: "art-1", menge: 2, ziel: VERBRAUCH, chargeId: "ch-1" }, t.db);

    expect(erg.ok).toBe(true);
    expect(geschrieben()).toHaveLength(1);
    expect(geschrieben()[0]).toMatchObject({ chargeId: "ch-1", menge: -2 });
  });

  /**
   * ⚠️ DIE WAHL GILT AUCH AUF DEM UMLAGERUNGSWEG, und das ist der Zweig, den
   * man vergisst. Beim Ziel-Fahrzeug wandert die Charge ausdruecklich MIT, damit
   * das Fahrzeug die Verfall-Herkunft behaelt — eine Wahl, die nur im
   * Verbrauchszweig wirkte, schriebe dem Fahrzeug still die falsche Charge zu,
   * und der naechste Check rechnete mit einem falschen Verfall.
   */
  it("mit ZIEL-FAHRZEUG wandert die GEWAEHLTE Charge mit", async () => {
    zweiteCharge();
    zielCookie = "tk1|fz:fz-1";
    const erg = await bucheEntnahmeHelfer(
      { artikelId: "art-1", menge: 2, ziel: { art: "fahrzeug", lagerortId: "fz-1" },
        chargeId: "ch-1" }, t.db);

    expect(erg.ok).toBe(true);
    const um = geschrieben().filter((b) => b.typ === "umlagerung");
    expect(um).toHaveLength(2);
    expect(um.every((b) => b.chargeId === "ch-1")).toBe(true);
    expect(um.reduce((sum, b) => sum + b.menge, 0)).toBe(0);
  });

  /**
   * IDA-295 — DER GESCANNTE SCHRANK WIRD ZUERST ANGEFASST.
   *
   * ⚠️ DIE CHARGE IM SCHRANK VERFAELLT SPAETER als die an der Wurzel. Ohne den
   * Unterschied naehme FEFO ueber den Handlager ohnehin die Schrankcharge, und
   * die Zusicherung hielte auch, wenn `ortId` ignoriert wuerde.
   */
  function schrankMitBestand(menge: number, aktiv = true): void {
    t.db.insert(lagerorte).values([
      { id: "schrank-1", name: "Schrank 1", typ: "lager", aktiv, parentId: HANDLAGER_ID,
        sortierung: 10 },
    ]).run();
    t.db.insert(chargen).values([
      { id: "ch-spaet", artikelId: "art-1", chargenNr: "L9", verfall: "2029-01", createdAt: JETZT },
    ]).run();
    t.db.insert(buchungen).values([
      { id: "b-seed-schrank", ts: JETZT, typ: "zugang", artikelId: "art-1",
        chargeId: "ch-spaet", lagerortId: "schrank-1", menge,
        quelleTyp: "system", quelleId: "seed", referenz: null, kommentar: null },
    ]).run();
  }

  it("mit Schrank bucht zuerst aus dem Schrank, auch gegen FEFO", async () => {
    schrankMitBestand(5);
    const erg = await bucheEntnahmeHelfer(
      { artikelId: "art-1", menge: 2, ziel: VERBRAUCH, ortId: "schrank-1" }, t.db);

    expect(erg.ok).toBe(true);
    expect(geschrieben()).toHaveLength(1);
    expect(geschrieben()[0]).toMatchObject({
      lagerortId: "schrank-1", chargeId: "ch-spaet", menge: -2,
    });
  });

  it("reicht der Schrank nicht, kommt der Rest wie bisher aus dem Handlager", async () => {
    schrankMitBestand(1);
    const erg = await bucheEntnahmeHelfer(
      { artikelId: "art-1", menge: 3, ziel: VERBRAUCH, ortId: "schrank-1" }, t.db);

    expect((erg as { ok: true; wert: { gebucht: number } }).wert.gebucht).toBe(3);
    const b = geschrieben();
    expect(b.find((z) => z.lagerortId === "schrank-1")?.menge).toBe(-1);
    expect(b.find((z) => z.lagerortId === HANDLAGER_ID)?.menge).toBe(-2);
  });

  it("mit ZIEL-FAHRZEUG kommt die Umlagerung aus dem Schrank", async () => {
    schrankMitBestand(5);
    zielCookie = "tk1|fz:fz-1";
    const erg = await bucheEntnahmeHelfer(
      { artikelId: "art-1", menge: 2, ziel: { art: "fahrzeug", lagerortId: "fz-1" },
        ortId: "schrank-1" }, t.db);

    expect(erg.ok).toBe(true);
    const um = geschrieben().filter((b) => b.typ === "umlagerung");
    expect(um.find((b) => b.menge < 0)).toMatchObject({ lagerortId: "schrank-1", menge: -2 });
    expect(um.find((b) => b.menge > 0)).toMatchObject({ lagerortId: "fz-1", menge: 2 });
  });

  /**
   * ⚠️ DIE ID KOMMT VOM CLIENT. Ein Fahrzeug, ein zweites Lager oder ein
   * stillgelegter Schrank sind kein Schrank-Kontext — die Buchung laeuft dann
   * genau wie ohne Angabe, statt von einem fremden Ort abzubuchen.
   */
  it.each([
    ["ein Fahrzeug", "fz-1"],
    ["ein zweites Lager", "lager-2"],
    ["eine unbekannte Id", "gibt-es-nicht"],
  ])("ignoriert %s als Schrank", async (_was, ortId) => {
    const erg = await bucheEntnahmeHelfer(
      { artikelId: "art-1", menge: 2, ziel: VERBRAUCH, ortId }, t.db);

    expect(erg.ok).toBe(true);
    expect(geschrieben()).toHaveLength(1);
    expect(geschrieben()[0]).toMatchObject({ lagerortId: HANDLAGER_ID, menge: -2 });
  });

  it("ignoriert einen stillgelegten Schrank und bucht FEFO ueber den Handlager", async () => {
    schrankMitBestand(5, false);
    const erg = await bucheEntnahmeHelfer(
      { artikelId: "art-1", menge: 2, ziel: VERBRAUCH, ortId: "schrank-1" }, t.db);

    expect(erg.ok).toBe(true);
    expect(geschrieben()[0]).toMatchObject({ lagerortId: HANDLAGER_ID, chargeId: "ch-1" });
  });

  /**
   * ⚠️ EINE FREMDE CHARGE BUCHT NICHTS UND MELDET ES — kein 200, das luegt.
   *
   * Die Zugehoerigkeit zum Artikel wird nicht im Schema geprueft, sondern im
   * Schreibpfad: `fefoAbbuchungImBereich` sucht mit `and(artikelId, id)`. Eine
   * fremde Id findet damit nichts, `gebucht` bleibt 0 — und der `leer`-Zweig
   * traegt den Artikelnamen. Wer hier eine zweite Pruefung einzoege, haette
   * zwei Wahrheiten ueber dieselbe Frage.
   */
  it("eine Charge, die dem Artikel nicht gehoert, bucht nichts", async () => {
    t.db.insert(chargen).values([
      { id: "ch-fremd", artikelId: "art-2", chargenNr: "X", verfall: "2027-03",
        createdAt: JETZT },
    ]).run();

    const erg = await bucheEntnahmeHelfer(
      { artikelId: "art-1", menge: 2, ziel: VERBRAUCH, chargeId: "ch-fremd" }, t.db);

    expect(erg.ok).toBe(false);
    expect(helferFehler(erg).grund).toBe("leer");
    expect(geschrieben()).toEqual([]);
    expect(revalidiert).toEqual([]);
  });

  /**
   * ⚠️ `null` IST „KEINE WAHL", NICHT „KEINE CHARGE". Die Insel schickt den
   * Schluessel zwar nur, wenn gewaehlt wurde — aber das Schema ist `nullish`,
   * und eine aeltere offene Seite oder ein anderer Aufrufer kann `null`
   * liefern. Verhielte sich das anders als das Fehlen, waere die Vorgabe von
   * der Nutzlastform abhaengig.
   */
  it("behandelt `chargeId: null` wie „nicht angegeben“", async () => {
    zweiteCharge();
    const erg = await bucheEntnahmeHelfer(
      { artikelId: "art-1", menge: 2, ziel: VERBRAUCH, chargeId: null }, t.db);

    expect(erg.ok).toBe(true);
    expect(geschrieben()[0]).toMatchObject({ chargeId: "ch-frueh" });
  });

  it("ein GESPERRTER Code bucht NICHT und meldet den Grund", async () => {
    riegel.mockResolvedValue({ ok: false, grund: "gesperrt" });

    const erg = await bucheEntnahmeHelfer({ artikelId: "art-1", menge: 1 }, t.db);

    expect(erg.ok).toBe(false);
    expect(helferFehler(erg).grund).toBe("gesperrt");
    expect(helferFehler(erg).text).toBe(RIEGEL_TEXTE.gesperrt);
    // Kein Erneuern-Feld: derselbe Code scheitert genauso.
    expect(darfErneuern("gesperrt")).toBe(false);
    expect(geschrieben()).toEqual([]);
    expect(revalidiert).toEqual([]);
  });

  it("eine ABGELAUFENE Sitzung bucht NICHT und meldet den ANDEREN Grund", async () => {
    // Der zweite Riegelfall steht hier eigens: nur er belegt, dass der Grund
    // DURCHgereicht und nicht fest verdrahtet wird — an ihm haengt, ob §7.4.4
    // das Erneuern-Feld ueberhaupt anbietet.
    riegel.mockResolvedValue({ ok: false, grund: "sitzung" });

    const erg = await bucheEntnahmeHelfer({ artikelId: "art-1", menge: 1 }, t.db);

    expect(helferFehler(erg).grund).toBe("sitzung");
    expect(helferFehler(erg).text).toBe(RIEGEL_TEXTE.sitzung);
    expect(darfErneuern("sitzung")).toBe(true);
    expect(geschrieben()).toEqual([]);
  });

  it("leeres Handlager ist ein FEHLER mit dem Artikelnamen — kein gruener Haken auf 0", async () => {
    /*
     * ⚠️ DER TEUERSTE ZUSTAND DER TABELLE AUS §7.3: „ein 200, das luegt."
     * FEFO bucht, was da ist — bei leerem Handlager null Stueck. Der Bestand
     * macht daraus „Entnahme gebucht: 0 × Waermedecke" MIT HAEKCHEN, und die
     * Helferin geht mit leeren Haenden zum Fahrzeug.
     */
    const erg = await bucheEntnahmeHelfer(
      { artikelId: "art-2", menge: 1, ziel: VERBRAUCH }, t.db);

    expect(erg.ok).toBe(false);
    expect(helferFehler(erg).grund).toBe("leer");
    // Der Server hat den Namen; die Insel muesste ihn sonst raten.
    expect(helferFehler(erg).text).toContain("Wärmedecke");
    expect(helferFehler(erg).text).toBe(leerText("Wärmedecke"));
    expect(darfErneuern("leer")).toBe(false);
    expect(geschrieben()).toEqual([]);
    // Nichts hat sich geaendert — also wird auch nichts neu erzeugt.
    expect(revalidiert).toEqual([]);
  });

  it("eine unbrauchbare Nutzlast meldet `eingabe`, NICHT `netz`", async () => {
    // ⚠️ Betreiberentscheidung B4 und Global Constraint 12: `"netz"` entsteht
    // NIE serverseitig — es ist der Grund, den der Client im `catch` selbst
    // setzt. Die Verbindung STEHT hier; sie hat gerade eine unvollstaendige
    // Nutzlast geliefert.
    for (const nutzlast of [{}, { artikelId: "art-1", menge: 0 }, { menge: 2 }]) {
      const erg = await bucheEntnahmeHelfer(nutzlast, t.db);
      expect(erg.ok).toBe(false);
      expect(helferFehler(erg).grund).toBe("eingabe");
      expect(helferFehler(erg).text.length).toBeGreaterThan(0);
    }
    expect(darfErneuern("eingabe")).toBe(false);
    expect(geschrieben()).toEqual([]);
    expect(revalidiert).toEqual([]);
  });

  it("der Riegel steht VOR dem Parsen — auf einer Nutzlast, die kein Schema besteht", async () => {
    // Liefe der Parse zuerst, kaeme `eingabe` statt der Sitzungsauskunft — und
    // die Helferin bekaeme „Eingabe unvollstaendig" statt „Kaertchen gesperrt".
    riegel.mockResolvedValue({ ok: false, grund: "gesperrt" });
    const erg = await bucheEntnahmeHelfer({}, t.db);
    expect(helferFehler(erg).grund).toBe("gesperrt");
  });

  /*
   * DRK-300 — DAS ZIEL AM REGAL. Die vier Tests darunter tragen zusammen die
   * Zusage des Tickets; einzeln trägt keiner sie.
   *
   * ⚠️ DER ERSTE IST DER TEURE. „Kein Ziel" und „ausdrücklich kein Fahrzeug"
   * sind zwei Zustände, nicht einer (Betreiberentscheidung, ClickUp DRK-300).
   * Fiele die Unterscheidung weg, buchte jede vergessene Wahl still Verbrauch —
   * der Bestand im Handlager sänke, das Material läge im Fahrzeug, und kein
   * Gate würde rot. Deshalb steht hier NICHT nur `ok === false`, sondern auch
   * „es wurde nichts geschrieben": ohne die zweite Zeile wäre der Test auch
   * dann grün, wenn die Action bucht und danach meckert.
   */
  it("OHNE Ziel wird NICHT gebucht — ein fehlendes Ziel ist kein Verbrauch", async () => {
    const erg = await bucheEntnahmeHelfer({ artikelId: "art-1", menge: 2 }, t.db);

    expect(erg.ok).toBe(false);
    expect(helferFehler(erg).grund).toBe("eingabe");
    expect(helferFehler(erg).text.length).toBeGreaterThan(0);
    expect(geschrieben()).toEqual([]);
    expect(revalidiert).toEqual([]);
  });

  it("mit ZIEL-FAHRZEUG wird daraus eine Umlagerung — BEIDE Legs, netto null", async () => {
    zielCookie = "tk1|fz:fz-1";
    const erg = await bucheEntnahmeHelfer(
      { artikelId: "art-1", menge: 4, ziel: { art: "fahrzeug", lagerortId: "fz-1" } }, t.db);

    expect(erg.ok).toBe(true);
    expect((erg as { ok: true; wert: { gebucht: number } }).wert.gebucht).toBe(4);

    const um = geschrieben().filter((b) => b.typ === "umlagerung");
    // ⚠️ Die Summe ALLEIN trägt nichts: auf einer LEEREN Trefferliste ist sie
    // ebenfalls 0. Erst die Länge macht daraus eine Zusage.
    expect(um).toHaveLength(2);
    expect(um.reduce((s, b) => s + b.menge, 0)).toBe(0);
    expect(um.find((b) => b.lagerortId === HANDLAGER_ID)).toMatchObject({ menge: -4 });
    // Die Charge wandert MIT — sonst verlöre das Fahrzeug die Verfall-Herkunft.
    expect(um.find((b) => b.lagerortId === "fz-1")).toMatchObject({ menge: 4, chargeId: "ch-1" });
    // Die einzige Klammer zwischen den beiden Legs (§5.14.4).
    expect(um.every((b) => b.referenz === "entnahme-ziel:fz-1")).toBe(true);
    // Der CODE bleibt die Quelle, auch auf dem Umlagerungsweg — sonst wäre die
    // Buchung im Journal namenlos.
    expect(um.every((b) => b.quelleTyp === "token" && b.quelleId === "482-137")).toBe(true);
    // KEIN Verbrauch: sonst zählte das Reporting eine interne Verschiebung als
    // Entnahme, und der Bestellvorschlag bestellte nach.
    expect(geschrieben().some((b) => b.typ === "entnahme")).toBe(false);
  });

  it("kappt am Handlagerbestand und hält die Netto-Null auch dann", async () => {
    zielCookie = "tk1|fz:fz-1";
    // 10 liegen da, 12 werden verlangt. Ein Ziel-Leg aus der VERLANGTEN Menge
    // erzeugte Bestand aus dem Nichts (I3) — und das fiele niemandem auf.
    const erg = await bucheEntnahmeHelfer(
      { artikelId: "art-1", menge: 12, ziel: { art: "fahrzeug", lagerortId: "fz-1" } }, t.db);

    expect(erg.ok).toBe(true);
    expect((erg as { ok: true; wert: { gebucht: number } }).wert.gebucht).toBe(10);
    const um = geschrieben().filter((b) => b.typ === "umlagerung");
    expect(um).toHaveLength(2);
    expect(um.reduce((s, b) => s + b.menge, 0)).toBe(0);
    expect(um.find((b) => b.lagerortId === "fz-1")).toMatchObject({ menge: 10 });
  });

  it("mit AUSDRÜCKLICHEM Verbrauch bucht es aus dem Handlager ab — ohne Referenz", async () => {
    const erg = await bucheEntnahmeHelfer(
      { artikelId: "art-1", menge: 2, ziel: VERBRAUCH }, t.db);

    expect(erg.ok).toBe(true);
    expect(geschrieben()).toHaveLength(1);
    expect(geschrieben()[0]).toMatchObject({
      typ: "entnahme", menge: -2, lagerortId: HANDLAGER_ID, referenz: null,
    });
  });

  it("lehnt ein untaugliches Ziel ab, OHNE zu werfen — und bucht nichts", async () => {
    /*
     * ⚠️ „OHNE zu werfen" ist die eigentliche Zusage. Der Verwaltungsweg darf
     * werfen — sein `catch` macht daraus einen Rückgabewert. `bucheEntnahmeHelfer`
     * hat bewusst KEIN try/catch (Global Constraint 12); ein Wurf schlüge bis zur
     * Fehlerseite durch, und dort steht in Produktion ein englischer Satz mit
     * `digest`. Das Telefon der Helferin zeigte also nicht „Fahrzeug wählen",
     * sondern eine Absturzseite.
     *
     * Das Handlager steht in der Liste, weil es EXISTIERT und AKTIV ist — eine
     * Prüfung, die nur auf „unbekannt" testet, ließe es durch, und die Buchung
     * legte Material vom Handlager ins Handlager.
     */
    for (const lagerortId of ["fz-alt", "lager-2", "gibtsnicht", HANDLAGER_ID]) {
      zielCookie = `tk1|fz:${lagerortId}`;
      const erg = await bucheEntnahmeHelfer(
        { artikelId: "art-1", menge: 1, ziel: { art: "fahrzeug", lagerortId } }, t.db);
      expect(erg.ok).toBe(false);
      expect(helferFehler(erg).grund).toBe("eingabe");
      // Der fachliche Satz, nicht der der Datenbank: ohne die Prüfung schlüge
      // der Fremdschlüssel zu und meldete „FOREIGN KEY constraint failed".
      // DRK-309: der Satz heisst „Diese Einheit steht nicht mehr zur
      // Auswahl" — das Ziel kann eine Tasche sein.
      expect(helferFehler(erg).text).toMatch(/Einheit/);
    }
    expect(geschrieben()).toEqual([]);
    expect(revalidiert).toEqual([]);
  });

  it("leeres Handlager bleibt auch MIT Ziel-Fahrzeug ein Fehler, kein Erfolg auf 0", async () => {
    zielCookie = "tk1|fz:fz-1";
    // Der `leer`-Zweig hing bisher allein am Verbrauchspfad. Läge er dort, wäre
    // eine Umlagerung von null Stück ein grüner Haken — und die Helferin ginge
    // mit leeren Händen und einer Erfolgsmeldung zum Fahrzeug.
    const erg = await bucheEntnahmeHelfer(
      { artikelId: "art-2", menge: 1, ziel: { art: "fahrzeug", lagerortId: "fz-1" } }, t.db);

    expect(erg.ok).toBe(false);
    expect(helferFehler(erg).grund).toBe("leer");
    expect(helferFehler(erg).text).toBe(leerText("Wärmedecke"));
    expect(geschrieben()).toEqual([]);
    expect(revalidiert).toEqual([]);
  });

  /*
   * ⚠️ REVIEW-BEFUND P1 ZU PR #140, ZWEITE RUNDE — das eingereichte Ziel muss
   * ZUR LAUFENDEN SITZUNG GEHÖREN, nicht nur zu einem aktiven Fahrzeug.
   *
   * Die Bindung im Cookie allein reicht NICHT: die Insel schickt ihr Ziel als
   * Nutzlast, und eine offene Artikelseite überlebt einen Kärtchenwechsel in
   * einem zweiten Tab. Ihre Buchung träfe dann mit dem NEUEN Sitzungscookie
   * ein und trüge das ALTE Fahrzeug — dem neuen Kärtchen zugeschrieben, auf
   * das Ziel der vorigen Schicht gebucht. Der Bestand wäre still falsch.
   *
   * Deshalb ist das Cookie hier die Wahrheit und die Nutzlast die Behauptung:
   * gebucht wird nur, wenn beide übereinstimmen.
   */
  it("lehnt ein Ziel ab, das nicht dem GEMERKTEN dieser Sitzung entspricht", async () => {
    zielCookie = "tk1|verbrauch";   // gemerkt ist Verbrauch …

    const erg = await bucheEntnahmeHelfer(
      // … die veraltete Seite schickt aber ein Fahrzeug.
      { artikelId: "art-1", menge: 2, ziel: { art: "fahrzeug", lagerortId: "fz-1" } }, t.db);

    expect(erg.ok).toBe(false);
    expect(helferFehler(erg).grund).toBe("eingabe");
    expect(geschrieben()).toEqual([]);
    expect(revalidiert).toEqual([]);
  });

  it("lehnt ein Ziel ab, das dem Kärtchen einer ANDEREN Schicht gehört", async () => {
    // Dasselbe Fahrzeug, aber gemerkt hat es eine andere Sitzung — auf dem
    // geteilten Telefon der häufigere Hergang.
    zielCookie = "tk-vorige|fz:fz-1";

    const erg = await bucheEntnahmeHelfer(
      { artikelId: "art-1", menge: 2, ziel: { art: "fahrzeug", lagerortId: "fz-1" } }, t.db);

    expect(erg.ok).toBe(false);
    expect(helferFehler(erg).grund).toBe("eingabe");
    expect(geschrieben()).toEqual([]);
  });

  it("lehnt ab, wenn GAR NICHTS gemerkt ist — auch bei tadelloser Nutzlast", async () => {
    zielCookie = undefined;

    const erg = await bucheEntnahmeHelfer(
      { artikelId: "art-1", menge: 2, ziel: VERBRAUCH }, t.db);

    expect(erg.ok).toBe(false);
    expect(helferFehler(erg).grund).toBe("eingabe");
    expect(geschrieben()).toEqual([]);
  });

  it("fragt den ADMIN-Riegel NICHT — der Helfer-Weg bucht auch ohne ihn", async () => {
    /*
     * VERHALTENStest statt Quelltext-Scan: ein Scan auf die Schreibweise
     * `requireLagerbuchAdmin` fixierte nur einen Namen und bliebe bei jeder
     * Umbenennung gruen. Hier WIRFT der Admin-Riegel — genau wie in Produktion
     * bei fehlender Gruppe (`notFound()`/`redirect()`).
     */
    adminRiegel.mockRejectedValue(new Error("kein Admin"));

    // Die Gegenprobe zuerst: der Mock ist scharf. Ohne sie waere die
    // Zusicherung darunter auch dann gruen, wenn der Riegel gar nichts taete.
    await expect(
      bucheZugang({ artikelId: "art-1", menge: 1, chargeId: "ch-1" }, t.db),
    ).rejects.toThrow("kein Admin");
    // ⚠️ Und die zweite Verwaltungs-Action GENAUSO. Ohne diese Zeile haenge
    // ihr Riegel allein an `_actions/guards.test.ts` — einer Datei, die bis
    // Teil 6 eingefroren ist und deren `toEqual([])` auch dann gruen ist, wenn
    // der Scan gar nichts aufgezaehlt hat.
    await expect(
      bucheEntnahme({ artikelId: "art-1", menge: 1 }, t.db),
    ).rejects.toThrow("kein Admin");

    const erg = await bucheEntnahmeHelfer(
      { artikelId: "art-1", menge: 1, ziel: VERBRAUCH }, t.db);
    expect(erg.ok).toBe(true);
    expect(adminRiegel).toHaveBeenCalledTimes(2); // nur die beiden Verwaltungswege oben
    expect(riegel).toHaveBeenCalledTimes(1);
  });
});

it("audit attributes the real helper mutation to confirmed shared access without the code", async () => {
  t.sqlite.exec("DELETE FROM audit_outbox");
  expect((await bucheEntnahmeHelfer(
    { artikelId: "art-1", menge: 2, ziel: VERBRAUCH }, t.db)).ok).toBe(true);
  const rows = t.sqlite.prepare("SELECT actor FROM audit_outbox").all() as { actor: string }[];
  expect(rows.length).toBeGreaterThan(0);
  for (const row of rows) expect(JSON.parse(row.actor)).toEqual({ kind: "access", id: "lagerbuch:token:tk1", name: "Gemeinsamer Zugangscode" });
  expect(JSON.stringify(rows)).not.toContain(ZUGANG_OK.zugang.code);
});

/**
 * DRK-305 — DIESELBE ACTION, ZWEITE HERKUNFT.
 *
 * Die Attrappe des Riegels liefert jetzt ein angemeldetes Konto. Geprüft wird,
 * was in die append-only-Zeile und ins Zugriffsprotokoll wandert — die beiden
 * Stellen, die eine vergessene Fallunterscheidung dauerhaft falsch machte.
 */
describe("DRK-305 — der angemeldete Weg bucht als PERSON", () => {
  const KONTO = {
    ok: true,
    zugang: {
      herkunft: "konto" as const,
      sub: "sub-42",
      name: "A. Verwaltung",
      laeuftAb: null,
      fahrzeugBindung: null,
      reichweite: VOLLE_REICHWEITE,
    },
  };

  beforeEach(() => {
    riegel.mockResolvedValue(KONTO);
    // Die Bindung des Ziel-Cookies trägt beim Konto den `sub` statt der
    // Kärtchen-Kennung (`zugangsKennung`).
    zielCookie = "sub-42|verbrauch";
  });

  it("schreibt quelleTyp oidc mit dem SUB — nicht token mit undefined", async () => {
    /*
     * ⚠️ DER FEHLERFALL, GEGEN DEN DIESER TEST STEHT, IST STILL. Ein fest
     * verdrahtetes `quelleTyp: "token"` schriebe eine OIDC-Kennung in die
     * Token-Spalte; `quelleAufloeser` suchte sie unter `tokens.code`, fände
     * nichts und zeigte die ROHE Kennung. Die Buchung gelänge, das Journal wäre
     * dauerhaft unlesbar — die Tabelle ist append-only.
     */
    const erg = await bucheEntnahmeHelfer(
      { artikelId: "art-1", menge: 2, ziel: VERBRAUCH }, t.db);

    expect(erg.ok).toBe(true);
    const b = geschrieben();
    expect(b).toHaveLength(1);
    expect(b[0]).toMatchObject({
      typ: "entnahme", menge: -2, quelleTyp: "oidc", quelleId: "sub-42",
    });
  });

  it("das Zugriffsprotokoll nennt die PERSON, nicht einen gemeinsamen Code", async () => {
    // `auditAccessActor` trägt den Namen „Gemeinsamer Zugangscode" und meint
    // ausdrücklich einen Zugang. Für eine namentlich angemeldete Person wäre
    // das schlicht falsch.
    t.sqlite.exec("DELETE FROM audit_outbox");
    expect((await bucheEntnahmeHelfer(
      { artikelId: "art-1", menge: 1, ziel: VERBRAUCH }, t.db)).ok).toBe(true);
    const rows = t.sqlite.prepare("SELECT actor FROM audit_outbox").all() as { actor: string }[];
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(JSON.parse(row.actor)).toEqual({ kind: "user", id: "sub-42", name: "A. Verwaltung" });
    }
  });

  it("die Ziel-Bindung gilt PRO PERSON — ein fremdes Cookie bucht nicht", async () => {
    // Dieselbe Zusage wie beim Kärtchen: die Wahl gehört ihrer Sitzung. Auf
    // einem geteilten Telefon buchte sonst die nächste Person auf das Ziel der
    // vorigen, ohne je gewählt zu haben.
    zielCookie = "tk1|verbrauch";
    const erg = await bucheEntnahmeHelfer(
      { artikelId: "art-1", menge: 1, ziel: VERBRAUCH }, t.db);
    expect(erg.ok).toBe(false);
    expect(geschrieben()).toEqual([]);
  });
});

/**
 * DRK-338 — DAS UMLAGERN ZWISCHEN ZWEI ORTEN DES HANDLAGERS.
 *
 * Was diese Faelle tragen, und warum jeweils GENAU DIESER:
 *
 *   - Die CHARGE bleibt dieselbe und die HANDLAGER-SUMME aendert sich nicht.
 *     Beides zusammen, nicht einzeln: die Summe allein waere auch dann gruen,
 *     wenn gar nichts gebucht wurde, die Charge allein auch dann, wenn zwei
 *     Zeilen mit gleichem Vorzeichen entstuenden.
 *   - FEFO WAEHLT DIE CHARGE NICHT. Der Traeger ist ein Schrank mit einer
 *     frueher und einer spaeter verfallenden Charge: gewaehlt wird die
 *     SPAETERE. Ohne den `chargeId`-Durchgriff buchte die Umlagerung still die
 *     frueh verfallende um — Netto bleibt null, der Handlager-Bestand stimmt,
 *     und nur die Ortsangabe je Charge ist falsch. Append-only: nicht heilbar.
 *   - Der QUELLORT ist einelementig. Traeger: dieselbe Charge liegt in ZWEI
 *     Schraenken; gebucht wird nur aus dem gewaehlten. Ein Bereich statt eines
 *     Ortes holte sich die Menge still aus dem Nachbarschrank.
 *   - Eine ZU GROSSE Menge rollt ALLES zurueck. Zugesichert wird nicht nur der
 *     Fehler (der kaeme auch aus einem Tippfehler im Schema), sondern dass
 *     KEINE Zeile steht.
 *   - Ein FAHRZEUG ist weder Quelle noch Ziel — sonst aenderte sich die
 *     Handlager-Summe doch, und der Fremdschluessel liesse es klaglos durch.
 *   - Aus einem STILLGELEGTEN Schrank darf man heraus, hinein nicht. Genau
 *     dafuer legt man einen Schrank stille.
 */
describe("bucheUmlagerung (DRK-338)", () => {
  /** Die Handlager-Summe ueber alle Orte des Bereichs — die Zusage aus AK 2. */
  function handlagerSumme(): number {
    return t.db.select().from(buchungen).all()
      .filter((b) => [HANDLAGER_ID, "schrank-1", "schrank-2", "schrank-alt"].includes(b.lagerortId))
      .reduce((s, b) => s + b.menge, 0);
  }
  function bestandAn(ortId: string, chargeId?: string): number {
    return t.db.select().from(buchungen).all()
      .filter((b) => b.lagerortId === ortId && (!chargeId || b.chargeId === chargeId))
      .reduce((s, b) => s + b.menge, 0);
  }

  beforeEach(() => {
    t.db.insert(lagerorte).values([
      { id: "schrank-1", name: "Schrank 1", typ: "lager", parentId: HANDLAGER_ID,
        aktiv: true, sortierung: 10 },
      { id: "schrank-2", name: "GF-Schrank", typ: "lager", parentId: HANDLAGER_ID,
        aktiv: true, sortierung: 90 },
      { id: "schrank-alt", name: "Schrank alt", typ: "lager", parentId: HANDLAGER_ID,
        aktiv: false, sortierung: 50 },
    ]).run();
    // Eine ZWEITE Charge desselben Artikels, die FRUEHER verfaellt als `ch-1`
    // (2027-03) — sie ist der Traeger der FEFO-Zusage.
    t.db.insert(chargen).values([
      { id: "ch-frueh", artikelId: "art-1", chargenNr: "L0", verfall: "2026-09",
        createdAt: JETZT },
    ]).run();
    t.db.insert(buchungen).values([
      { id: "b-s1-spaet", ts: JETZT, typ: "zugang", artikelId: "art-1", chargeId: "ch-1",
        lagerortId: "schrank-1", menge: 6, quelleTyp: "system", quelleId: "seed",
        referenz: null, kommentar: null },
      { id: "b-s1-frueh", ts: JETZT, typ: "zugang", artikelId: "art-1", chargeId: "ch-frueh",
        lagerortId: "schrank-1", menge: 4, quelleTyp: "system", quelleId: "seed",
        referenz: null, kommentar: null },
      // DIESELBE Charge ein zweites Mal — im stillgelegten Schrank.
      { id: "b-alt-spaet", ts: JETZT, typ: "zugang", artikelId: "art-1", chargeId: "ch-1",
        lagerortId: "schrank-alt", menge: 3, quelleTyp: "system", quelleId: "seed",
        referenz: null, kommentar: null },
    ]).run();
  });

  it("verschiebt die Menge und laesst die Handlager-Summe unveraendert", async () => {
    const vorher = handlagerSumme();
    const erg = await bucheUmlagerung(
      { artikelId: "art-1", chargeId: "ch-1", vonLagerortId: "schrank-1",
        nachLagerortId: "schrank-2", menge: 5 },
      t.db,
    );
    expect(erg.ok).toBe(true);
    expect(handlagerSumme()).toBe(vorher);
    expect(bestandAn("schrank-1", "ch-1")).toBe(1);
    expect(bestandAn("schrank-2", "ch-1")).toBe(5);
  });

  it("zwei Umlagerungen in derselben Sekunde sind zwei Vorgaenge (IDA-378)", async () => {
    for (const menge of [2, 3]) {
      await bucheUmlagerung(
        { artikelId: "art-1", chargeId: "ch-1", vonLagerortId: "schrank-1",
          nachLagerortId: "schrank-2", menge },
        t.db,
      );
    }
    const legs = t.db.select().from(buchungen).all().filter((b) => b.typ === "umlagerung");
    const vorgaenge = new Set(legs.map((b) => b.id.split(":")[0]));
    expect(legs).toHaveLength(4);
    expect(vorgaenge.size).toBe(2);
  });

  it("schreibt beide Legs als `umlagerung` mit derselben Charge und Referenz", async () => {
    await bucheUmlagerung(
      { artikelId: "art-1", chargeId: "ch-1", vonLagerortId: "schrank-1",
        nachLagerortId: "schrank-2", menge: 5 },
      t.db,
    );
    const neu = geschrieben();
    expect(neu).toHaveLength(2);
    for (const zeile of neu) {
      expect(zeile.typ).toBe("umlagerung");
      expect(zeile.chargeId).toBe("ch-1");
      expect(zeile.referenz).toBe("umlagerung:schrank-2");
    }
    expect(neu.map((b) => `${b.lagerortId}:${b.menge}`).sort())
      .toEqual(["schrank-1:-5", "schrank-2:5"]);
  });

  /**
   * ⚠️ DER TRAEGER DES GANZEN TICKETS. `ch-frueh` verfaellt 2026-09 und `ch-1`
   * erst 2027-03; FEFO griffe also zur frueheren. Gewaehlt wird die spaetere —
   * und genau die muss wandern, denn sie ist die, die jemand in der Hand hatte.
   */
  it("bucht die GEWAEHLTE Charge um, nicht die nach FEFO aelteste", async () => {
    await bucheUmlagerung(
      { artikelId: "art-1", chargeId: "ch-1", vonLagerortId: "schrank-1",
        nachLagerortId: "schrank-2", menge: 2 },
      t.db,
    );
    expect(bestandAn("schrank-2", "ch-1")).toBe(2);
    expect(bestandAn("schrank-2", "ch-frueh")).toBe(0);
    expect(bestandAn("schrank-1", "ch-frueh")).toBe(4);
  });

  /**
   * Dieselbe Charge liegt in `schrank-1` (6) UND in `schrank-alt` (3). Gebucht
   * werden 6 aus `schrank-1` — ginge die Quelle als BEREICH hinein, holte sich
   * FEFO den Rest still aus dem Nachbarschrank.
   */
  it("nimmt ausschliesslich aus dem gewaehlten Quellort", async () => {
    const erg = await bucheUmlagerung(
      { artikelId: "art-1", chargeId: "ch-1", vonLagerortId: "schrank-1",
        nachLagerortId: "schrank-2", menge: 6 },
      t.db,
    );
    expect(erg.ok).toBe(true);
    expect(bestandAn("schrank-1", "ch-1")).toBe(0);
    expect(bestandAn("schrank-alt", "ch-1")).toBe(3);
  });

  it("rollt eine zu grosse Menge VOLLSTAENDIG zurueck und nennt den vorhandenen Rest", async () => {
    const erg = await bucheUmlagerung(
      { artikelId: "art-1", chargeId: "ch-1", vonLagerortId: "schrank-1",
        nachLagerortId: "schrank-2", menge: 7 },
      t.db,
    );
    expect(erg.ok).toBe(false);
    expect(fehlerVon(erg)).toContain("Schrank 1");
    expect(fehlerVon(erg)).toContain("6");
    // ⚠️ NICHT NUR DER FEHLER: eine teilweise gebuchte Umlagerung liesse den
    // Buchstand an BEIDEN Orten falsch stehen.
    expect(geschrieben()).toHaveLength(0);
  });

  it("weist ein Fahrzeug als Ziel ab", async () => {
    const erg = await bucheUmlagerung(
      { artikelId: "art-1", chargeId: "ch-1", vonLagerortId: "schrank-1",
        nachLagerortId: "fz-1", menge: 1 },
      t.db,
    );
    expect(erg.ok).toBe(false);
    expect(fehlerVon(erg)).toContain("Handlager");
    expect(geschrieben()).toHaveLength(0);
  });

  it("weist ein Fahrzeug als Quelle ab", async () => {
    const erg = await bucheUmlagerung(
      { artikelId: "art-1", chargeId: "ch-1", vonLagerortId: "fz-1",
        nachLagerortId: "schrank-2", menge: 1 },
      t.db,
    );
    expect(erg.ok).toBe(false);
    expect(geschrieben()).toHaveLength(0);
  });

  it("laesst aus einem stillgelegten Schrank HERAUS umlagern", async () => {
    const erg = await bucheUmlagerung(
      { artikelId: "art-1", chargeId: "ch-1", vonLagerortId: "schrank-alt",
        nachLagerortId: "schrank-2", menge: 3 },
      t.db,
    );
    expect(erg.ok).toBe(true);
    expect(bestandAn("schrank-alt", "ch-1")).toBe(0);
    expect(bestandAn("schrank-2", "ch-1")).toBe(3);
  });

  it("weist einen stillgelegten Schrank als ZIEL ab", async () => {
    const erg = await bucheUmlagerung(
      { artikelId: "art-1", chargeId: "ch-1", vonLagerortId: "schrank-1",
        nachLagerortId: "schrank-alt", menge: 1 },
      t.db,
    );
    expect(erg.ok).toBe(false);
    expect(fehlerVon(erg)).toContain("stillgelegt");
    expect(geschrieben()).toHaveLength(0);
  });

  /** I5 — dieselbe Zusage wie beim Zugang, aus demselben Grund. */
  it("weist eine Charge ab, die zu einem anderen Artikel gehoert", async () => {
    t.db.insert(chargen).values([
      { id: "ch-fremd", artikelId: "art-2", chargenNr: "X", verfall: "2027-01",
        createdAt: JETZT },
    ]).run();
    const erg = await bucheUmlagerung(
      { artikelId: "art-1", chargeId: "ch-fremd", vonLagerortId: "schrank-1",
        nachLagerortId: "schrank-2", menge: 1 },
      t.db,
    );
    expect(erg.ok).toBe(false);
    expect(geschrieben()).toHaveLength(0);
  });

  it("weist Quelle gleich Ziel am Feld ab", async () => {
    const erg = await bucheUmlagerung(
      { artikelId: "art-1", chargeId: "ch-1", vonLagerortId: "schrank-1",
        nachLagerortId: "schrank-1", menge: 1 },
      t.db,
    );
    expect(erg.ok).toBe(false);
    expect(feldFehlerVon(erg)?.nachLagerortId).toBeTruthy();
    expect(geschrieben()).toHaveLength(0);
  });

  it("fragt den Admin-Riegel", async () => {
    adminRiegel.mockRejectedValueOnce(new Error("kein Admin"));
    await expect(bucheUmlagerung(
      { artikelId: "art-1", chargeId: "ch-1", vonLagerortId: "schrank-1",
        nachLagerortId: "schrank-2", menge: 1 },
      t.db,
    )).rejects.toThrow("kein Admin");
    expect(geschrieben()).toHaveLength(0);
  });
});

/**
 * DRK-193 — DER TREIBERTEXT KOMMT NICHT AUF DEN SCHIRM, DER FACHLICHE SATZ SCHON.
 *
 * ⚠️ DIESE DATEI HAT DIE ZWEITE HAELFTE SCHON LANGE. Vier Tests weiter oben
 * sichern zu, dass die deutschen Saetze der Pruefungen DURCHKOMMEN — „gehört
 * nicht zu diesem Artikel", „Fahrzeug", „Handlager", „stillgelegt". Sie sind
 * der Grund, warum das Ternaer im `catch` nicht einfach durch einen festen
 * Satz ersetzt werden kann; bei der Abnahme (T176-A) wurde genau das versucht
 * und zurueckgebaut.
 *
 * WAS FEHLTE, IST DIE ERSTE HAELFTE: dass ein Fehler, der NICHT fachlich ist,
 * hinter dem Rueckfall bleibt. `e instanceof Error` traf beides, und damit
 * stand ein „FOREIGN KEY constraint failed" wortwoertlich im Formular der
 * Verwaltenden.
 *
 * ⚠️ DER FEHLER WIRD ECHT ERZEUGT, NICHT GEMOCKT, und das ist der Punkt: ein
 * geworfener `new Error("…")` aus einem Mock bewiese nur, dass `instanceof`
 * funktioniert. Hier wirft der TREIBER auf genau dem Weg, auf dem er es im
 * Betrieb taete — einmal an einem Fremdschluessel, zweimal an einer Tabelle,
 * die es nicht mehr gibt. Beides passiert INNERHALB der Transaktion, also
 * hinter den fachlichen Pruefungen: die Wege kommen nachweislich bis dorthin.
 *
 * ⚠️ ZUGESICHERT WIRD DER RUECKFALLSATZ WOERTLICH, nicht nur „nicht der
 * Treibertext". Eine Zusicherung auf die ABWESENHEIT von „SQLITE" oder
 * „constraint" waere auch dann gruen, wenn der `catch` eine leere Zeichenkette
 * lieferte — und eine leere Fehlermeldung ist genau die Lage, in der jemand
 * neu laedt und nichts erfaehrt.
 */
describe("DRK-193 — Treiberfehler gegen fachlichen Satz", () => {
  /**
   * Der Fremdschluessel `chargen.artikel_id → artikel.id`, scharfgestellt durch
   * `foreign_keys = ON` in `migrierteTestDb`. `bucheZugang` prueft den Artikel
   * NICHT vorab (anders als `bucheAuffuellung`) — der Weg laeuft also bis in
   * den Einschub und scheitert dort am Treiber.
   */
  it("bucheZugang: ein Fremdschluesselfehler wird zum Rueckfallsatz", async () => {
    const erg = await bucheZugang(
      { artikelId: "art-gibt-es-nicht", menge: 1,
        neueCharge: { chargenNr: "L9", verfall: "2027-06" } },
      t.db,
    );
    expect(erg.ok).toBe(false);
    expect(fehlerVon(erg)).toBe("Der Zugang konnte nicht gebucht werden. Versuch es bitte noch einmal.");
    expect(geschrieben()).toEqual([]);
    expect(revalidiert).toEqual([]);
  });

  /**
   * ⚠️ DIE TABELLE FAELLT ERST NACH DEM AUFBAU. `fefoAbbuchungImBereich` liest
   * `buchungen`, um den Bestand zu bestimmen — der Wurf kommt also aus dem
   * Schreibpfad und nicht aus einer Pruefung davor. Dass die Eingabe selbst
   * gueltig ist, zeigt der Erfolgsfall weiter oben mit denselben Werten.
   */
  it("bucheEntnahme: ein Treiberfehler wird zum Rueckfallsatz", async () => {
    t.sqlite.exec("DROP TABLE buchungen");
    const erg = await bucheEntnahme(
      { artikelId: "art-1", menge: 1, zielLagerortId: HANDLAGER_ID },
      t.db,
    );
    expect(erg.ok).toBe(false);
    expect(fehlerVon(erg)).toBe("Die Entnahme konnte nicht gebucht werden. Versuch es bitte noch einmal.");
    expect(revalidiert).toEqual([]);
  });

  /**
   * ⚠️ HIER LIEGEN DIE DREI FACHLICHEN PRUEFUNGEN VOR DEM SCHREIBPFAD (Charge,
   * Bereich, Ziel aktiv) — sie lesen `chargen` und `lagerorte` und kommen
   * durch. Erst `umlagerungVonOrt` fasst `buchungen` an. Der Test zeigt damit
   * beides zugleich: die Pruefungen greifen nicht, und trotzdem steht kein
   * Treibertext im Formular.
   */
  it("bucheUmlagerung: ein Treiberfehler wird zum Rueckfallsatz", async () => {
    t.db.insert(lagerorte).values([
      { id: "schrank-1", name: "Schrank 1", typ: "lager", parentId: HANDLAGER_ID,
        aktiv: true, sortierung: 10 },
      { id: "schrank-2", name: "GF-Schrank", typ: "lager", parentId: HANDLAGER_ID,
        aktiv: true, sortierung: 90 },
    ]).run();
    t.sqlite.exec("DROP TABLE buchungen");
    const erg = await bucheUmlagerung(
      { artikelId: "art-1", chargeId: "ch-1", vonLagerortId: "schrank-1",
        nachLagerortId: "schrank-2", menge: 1 },
      t.db,
    );
    expect(erg.ok).toBe(false);
    expect(fehlerVon(erg)).toBe("Die Umlagerung konnte nicht gebucht werden. Versuch es bitte noch einmal.");
    expect(revalidiert).toEqual([]);
  });
});

/**
 * DRK-313 — DIE AUFFUELLANSICHT DER GF.
 *
 * Was hier haengt, und warum jeweils GENAU HIER:
 *
 *   - DER RIEGEL IST DER DER VERWALTUNG, NICHT DER DES HELFERS. Das ist die
 *     Umsetzung von „nur fuer GF": ein Kaertchen erreicht diese Action nicht.
 *     Der Nachweis ist ein VERHALTENStest (der Admin-Riegel wirft, und dann
 *     steht nichts in `buchungen`), kein Quelltext-Scan — ein Scan auf die
 *     Schreibweise fixierte nur einen Namen.
 *   - DER ZIELORT IST PFLICHT, anders als bei `bucheZugang`. Ein fehlendes Ziel
 *     ist hier keine Vorgabe „Wurzel", sondern eine offene Entscheidung.
 *   - EIN STILLGELEGTER SCHRANK UND EIN FAHRZEUG WERDEN MIT EINEM SATZ
 *     ABGEWIESEN, nicht mit einem Wurf: beide Lagen entstehen ohne Zutun der
 *     Person, waehrend die Seite offen steht.
 *   - `referenz` BLEIBT `null` UND `typ` IST `zugang` — dieselbe Journalzeile
 *     wie aus dem Drawer der Verwaltung. Ein eigenes Praefix liesse denselben
 *     Vorgang doppelt gefuehrt aussehen.
 */
describe("bucheAuffuellung (DRK-313)", () => {
  beforeEach(() => {
    t.db.insert(lagerorte).values([
      { id: "schrank-1", name: "Schrank 1", typ: "lager", parentId: HANDLAGER_ID, aktiv: true },
      { id: "schrank-alt", name: "Schrank alt", typ: "lager", parentId: HANDLAGER_ID, aktiv: false },
    ]).run();
  });

  it("legt eine neue Charge an und bucht sie in den gewaehlten Schrank", async () => {
    const erg = await bucheAuffuellung(
      {
        artikelId: "art-1", menge: 4, zielLagerortId: "schrank-1",
        charge: { art: "neu", chargenNr: "L-NEU", verfall: "2028-01" },
      },
      t.db,
    );
    expect(erg).toMatchObject({ ok: true, wert: { gebucht: 4, ziel: "Schrank 1" } });
    expect(geschrieben()).toHaveLength(1);
    // ⚠️ DIESELBE ZEILE WIE AUS DEM DRAWER: `typ: "zugang"`, `referenz: null`.
    expect(geschrieben()[0]).toMatchObject({
      typ: "zugang", lagerortId: "schrank-1", menge: 4, referenz: null,
      quelleTyp: "oidc", quelleId: "u-admin",
    });
    const neu = t.db.select().from(chargen).where(eq(chargen.chargenNr, "L-NEU")).get();
    expect(neu).toMatchObject({ artikelId: "art-1", verfall: "2028-01" });
  });

  /**
   * ⚠️ OHNE DIESE KENNUNG ZERFAELLT EINE LIEFERUNG (Codex-Befund P1 zu PR #174).
   * Wer auf mehrere Schraenke verteilt, bucht mehrfach; die Insel muss nach der
   * ersten Buchung auf die ANGELEGTE Charge umschalten koennen, und die Kennung
   * dafuer kennt nur der Server. Es gibt keinen Eindeutigkeitsindex auf
   * `(artikel_id, chargen_nr)` — zwei gleiche Zeilen waeren moeglich und in
   * FEFO nicht mehr zu unterscheiden.
   */
  it("gibt die Kennung der ANGELEGTEN Charge zurueck", async () => {
    const erg = await bucheAuffuellung(
      {
        artikelId: "art-1", menge: 4, zielLagerortId: "schrank-1",
        charge: { art: "neu", chargenNr: "L-NEU", verfall: "2028-01" },
      },
      t.db,
    );
    const wert = (erg as { ok: true; wert: { chargeId: string } }).wert;
    const zeile = t.db.select().from(chargen).where(eq(chargen.chargenNr, "L-NEU")).get();
    expect(wert.chargeId).toBe(zeile?.id);

    // Und mit genau dieser Kennung gebucht, entsteht KEINE zweite Zeile.
    await bucheAuffuellung(
      {
        artikelId: "art-1", menge: 2, zielLagerortId: HANDLAGER_ID,
        charge: { art: "vorhanden", chargeId: wert.chargeId },
      },
      t.db,
    );
    expect(
      t.db.select().from(chargen).all().filter((c) => c.chargenNr === "L-NEU"),
      "eine physische Charge bleibt EINE Zeile",
    ).toHaveLength(1);
  });

  it("gibt bei einer VORHANDENEN Charge deren Kennung unveraendert zurueck", async () => {
    const erg = await bucheAuffuellung(
      {
        artikelId: "art-1", menge: 1, zielLagerortId: "schrank-1",
        charge: { art: "vorhanden", chargeId: "ch-1" },
      },
      t.db,
    );
    expect(erg).toMatchObject({ ok: true, wert: { chargeId: "ch-1" } });
  });

  it("bucht auf eine VORHANDENE Charge, ohne eine zweite anzulegen", async () => {
    const erg = await bucheAuffuellung(
      {
        artikelId: "art-1", menge: 2, zielLagerortId: HANDLAGER_ID,
        charge: { art: "vorhanden", chargeId: "ch-1" },
      },
      t.db,
    );
    expect(erg).toMatchObject({ ok: true, wert: { gebucht: 2 } });
    expect(geschrieben()[0]).toMatchObject({ chargeId: "ch-1", lagerortId: HANDLAGER_ID });
    expect(t.db.select().from(chargen).all()).toHaveLength(1);
  });

  it("nennt die WURZEL beim Namen, unter dem sie zur Wahl stand", async () => {
    const erg = await bucheAuffuellung(
      {
        artikelId: "art-1", menge: 1, zielLagerortId: HANDLAGER_ID,
        charge: { art: "vorhanden", chargeId: "ch-1" },
      },
      t.db,
    );
    // Der Beleg auf dem Schirm nennt diesen Namen; er kommt aus dem SERVER,
    // damit ein umbenannter Ort nicht unter altem Namen quittiert wird.
    expect(erg).toMatchObject({ ok: true, wert: { ziel: "Handlager ohne Schrank" } });
  });

  /**
   * ⚠️ DIE WURZEL UND EIN SCHRANK KOENNEN GLEICH HEISSEN, und NUR sie beide:
   * `idx_lagerorte_name_je_parent` (DRK-367) deckt Kinder, nicht die Wurzel.
   * Zwei optisch identische Zeilen in der Schrankwahl sind der teuerste stille
   * Ausgang dieser Flaeche — der Klick trifft die richtige `id`, die Person
   * weiss nur nicht, welche das ist. Dieselbe Abhilfe wie bei den Zaehlorten.
   */
  it("macht zwei gleichnamige Ziele unterscheidbar, statt sie doppelt anzubieten", async () => {
    t.db.insert(lagerorte).values([
      { id: "schrank-dublette", name: "Handlager ohne Schrank", typ: "lager",
        parentId: HANDLAGER_ID, aktiv: true },
    ]).run();

    const erg = await bucheAuffuellung(
      {
        artikelId: "art-1", menge: 1, zielLagerortId: HANDLAGER_ID,
        charge: { art: "vorhanden", chargeId: "ch-1" },
      },
      t.db,
    );
    expect(erg).toMatchObject({ ok: true });
    // Der Beleg nennt die WURZEL, und zwar unterscheidbar vom gleichnamigen
    // Schrank — sonst quittierte er eine Buchung, die genauso gut die andere
    // sein koennte.
    const wert = (erg as { ok: true; wert: { ziel: string } }).wert;
    expect(wert.ziel).toContain("Handlager ohne Schrank");
    expect(wert.ziel).not.toBe("Handlager ohne Schrank");
    expect(wert.ziel).toContain(HANDLAGER_ID);
  });

  it("setzt bestelltAt zurueck — dieselbe Zusage wie beim Zugang", async () => {
    t.db.update(artikel).set({ bestelltAt: JETZT }).where(eq(artikel.id, "art-1")).run();
    expect(t.db.select().from(artikel).where(eq(artikel.id, "art-1")).get()?.bestelltAt)
      .not.toBeNull();

    await bucheAuffuellung(
      {
        artikelId: "art-1", menge: 1, zielLagerortId: "schrank-1",
        charge: { art: "vorhanden", chargeId: "ch-1" },
      },
      t.db,
    );
    expect(t.db.select().from(artikel).where(eq(artikel.id, "art-1")).get()?.bestelltAt).toBeNull();
  });

  /**
   * ⚠️ WOERTLICH DIESELBE LISTE WIE `bucheZugang`, nicht bloss eine Obermenge.
   * Es ist derselbe Vorgang, nur eine andere Flaeche davor — und zwei Listen
   * fuer einen Vorgang waren die Ursache von DREI Review-Befunden in Folge
   * (`verwaltung/bestellung`, `verwaltung/verfall`, `auffuellen`). Ein
   * `arrayContaining` liesse die naechste Abweichung wieder durch; die
   * Gleichheit ist die Zusage.
   */
  it("raeumt WOERTLICH dieselben Pfade aus wie der Zugang aus der Verwaltung", async () => {
    await bucheAuffuellung(
      {
        artikelId: "art-1", menge: 1, zielLagerortId: "schrank-1",
        charge: { art: "vorhanden", chargeId: "ch-1" },
      },
      t.db,
    );
    expect(revalidiert).toEqual(ZUGANG_PFADE());
  });

  it("I5: lehnt eine Charge ab, die zu einem ANDEREN Artikel gehoert", async () => {
    const erg = await bucheAuffuellung(
      {
        artikelId: "art-2", menge: 1, zielLagerortId: "schrank-1",
        charge: { art: "vorhanden", chargeId: "ch-1" },
      },
      t.db,
    );
    expect(helferFehler(erg).grund).toBe("eingabe");
    expect(geschrieben()).toEqual([]);
  });

  it("weist einen stillgelegten Schrank ab — mit einem Satz, ohne zu werfen", async () => {
    const erg = await bucheAuffuellung(
      {
        artikelId: "art-1", menge: 1, zielLagerortId: "schrank-alt",
        charge: { art: "vorhanden", chargeId: "ch-1" },
      },
      t.db,
    );
    expect(helferFehler(erg).grund).toBe("eingabe");
    expect(helferFehler(erg).text).toMatch(/stillgelegt/);
    expect(geschrieben()).toEqual([]);
  });

  /**
   * ⚠️ WAS DIE AUSWAHL ANBIETET, MUSS DIE BUCHUNG ANNEHMEN (Codex-Befund P2 zu
   * PR #174). `zugangsZiele` steigt ueber `teilbaum` beliebig tief ab; ein Ort
   * unterhalb eines Schranks stand also zur Wahl und wurde vom Schreibpfad
   * trotzdem abgewiesen, weil der auf den DIREKTEN Elternteil prueft. Eine
   * angebotene Buchung, die immer scheitert.
   *
   * Heute nur per Import erreichbar (`createSchrank` verdrahtet
   * `parentId: HANDLAGER_ID`), aber genau darauf ist `teilbaum` gebaut.
   */
  it("nimmt einen Ort UNTERHALB eines Schranks an — die Auswahl bietet ihn an", async () => {
    t.db.insert(lagerorte).values([
      { id: "fach-1", name: "Fach 1", typ: "lager", parentId: "schrank-1", aktiv: true },
    ]).run();

    const erg = await bucheAuffuellung(
      {
        artikelId: "art-1", menge: 2, zielLagerortId: "fach-1",
        charge: { art: "vorhanden", chargeId: "ch-1" },
      },
      t.db,
    );
    expect(erg, "der tiefere Ort steht in `zugangsZiele` und muss buchbar sein")
      .toMatchObject({ ok: true });
    expect(geschrieben()[0]).toMatchObject({ typ: "zugang", lagerortId: "fach-1", menge: 2 });
  });

  it("weist einen stillgelegten Ort auch UNTERHALB eines Schranks ab", async () => {
    t.db.insert(lagerorte).values([
      { id: "fach-alt", name: "Fach alt", typ: "lager", parentId: "schrank-1", aktiv: false },
    ]).run();

    const erg = await bucheAuffuellung(
      {
        artikelId: "art-1", menge: 1, zielLagerortId: "fach-alt",
        charge: { art: "vorhanden", chargeId: "ch-1" },
      },
      t.db,
    );
    expect(helferFehler(erg).grund).toBe("eingabe");
    expect(geschrieben()).toEqual([]);
  });

  /**
   * ⚠️ DER ARTIKEL WIRD GELOESCHT, WAEHREND DIE SEITE OFFEN STEHT
   * (Codex-Befund P2 zu PR #174). Die Lage ist ENGER, als sie aussieht, und
   * genau deshalb trifft sie diese Flaeche: `pruefeArtikel`
   * (`_actions/loeschen.ts`) laesst nur einen Artikel mit NULL Chargen und
   * NULL Buchungen loeschen — also genau den frisch angelegten, und genau den
   * befuellt das Auffuellen mit „Neue Charge".
   *
   * ⚠️ OHNE DIE PRUEFUNG WAERE DER FALL NICHT ETWA UNGEPRUEFT, SONDERN FALSCH
   * BENANNT: der `chargen`-Einschub wirft am Fremdschluessel, der Wurf
   * verlaesst die Action (dort steht bewusst kein try/catch), und die Insel
   * setzt in ihrem `catch` `"netz"` — „Keine Verbindung", wo die Verbindung
   * steht. Der Test sichert deshalb den GRUND und den SATZ zu, nicht nur, dass
   * nichts gebucht wurde: `ok: false` allein waere auch mit der falschen
   * Auskunft gruen.
   */
  it("weist einen inzwischen GELOESCHTEN Artikel mit einem Satz ab, nicht mit einem Wurf", async () => {
    t.db.insert(artikel).values([
      {
        id: "art-frisch", name: "Frisch angelegt", einheit: "Stk", fach: "Z-99",
        mindestbestand: 0, aktiv: true, createdAt: JETZT,
      },
    ]).run();
    // Wie `loescheElement` es tut — der Artikel hat weder Charge noch Buchung
    // und ist damit das einzige, was `pruefeArtikel` ueberhaupt durchlaesst.
    t.db.delete(artikel).where(eq(artikel.id, "art-frisch")).run();

    const erg = await bucheAuffuellung(
      {
        artikelId: "art-frisch", menge: 3, zielLagerortId: "schrank-1",
        charge: { art: "neu", chargenNr: "L-NEU", verfall: "2028-01" },
      },
      t.db,
    );
    expect(helferFehler(erg).grund).toBe("eingabe");
    expect(helferFehler(erg).text, "der Satz nennt die Ursache, nicht das Netz")
      .toContain("Diesen Artikel gibt es nicht mehr");
    expect(geschrieben()).toEqual([]);
    // Die Charge darf auch nicht halb entstanden sein.
    expect(t.db.select().from(chargen).where(eq(chargen.chargenNr, "L-NEU")).all())
      .toEqual([]);
  });

  /**
   * DIE GEGENPROBE ZUM ZWEITEN CHARGEN-ZWEIG. Er kann heute nicht in die Lage
   * oben laufen — eine lebende Charge beweist, dass der Artikel die
   * Loeschpruefung nie bestanden haette. Der Beweis haengt aber an einer
   * FREMDEN Bedingung (`pruefeArtikel`), und deshalb prueft die Action fuer
   * beide Arten. Dieser Test haelt fest, dass die vorgezogene Abfrage den
   * gewoehnlichen Weg nicht verstellt.
   */
  it("bucht eine vorhandene Charge unveraendert — die Artikelpruefung steht nicht im Weg", async () => {
    const erg = await bucheAuffuellung(
      {
        artikelId: "art-1", menge: 2, zielLagerortId: "schrank-1",
        charge: { art: "vorhanden", chargeId: "ch-1" },
      },
      t.db,
    );
    expect(erg).toMatchObject({ ok: true, wert: { gebucht: 2, ziel: "Schrank 1" } });
  });

  it("weist ein Fahrzeug als Ziel ab — die Richtung ist die Gegenrichtung", async () => {
    const erg = await bucheAuffuellung(
      {
        artikelId: "art-1", menge: 1, zielLagerortId: "fz-1",
        charge: { art: "vorhanden", chargeId: "ch-1" },
      },
      t.db,
    );
    expect(helferFehler(erg).grund).toBe("eingabe");
    expect(geschrieben()).toEqual([]);
  });

  /*
   * IDA-378 — MATERIAL OHNE NUMMER UND OHNE VERFALL. Bis dahin war die Nummer
   * Pflicht, und „ohne Verfall" gab es nur in Demodaten.
   */
  it("IDA-378 — bucht eine neue Charge OHNE Nummer als „ohne Nummer“, zweimal in denselben Topf", async () => {
    const eingabe = {
      artikelId: "art-1", menge: 2, zielLagerortId: "schrank-1",
      charge: { art: "neu", chargenNr: "  ", verfall: "2028-01" },
    };
    const erste = await bucheAuffuellung(eingabe, t.db);
    const zweite = await bucheAuffuellung(eingabe, t.db);
    expect(erste).toMatchObject({ ok: true, wert: { gebucht: 2 } });
    const id = (erste as { ok: true; wert: { chargeId: string } }).wert.chargeId;
    expect(zweite).toMatchObject({ ok: true, wert: { chargeId: id } });
    expect(t.db.select().from(chargen).where(eq(chargen.id, id)).get())
      .toMatchObject({ chargenNr: "ohne Nummer", verfall: "2028-01" });
    expect(t.db.select().from(chargen).all()).toHaveLength(2);
  });

  it("IDA-378 — bucht eine neue Charge OHNE Verfall als „ohne Verfall“", async () => {
    const erg = await bucheAuffuellung(
      {
        artikelId: "art-1", menge: 1, zielLagerortId: "schrank-1",
        charge: { art: "neu", chargenNr: "", verfall: "2099-12" },
      },
      t.db,
    );
    const id = (erg as { ok: true; wert: { chargeId: string } }).wert.chargeId;
    expect(t.db.select().from(chargen).where(eq(chargen.id, id)).get())
      .toMatchObject({ chargenNr: "ohne Verfall", verfall: "2099-12" });
  });

  it("IDA-378 — weist eine NEUE abgelaufene Charge ohne Bestaetigung mit einem Satz ab", async () => {
    const erg = await bucheAuffuellung(
      {
        artikelId: "art-1", menge: 1, zielLagerortId: "schrank-1",
        charge: { art: "neu", chargenNr: "L-ALT", verfall: "2020-01" },
      },
      t.db,
    );
    expect(helferFehler(erg).grund).toBe("eingabe");
    expect(helferFehler(erg).text).toContain("Verfall 01/20 ist abgelaufen");
    expect(geschrieben()).toEqual([]);
    expect(t.db.select().from(chargen).all(), "keine halbe Charge").toHaveLength(1);
  });

  it("IDA-378 — weist eine VORHANDENE abgelaufene Charge ohne Bestaetigung ab", async () => {
    t.db.insert(chargen).values([
      { id: "ch-alt", artikelId: "art-1", chargenNr: "ALT", verfall: "2020-01", createdAt: JETZT },
    ]).run();
    const erg = await bucheAuffuellung(
      {
        artikelId: "art-1", menge: 1, zielLagerortId: "schrank-1",
        charge: { art: "vorhanden", chargeId: "ch-alt" },
      },
      t.db,
    );
    expect(helferFehler(erg).grund).toBe("eingabe");
    expect(geschrieben()).toEqual([]);
  });

  it("IDA-378 — bucht eine abgelaufene Charge MIT Bestaetigung", async () => {
    const neu = await bucheAuffuellung(
      {
        artikelId: "art-1", menge: 1, zielLagerortId: "schrank-1",
        charge: { art: "neu", chargenNr: "L-ALT", verfall: "2020-01" },
        abgelaufenBestaetigt: true,
      },
      t.db,
    );
    expect(neu).toMatchObject({ ok: true, wert: { gebucht: 1 } });
    const id = (neu as { ok: true; wert: { chargeId: string } }).wert.chargeId;
    const vorhanden = await bucheAuffuellung(
      {
        artikelId: "art-1", menge: 2, zielLagerortId: "schrank-1",
        charge: { art: "vorhanden", chargeId: id }, abgelaufenBestaetigt: true,
      },
      t.db,
    );
    expect(vorhanden).toMatchObject({ ok: true, wert: { gebucht: 2, chargeId: id } });
    expect(geschrieben()).toHaveLength(2);
  });

  it("OHNE Zielort wird NICHT gebucht — anders als beim Zugang gibt es keine Vorgabe", async () => {
    const erg = await bucheAuffuellung(
      { artikelId: "art-1", menge: 1, charge: { art: "vorhanden", chargeId: "ch-1" } },
      t.db,
    );
    expect(helferFehler(erg).grund).toBe("eingabe");
    expect(geschrieben()).toEqual([]);
  });

  it("lehnt einen Verfall ab, der nicht YYYY-MM ist", async () => {
    const erg = await bucheAuffuellung(
      {
        artikelId: "art-1", menge: 1, zielLagerortId: "schrank-1",
        charge: { art: "neu", chargenNr: "L-NEU", verfall: "01.2028" },
      },
      t.db,
    );
    expect(helferFehler(erg).grund).toBe("eingabe");
    expect(t.db.select().from(chargen).all()).toHaveLength(1);
  });

  /**
   * ⚠️ DER TRAGENDE TEST DES TICKETS. „Nur fuer GF" ist serverseitig genau
   * dann wahr, wenn der Riegel der Verwaltung VOR allem anderen steht — auch
   * vor dem Parsen. Ein Kaertchen-Riegel kommt auf diesem Weg gar nicht vor.
   */
  it("fragt den ADMIN-Riegel — ein Kaertchen kommt hier nicht durch", async () => {
    adminRiegel.mockRejectedValue(new Error("NEXT_NOT_FOUND"));
    await expect(
      bucheAuffuellung(
        {
          artikelId: "art-1", menge: 1, zielLagerortId: "schrank-1",
          charge: { art: "vorhanden", chargeId: "ch-1" },
        },
        t.db,
      ),
    ).rejects.toThrow("NEXT_NOT_FOUND");
    expect(riegel).not.toHaveBeenCalled();
    expect(geschrieben()).toEqual([]);
  });

  it("der Riegel steht VOR dem Parsen — auf einer Nutzlast, die kein Schema besteht", async () => {
    adminRiegel.mockRejectedValue(new Error("NEXT_NOT_FOUND"));
    await expect(bucheAuffuellung({ murks: true }, t.db)).rejects.toThrow("NEXT_NOT_FOUND");
    expect(geschrieben()).toEqual([]);
  });
});

describe("IDA-358 — eine wiederholte Sendung bucht nicht doppelt", () => {
  const SENDUNG = "6d1f0a52-93c4-4b1e-9e0a-0123456789ab";

  it("bucheEntnahmeHelfer: derselbe Versuch zweimal — EINE Buchung, dieselbe Antwort", async () => {
    const eingabe = { artikelId: "art-1", menge: 3, ziel: VERBRAUCH, sendungId: SENDUNG };
    const erste = await bucheEntnahmeHelfer(eingabe, t.db);
    const zweite = await bucheEntnahmeHelfer(eingabe, t.db);
    // IDA-378: die Antwort traegt das Rueckgaengig-Fenster, ab der ERSTEN Buchung gerechnet.
    const fenster = new Date(JETZT.getTime() + 10 * 60_000).toISOString();
    expect(erste).toEqual({ ok: true, wert: { gebucht: 3, rueckgaengigBis: fenster } });
    expect(zweite).toEqual(erste);
    expect(geschrieben()).toHaveLength(1);
    expect(geschrieben()[0]!.id).toBe(`${SENDUNG}:0`);
  });

  it("bucheEntnahmeHelfer: die Wiederholung kommt VOR den Pruefungen durch (Ziel-Cookie inzwischen anders)", async () => {
    zielCookie = "tk1|fz:fz-1";
    const eingabe = { artikelId: "art-1", menge: 2, ziel: { art: "fahrzeug", lagerortId: "fz-1" }, sendungId: SENDUNG };
    expect(await bucheEntnahmeHelfer(eingabe, t.db)).toMatchObject({ ok: true, wert: { gebucht: 2 } });
    // Beide Legs tragen die Sendung im Schluessel.
    expect(geschrieben().map((b) => b.id).sort()).toEqual([`${SENDUNG}:0`, `${SENDUNG}:1`]);
    zielCookie = "tk1|verbrauch";
    expect(await bucheEntnahmeHelfer(eingabe, t.db)).toMatchObject({ ok: true, wert: { gebucht: 2 } });
    expect(geschrieben()).toHaveLength(2);
  });

  it("bucheEntnahmeHelfer: eine fremde Sendung fuer einen anderen Artikel wird abgewiesen, nicht gebucht", async () => {
    await bucheEntnahmeHelfer({ artikelId: "art-1", menge: 1, ziel: VERBRAUCH, sendungId: SENDUNG }, t.db);
    const erg = await bucheEntnahmeHelfer({ artikelId: "art-2", menge: 1, ziel: VERBRAUCH, sendungId: SENDUNG }, t.db);
    expect(helferFehler(erg).grund).toBe("eingabe");
    expect(geschrieben()).toHaveLength(1);
  });

  it("bucheEntnahmeHelfer: ohne Sendung bleibt es beim alten Weg (offene alte Seite)", async () => {
    await bucheEntnahmeHelfer({ artikelId: "art-1", menge: 1, ziel: VERBRAUCH }, t.db);
    await bucheEntnahmeHelfer({ artikelId: "art-1", menge: 1, ziel: VERBRAUCH }, t.db);
    expect(geschrieben()).toHaveLength(2);
  });

  it("bucheAuffuellung: derselbe Versuch zweimal — EIN Zugang, EINE neue Charge, dieselbe Antwort", async () => {
    t.db.insert(lagerorte).values([
      { id: "schrank-1", name: "Schrank 1", typ: "lager", parentId: HANDLAGER_ID, aktiv: true },
    ]).run();
    const eingabe = {
      artikelId: "art-1", menge: 4, zielLagerortId: "schrank-1",
      charge: { art: "neu", chargenNr: "L-NEU", verfall: "2028-01" }, sendungId: SENDUNG,
    };
    const erste = await bucheAuffuellung(eingabe, t.db);
    // Inzwischen deaktiviert: die Wiederholung antwortet trotzdem mit damals.
    t.db.update(artikel).set({ aktiv: false }).where(eq(artikel.id, "art-1")).run();
    const zweite = await bucheAuffuellung(eingabe, t.db);
    expect(erste).toMatchObject({ ok: true, wert: { gebucht: 4, ziel: "Schrank 1" } });
    expect(zweite).toEqual(erste);
    expect(geschrieben()).toHaveLength(1);
    expect(t.db.select().from(chargen).where(eq(chargen.chargenNr, "L-NEU")).all()).toHaveLength(1);
  });
});

/**
 * IDA-378 — ABGELAUFENES GEHT NICHT RAUS. Die Uhr steht auf `JETZT` (06/2026):
 * `ch-alt` (01/2026) ist abgelaufen und verfaellt FRUEHER als `ch-1` — FEFO
 * nahme sie also zuerst, wenn sie nicht uebersprungen wuerde.
 */
describe("IDA-378 — abgelaufene Chargen sind fuer die Entnahme gesperrt", () => {
  beforeEach(() => {
    t.db.insert(chargen).values({ id: "ch-alt", artikelId: "art-1", chargenNr: "L-ALT",
      verfall: "2026-01", createdAt: JETZT }).run();
    t.db.insert(buchungen).values({ id: "b-seed-alt", ts: JETZT, typ: "zugang", artikelId: "art-1",
      chargeId: "ch-alt", lagerortId: HANDLAGER_ID, menge: 4, quelleTyp: "system", quelleId: "seed",
      referenz: null, kommentar: null }).run();
  });

  it("FEFO ueberspringt die abgelaufene Charge (Verbrauch)", async () => {
    const erg = await bucheEntnahmeHelfer({ artikelId: "art-1", menge: 2, ziel: VERBRAUCH }, t.db);
    expect(erg.ok).toBe(true);
    expect(geschrieben()).toEqual([expect.objectContaining({ chargeId: "ch-1", menge: -2 })]);
  });

  it("FEFO ueberspringt sie auch aufs Fahrzeug", async () => {
    zielCookie = "tk1|fz:fz-1";
    await bucheEntnahmeHelfer({ artikelId: "art-1", menge: 2, ziel: { art: "fahrzeug", lagerortId: "fz-1" } }, t.db);
    expect(geschrieben().every((b) => b.chargeId === "ch-1")).toBe(true);
  });

  it("die Hoechstmenge ist der nicht abgelaufene Rest", async () => {
    const erg = await bucheEntnahmeHelfer({ artikelId: "art-1", menge: 99, ziel: VERBRAUCH }, t.db);
    expect(erg).toMatchObject({ ok: true, wert: { gebucht: 10 } });
  });

  it("eine ausdruecklich gewaehlte abgelaufene Charge wird mit einem Satz abgewiesen", async () => {
    const erg = await bucheEntnahmeHelfer(
      { artikelId: "art-1", menge: 1, ziel: VERBRAUCH, chargeId: "ch-alt" }, t.db);
    expect(helferFehler(erg)).toEqual({
      ok: false, grund: "eingabe", text: "Diese Charge ist abgelaufen und darf nicht mehr verwendet werden.",
    });
    expect(geschrieben()).toEqual([]);
  });

  it("liegt nur Abgelaufenes, sagt der Satz das", async () => {
    t.db.insert(buchungen).values({ id: "b-leer", ts: JETZT, typ: "korrektur", artikelId: "art-1",
      chargeId: "ch-1", lagerortId: HANDLAGER_ID, menge: -10, quelleTyp: "system", quelleId: "seed",
      referenz: null, kommentar: null }).run();
    const erg = await bucheEntnahmeHelfer({ artikelId: "art-1", menge: 1, ziel: VERBRAUCH }, t.db);
    expect(helferFehler(erg)).toMatchObject({ grund: "leer", text: expect.stringContaining("nur noch Abgelaufenes") });
  });

  it("die Verwaltung (bucheEntnahme) ueberspringt sie ebenfalls", async () => {
    const erg = await bucheEntnahme({ artikelId: "art-1", menge: 2 }, t.db);
    expect(erg.ok).toBe(true);
    expect(geschrieben()).toEqual([expect.objectContaining({ chargeId: "ch-1", menge: -2 })]);
  });

  it("bucheEntnahme gibt dem Vorgang eine Kennung — beide Legs teilen sie", async () => {
    await bucheEntnahme({ artikelId: "art-1", menge: 2, zielLagerortId: "fz-1" }, t.db);
    const ids = geschrieben().map((b) => b.id).sort();
    expect(ids).toHaveLength(2);
    const [kennung] = ids[0]!.split(":");
    expect(ids).toEqual([`${kennung}:0`, `${kennung}:1`]);
  });
});

/**
 * IDA-378 — RÜCKGÄNGIG AM TELEFON. Zugesichert werden die drei Schranken
 * (Riegel samt Reichweite, derselbe Zugang, 10 Minuten) und dass danach der
 * Bestand wieder steht — nicht nur, dass Zeilen entstehen.
 */
describe("IDA-378 — macheEntnahmeRueckgaengig", () => {
  const SENDUNG = "7e2f0a52-93c4-4b1e-9e0a-0123456789ab";
  const handlager = () => t.db.select().from(buchungen).all()
    .filter((b) => b.lagerortId === HANDLAGER_ID).reduce((s, b) => s + b.menge, 0);

  async function entnimm(ziel: unknown = VERBRAUCH) {
    const erg = await bucheEntnahmeHelfer({ artikelId: "art-1", menge: 3, ziel, sendungId: SENDUNG }, t.db);
    expect(erg.ok).toBe(true);
  }

  it("nimmt die Entnahme zurueck — der Bestand steht wieder", async () => {
    await entnimm();
    expect(handlager()).toBe(7);
    const erg = await macheEntnahmeRueckgaengig({ sendungId: SENDUNG }, t.db);
    expect(erg).toEqual({ ok: true, wert: { zurueck: 1 } });
    expect(handlager()).toBe(10);
    expect(geschrieben().find((b) => b.id === `storno:${SENDUNG}:0`)).toMatchObject({
      typ: "entnahme", menge: 3, quelleTyp: "token", quelleId: "482-137", referenz: `storno:${SENDUNG}:0`,
    });
  });

  it("nimmt auch die Umlagerung aufs Fahrzeug mit beiden Legs zurueck", async () => {
    zielCookie = "tk1|fz:fz-1";
    await entnimm({ art: "fahrzeug", lagerortId: "fz-1" });
    expect(await macheEntnahmeRueckgaengig({ sendungId: SENDUNG }, t.db)).toEqual({ ok: true, wert: { zurueck: 2 } });
    expect(handlager()).toBe(10);
  });

  it("ein zweites Rückgängig wird abgewiesen", async () => {
    await entnimm();
    await macheEntnahmeRueckgaengig({ sendungId: SENDUNG }, t.db);
    const erg = await macheEntnahmeRueckgaengig({ sendungId: SENDUNG }, t.db);
    expect(helferFehler(erg)).toMatchObject({ grund: "eingabe", text: "Dieser Vorgang ist schon gegengebucht." });
    expect(handlager()).toBe(10);
  });

  it("nach 10 Minuten nicht mehr", async () => {
    await entnimm();
    vi.setSystemTime(new Date(JETZT.getTime() + 10 * 60_000 + 1000));
    const erg = await macheEntnahmeRueckgaengig({ sendungId: SENDUNG }, t.db);
    expect(helferFehler(erg).text).toContain("10 Minuten");
    expect(handlager()).toBe(7);
  });

  it("kurz vor Ablauf noch", async () => {
    await entnimm();
    vi.setSystemTime(new Date(JETZT.getTime() + 9 * 60_000));
    expect((await macheEntnahmeRueckgaengig({ sendungId: SENDUNG }, t.db)).ok).toBe(true);
  });

  it("ein ANDERES Kärtchen nimmt keine fremde Entnahme zurueck", async () => {
    await entnimm();
    riegel.mockResolvedValue({ ...ZUGANG_OK, zugang: { ...ZUGANG_OK.zugang, tokenId: "tk2", code: "999-111" } });
    const erg = await macheEntnahmeRueckgaengig({ sendungId: SENDUNG }, t.db);
    expect(helferFehler(erg)).toMatchObject({ grund: "eingabe", text: "Rückgängig machen kann nur, wer die Entnahme gebucht hat." });
    expect(handlager()).toBe(7);
  });

  it("ein gesperrter Code nimmt nichts zurueck und meldet den Grund", async () => {
    await entnimm();
    riegel.mockResolvedValue({ ok: false, grund: "gesperrt" });
    const erg = await macheEntnahmeRueckgaengig({ sendungId: SENDUNG }, t.db);
    expect(helferFehler(erg)).toEqual({ ok: false, grund: "gesperrt", text: RIEGEL_TEXTE.gesperrt });
    expect(handlager()).toBe(7);
  });

  it("eine Karte ohne Entnahme-Reichweite nimmt nichts zurueck", async () => {
    await entnimm();
    riegel.mockResolvedValue({ ...ZUGANG_OK, zugang: { ...ZUGANG_OK.zugang, reichweite: ["check"] as const } });
    const erg = await macheEntnahmeRueckgaengig({ sendungId: SENDUNG }, t.db);
    expect(helferFehler(erg).grund).toBe("bereich");
    expect(handlager()).toBe(7);
  });

  it("eine unbekannte Sendung ist nicht zuzuordnen", async () => {
    const erg = await macheEntnahmeRueckgaengig({ sendungId: SENDUNG }, t.db);
    expect(helferFehler(erg)).toMatchObject({ grund: "eingabe", text: "Diese Entnahme lässt sich nicht mehr zuordnen." });
    expect(helferFehler(await macheEntnahmeRueckgaengig({ sendungId: "kein-uuid" }, t.db)).grund).toBe("eingabe");
  });

  it("fragt den Admin-Riegel nicht", async () => {
    await entnimm();
    adminRiegel.mockRejectedValue(new Error("NEXT_NOT_FOUND"));
    expect((await macheEntnahmeRueckgaengig({ sendungId: SENDUNG }, t.db)).ok).toBe(true);
  });
});

describe("IDA-456 — Entnahme am Artikeletikett aus dem Lager von Regal bzw. Einheit", () => {
  beforeEach(() => {
    t.db.insert(lagerorte).values([
      { id: "ktw-bund", name: "KTW Bund", typ: "fahrzeug", aktiv: true, versorgungslagerId: BUNDLAGER_ID },
      { id: "bund-s1", name: "Bund-Schrank 1", typ: "lager", aktiv: true, parentId: BUNDLAGER_ID },
    ]).run();
    t.db.insert(chargen).values(
      { id: "ch-b", artikelId: "art-1", chargenNr: "B1", verfall: "2028-01", createdAt: JETZT },
    ).run();
    t.db.insert(buchungen).values(
      { id: "b-seed-bund", ts: JETZT, typ: "zugang", artikelId: "art-1", chargeId: "ch-b",
        lagerortId: "bund-s1", menge: 6, quelleTyp: "system", quelleId: "seed",
        referenz: null, kommentar: null },
    ).run();
  });

  function abgaengeVon(ort: string) {
    return geschrieben().filter((b) => b.lagerortId === ort && b.menge < 0).reduce((s, b) => s + b.menge, 0);
  }

  it("füllt eine Bund-Einheit ohne Regalbezug aus dem Bund-Lager auf", async () => {
    zielCookie = "tk1|fz:ktw-bund";
    const erg = await bucheEntnahmeHelfer(
      { artikelId: "art-1", menge: 2, ziel: { art: "fahrzeug", lagerortId: "ktw-bund" } }, t.db);

    expect(erg.ok).toBe(true);
    expect(abgaengeVon("bund-s1")).toBe(-2);
    expect(abgaengeVon(HANDLAGER_ID)).toBe(0);
  });

  it("der gescannte Bund-Schrank geht vor, auch beim Verbrauch", async () => {
    const erg = await bucheEntnahmeHelfer(
      { artikelId: "art-1", menge: 3, ziel: VERBRAUCH, ortId: "bund-s1" }, t.db);

    expect(erg.ok).toBe(true);
    expect(abgaengeVon("bund-s1")).toBe(-3);
    expect(abgaengeVon(HANDLAGER_ID)).toBe(0);
  });

  it("das Kärtchen am Handlager-Regal nimmt aus dem Handlager, auch für eine Bund-Einheit", async () => {
    t.db.insert(tokens).values({
      id: "tk1", code: "482-137", label: "Handlager", aktiv: true, createdAt: JETZT,
      createdBy: "sub-1", ortId: HANDLAGER_ID,
    }).run();
    zielCookie = "tk1|fz:ktw-bund";
    const erg = await bucheEntnahmeHelfer(
      { artikelId: "art-1", menge: 2, ziel: { art: "fahrzeug", lagerortId: "ktw-bund" } }, t.db);

    expect(erg.ok).toBe(true);
    expect(abgaengeVon(HANDLAGER_ID)).toBe(-2);
    expect(abgaengeVon("bund-s1")).toBe(0);
  });

  it("leeres Bund-Lager nennt das Bund-Lager im Satz", async () => {
    t.db.insert(tokens).values({
      id: "tk1", code: "482-137", label: "Bund-Lager", aktiv: true, createdAt: JETZT,
      createdBy: "sub-1", ortId: BUNDLAGER_ID,
    }).run();
    const erg = await bucheEntnahmeHelfer({ artikelId: "art-2", menge: 1, ziel: VERBRAUCH }, t.db);

    expect(helferFehler(erg).text).toBe(leerText("Wärmedecke", "Bund-Lager"));
    expect(geschrieben()).toEqual([]);
  });
});
