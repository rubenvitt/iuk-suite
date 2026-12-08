import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { migrierteTestDb, type TestDb } from "../_db/testdb";
import {
  lagerorte, artikel, chargen, buchungen, sollPositionen, geraete,
  o2Flaschen, o2Messungen, checks, lagerortVerfall, maengel, fachVerfall, bzGeraete, plomben,
} from "../_db/schema";
import {
  CHECK_ABGLEICH, ENTNAHMEBOX_ID, ENTNAHMEBOX_KOMMENTAR, HANDLAGER_ID,
} from "../_lib/konstanten";
import { bereichText, RIEGEL_TEXTE, darfErneuern } from "../_lib/actionTypen";
import { BESTANDSFLAECHEN } from "../_lib/revalidierung";

/**
 * DER FAHRZEUG-CHECK-ABSCHLUSS — §5.8, §7.9.4.
 *
 * Was diese Datei traegt, und warum jeweils GENAU HIER:
 *
 *   - Der Riegel steht VOR dem `safeParse` (§7.4.3). Der Traeger ist eine
 *     Nutzlast, die das Schema NICHT besteht: liefe der Parse zuerst, kaeme
 *     `grund: "eingabe"` statt der Sitzungsauskunft.
 *   - Der Rueckgabewert des Riegels wird AUSGEWERTET. Der Traeger ist der
 *     `gesperrt`-Fall mit einer schreibenden Nutzlast („antwortet bei gesperrtem
 *     Token mit `gesperrt` und schreibt NICHTS"), belegt durch Mutation (b):
 *     faellt `if (!riegel.ok) return`, laeuft der Code in `riegel.zugang.code`
 *     und DREI Verhaltenstests werden rot (gemessen, Fix-Runde 1: der
 *     `sitzung`-Fall, der `gesperrt`-Fall und „revalidiert NICHT nach einem
 *     Riegel-Nein").
 *     ⚠️ Die Schreibweise dazu lautet heute `const riegel = await
 *     requireHelferSchreibend(db);` gefolgt von `if (!riegel.ok) return …`. Sie
 *     steht HIER im Kopf und NICHT in einem `it()`: ein Quelltext-Scan darauf
 *     fixierte nur den lokalen Namen `riegel` — ein Umbenennen braeche ihn ohne
 *     jede semantische Aenderung —, fuegte null Abdeckung hinzu und zaehlte als
 *     Testkoerper mit (Regel 2, Fix-Runde 1, Befund 2).
 *   - Die vier Zugehoerigkeitspruefungen bleiben WUERFE (§7.3, Riegelfall) und
 *     die Transaktion laeuft dabei VOLLSTAENDIG zurueck.
 *   - `revalidatePath` bekommt die INNEREN Pfade (§7.9.5, Falle 49).
 */

const QUELLE = "src/app/m/lagerbuch/_actions/check.ts";

/**
 * ZEICHENGLEICH aus `_lib/bauform.test.ts:84-104` kopiert. Die Funktion ist dort
 * NICHT exportiert (N-5); `_lib/pwaIcons.test.ts`,
 * `_lib/schreibpfade/tokenEinloesung.test.ts`, `_actions/gate.test.ts` und
 * `_actions/sitzung.test.ts` halten es genauso.
 *
 * ⚠️ OHNE SIE IST DER `requireLagerbuchHost`-SCAN AUF SEINER EIGENEN BEGRUENDUNG
 * ROT: `_actions/check.ts` schreibt „requireLagerbuchHost wird hier NICHT
 * gerufen" in seinen Riegel-Kommentar, und die naheliegende „Reparatur" waere
 * das Loeschen genau dieser Begruendung (Befund 1, Regel 1).
 */
function ohneKommentare(quelle: string): string {
  let imBlock = false;
  return quelle
    .split("\n")
    .map((zeile) => {
      if (imBlock) {
        const zu = zeile.indexOf("*/");
        if (zu === -1) return "";
        imBlock = false;
        return " ".repeat(zu + 2) + zeile.slice(zu + 2);
      }
      const auf = zeile.indexOf("/*");
      if (auf !== -1 && !zeile.slice(0, auf).includes("*/")) {
        const zu = zeile.indexOf("*/", auf + 2);
        if (zu === -1) { imBlock = true; return zeile.slice(0, auf); }
        return zeile.slice(0, auf) + " ".repeat(zu + 2 - auf) + zeile.slice(zu + 2);
      }
      return zeile.trimStart().startsWith("//") ? "" : zeile;
    })
    .join("\n");
}

/**
 * Die Vorrichtung liegt in `vi.hoisted`, wie im Bestand (`_actions/gate.test.ts:71`):
 * `vi.mock`-Aufrufe werden an den Dateikopf gehoben, und ein Modulebenen-`const`
 * waere zu diesem Zeitpunkt noch in der temporalen Totzone.
 */
const { revalidiert, riegel } = vi.hoisted(() => ({
  revalidiert: [] as string[],
  riegel: vi.fn<(db: unknown) => Promise<unknown>>(),
}));

vi.mock("next/cache", () => ({
  revalidatePath: (p: string) => { revalidiert.push(p); },
}));

vi.mock("../_lib/helferZugang", () => ({
  requireHelferSchreibend: (db: unknown) => riegel(db),
}));

/**
 * `getDb()` darf in diesem Lauf NIE fallen: jeder Aufruf uebergibt `t.db`
 * ausdruecklich. Ein Wurf statt eines Stubs macht einen vergessenen
 * db-Parameter laut statt still — sonst oeffnete der Test die ECHTE Moduldatei
 * unter `.data/` und schriebe hinein.
 */
vi.mock("../_db/client", () => ({
  getDb: () => { throw new Error("getDb() im Test — jeder Aufruf uebergibt t.db"); },
}));

import { checkAbschluss, checkGeraetZuCode } from "./check";
import { VOLLE_REICHWEITE } from "../_lib/helferBereich";

let t: TestDb;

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
    // DRK-406: ein Fahrzeug-Ortscode darf checken. Der REGAL-Code nicht — die
    // Zusicherung dazu steht am Ende dieser Datei.
    reichweite: VOLLE_REICHWEITE,
  },
};

beforeEach(() => {
  revalidiert.length = 0;
  riegel.mockResolvedValue(ZUGANG_OK);
  t = migrierteTestDb();
  const jetzt = new Date();
  // ⚠️ `handlager` wird NICHT eingefuegt: Migration `0003_handlager.sql:16`
  // legt die Zeile an, und ein zweiter Insert scheitert mit
  // `UNIQUE constraint failed: lagerorte.id`. Ebenso traegt `lagerorte` KEIN
  // `createdAt` (`_db/schema.ts:32-43`).
  t.db.insert(lagerorte).values([
    { id: "fz-1", name: "RTW 1", typ: "fahrzeug", aktiv: true,
      einheitenart: "fahrzeug" },
    { id: "fz-2", name: "MTW", typ: "fahrzeug", aktiv: true,
      einheitenart: "fahrzeug" },
    // DRK-309: eine TASCHE fuer den Rennweg unten — dieselbe Lage, andere Art.
    { id: "tasche-1", name: "Rucksack Betreuung", typ: "fahrzeug", aktiv: true,
      einheitenart: "tasche" },
  ]).run();
  expect(t.db.select().from(lagerorte).all().some((l) => l.id === HANDLAGER_ID)).toBe(true);
  t.db.insert(artikel).values([
    { id: "art-1", name: "Kompresse", einheit: "Stk", fach: "A-01", mindestbestand: 0, aktiv: true, createdAt: jetzt },
    // Zweiter Soll-Artikel des FAHRZEUGS, den keine Nutzlast dieses Tests
    // anfasst — er traegt die Zusage „zaehlt den GANZEN Fahrzeugstand".
    { id: "art-2", name: "Wärmedecke", einheit: "Stk", fach: "A-02", mindestbestand: 0, aktiv: true, createdAt: jetzt },
  ]).run();
  t.db.insert(chargen).values([
    { id: "ch-1", artikelId: "art-1", chargenNr: "L1", verfall: "2027-03", createdAt: jetzt },
  ]).run();
  // 10 Stueck im Handlager.
  t.db.insert(buchungen).values([
    { id: "b-1", ts: jetzt, typ: "zugang", artikelId: "art-1", chargeId: "ch-1",
      lagerortId: HANDLAGER_ID, menge: 10, quelleTyp: "system", quelleId: "seed",
      kommentar: null, referenz: null },
  ]).run();
  t.db.insert(sollPositionen).values([
    { id: "sp-1", fahrzeugId: "fz-1", fachLabel: "Fach 1", sort: 1, artikelId: "art-1",
      soll: 5, entfernt: false },
    { id: "sp-2", fahrzeugId: "fz-1", fachLabel: "Fach 2", sort: 2, artikelId: "art-2",
      soll: 2, entfernt: false },
    { id: "sp-fremd", fahrzeugId: "fz-2", fachLabel: "Fach 1", sort: 1, artikelId: "art-1",
      soll: 3, entfernt: false },
  ]).run();
  t.db.insert(geraete).values([
    { id: "g-1", typ: "medizin", name: "Absaugpumpe", lagerortId: "fz-1", aktiv: true, createdAt: jetzt },
    { id: "g-fremd", typ: "medizin", name: "Fremd", lagerortId: "fz-2", aktiv: true, createdAt: jetzt },
  ]).run();
  t.db.insert(o2Flaschen).values([
    { id: "o-1", name: "O2 klein", lagerortId: "fz-1", nennfuelldruckBar: 200, aktiv: true, createdAt: jetzt },
    { id: "o-null", name: "O2 unbekannt", lagerortId: "fz-1", nennfuelldruckBar: 0, aktiv: true, createdAt: jetzt },
    { id: "o-fremd", name: "O2 fremd", lagerortId: "fz-2", nennfuelldruckBar: 200, aktiv: true, createdAt: jetzt },
  ]).run();
});

// ⚠️ `t.schliessen()`, NICHT `t.aufraeumen()`: `TestDb` hat genau `db`, `sqlite`
// und `schliessen` (Teil 1, T9 — Befund 11).
afterEach(() => { t.schliessen(); vi.clearAllMocks(); });

const leer = { positionen: [], geraete: [], flaschen: [], verfaelle: [] };

/** Eine Nutzlast, die das Schema NICHT besteht — `fahrzeugId` fehlt ganz. */
const UNPARSBAR = {};

/** Eine Nutzlast, die SCHREIBEN wuerde: Korrektur auf 2 UND eine Umlagerung. */
const SCHREIBENDE_NUTZLAST = {
  fahrzeugId: "fz-1", ...leer,
  positionen: [{ sollPositionId: "sp-1", ist: 2, nachfuellMenge: 3 }],
};

describe("checkAbschluss — der Riegel ist die ERSTE Anweisung", () => {
  it("antwortet bei abgelaufener Sitzung mit `sitzung` — auf einer Nutzlast, die kein Schema besteht", async () => {
    // DER TRAEGER DER REIHENFOLGE. `UNPARSBAR` ist nachweislich unparsbar (der
    // Nachbartest unten belegt es mit demselben Wert und einem OK-Riegel).
    // Liefe der `safeParse` zuerst, stuende hier `grund: "eingabe"` — und die
    // Helferin saehe „Eingabe unvollstaendig", wo ihre Sitzung abgelaufen ist.
    riegel.mockResolvedValue({ ok: false, grund: "sitzung" });
    const r = await checkAbschluss(UNPARSBAR, t.db);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.grund).toBe("sitzung");
    expect(!r.ok && r.text).toBe(RIEGEL_TEXTE.sitzung);
  });

  it("dieselbe Nutzlast ergibt mit gueltiger Sitzung `eingabe` — damit ist sie als unparsbar belegt", async () => {
    // Regel 4: DIESER Test zeigt, dass der Nachbar oben tatsaechlich
    // diskriminiert. Ohne ihn koennte `UNPARSBAR` versehentlich parsbar sein.
    const r = await checkAbschluss(UNPARSBAR, t.db);
    expect(!r.ok && r.grund).toBe("eingabe");
  });

  it("antwortet bei gesperrtem Token mit `gesperrt` und schreibt NICHTS — auf einer SCHREIBENDEN Nutzlast", async () => {
    // DER TRAEGER DER AUSWERTUNG. Die Nutzlast wuerde ohne den Riegel eine
    // Korrekturbuchung UND zwei Umlagerungs-Legs schreiben. Faellt
    // `if (!riegel.ok) return`, laeuft der Code in `riegel.zugang.code` —
    // und dieser Test wird rot, nicht ein Quelltext-Scan.
    riegel.mockResolvedValue({ ok: false, grund: "gesperrt" });
    const r = await checkAbschluss(SCHREIBENDE_NUTZLAST, t.db);
    expect(!r.ok && r.grund).toBe("gesperrt");
    expect(!r.ok && r.text).toBe(RIEGEL_TEXTE.gesperrt);
    expect(t.db.select().from(checks).all().length).toBe(0);
    expect(t.db.select().from(buchungen).all().length).toBe(1);   // nur die Seed-Zeile
  });

  it("bekommt GENAU das uebergebene DB-Handle — nicht ein zweites aus getDb()", async () => {
    await checkAbschluss({ fahrzeugId: "fz-1", ...leer }, t.db);
    expect(riegel).toHaveBeenCalledTimes(1);
    expect(riegel.mock.calls[0][0]).toBe(t.db);
  });
});

describe("checkAbschluss — `eingabe` statt `netz` (Betreiberentscheidung B4)", () => {
  it("gibt bei ungueltiger Nutzlast `grund: \"eingabe\"` zurueck — NIE `netz`", async () => {
    // Global Constraint 12: `"netz"` entsteht NIE serverseitig. Es ist der
    // Grund, den der Client im `catch` selbst setzt.
    const r = await checkAbschluss({ fahrzeugId: "fz-1", ...leer, positionen: [{ sollPositionId: "", ist: 1, nachfuellMenge: 0 }] }, t.db);
    expect(!r.ok && r.grund).toBe("eingabe");
    expect(!r.ok && r.grund).not.toBe("netz");
  });

  it("der zurueckgegebene Grund oeffnet KEIN Erneuerungsfeld", async () => {
    // ⚠️ NICHT dieselbe Zusage wie `it("\`eingabe\` darf NICHT …")` in
    // `_lib/actionTypen.test.ts` (Regel 4). Dort steht ein LITERAL; hier laeuft
    // der Grund durch die Action und wird DARAUS in `darfErneuern` gereicht.
    // Der Traeger von „darfErneuern('eingabe') === false" ist der Test drueben;
    // dieser haelt die KOPPLUNG — griffe der safeParse-Zweig kuenftig zu
    // `"sitzung"`, bekaeme die Helferin ein Zahlenfeld angeboten, das ihre
    // unvollstaendige Nutzlast nicht vollstaendig macht.
    const r = await checkAbschluss(UNPARSBAR, t.db);
    expect(r.ok).toBe(false);
    expect(!r.ok && darfErneuern(r.grund)).toBe(false);
  });

  it("nennt den Text die Eingabe und nicht die Verbindung", async () => {
    const r = await checkAbschluss(UNPARSBAR, t.db);
    expect(!r.ok && r.text).toBe(
      "Die Eingabe war unvollständig. Bitte die Seite neu laden und erneut abschließen.",
    );
    expect(!r.ok && r.text).not.toMatch(/Verbindung/);
  });

  it("schreibt bei ungueltiger Nutzlast NICHTS und revalidiert NICHT", async () => {
    await checkAbschluss(UNPARSBAR, t.db);
    expect(t.db.select().from(checks).all().length).toBe(0);
    expect(revalidiert).toEqual([]);
  });
});

describe("checkAbschluss — die WURZEL-ID wird aufgeloest, nicht geglaubt (Riegel 5)", () => {
  /*
   * DIE ASYMMETRIE, DIE ES HIER GAB: alle VIER Kind-IDs (Soll-Position, Geraet,
   * Flasche, Verfall-Artikel) wurden mit einem Wurf gegen die DB geprueft, die
   * WURZEL-ID `fahrzeugId` als einzige gar nicht — `CheckSchema` verlangt nur
   * `z.string().min(1)`. Der Fremdschluessel auf `lagerorte.id`
   * (`_db/schema.ts:217`) faengt allein den frei erfundenen String ab.
   *
   * BEIDE HAELFTEN SIND EIGENE FAELLE, und keiner subsumiert den anderen
   * (Regel 4): `typ` ist HEUTE ausloesbar (ein `typ: "lager"`-Eintrag existiert
   * seit Migration 0003), `aktiv` ist vorprogrammiert — `sollPositionen`
   * ueberleben eine Stilllegung, und ein Check dauert zehn bis zwanzig Minuten,
   * waehrend der ganze Zustand im Client liegt.
   *
   * DIE ZWEITE ZUSICHERUNG JE FALL („schreibt NICHTS") ist nicht schmueckend:
   * ohne sie bliebe eine Fassung gruen, die den Riegel HINTER die Transaktion
   * schoebe — und genau das ist der Schaden, nicht der Rueckgabewert.
   */
  const AUF_HANDLAGER = { fahrzeugId: HANDLAGER_ID, ...leer };

  it("weist ein Lager (typ !== \"fahrzeug\") ab und schreibt NICHTS", async () => {
    const r = await checkAbschluss(AUF_HANDLAGER, t.db);
    expect(!r.ok && r.grund).toBe("eingabe");
    // ⚠️ NEUTRAL fuer ein LAGER: hier gibt es keine Art, die man nennen
    // koennte — ein Lager ist kein Traeger. „Diese Einheit" ist das
    // Ehrlichste, was dort stehen kann (DRK-309, Reviewrunde 10).
    expect(!r.ok && r.text)
      .toBe("Diese Einheit ist nicht mehr aktiv. Bitte die Seite neu laden.");
    expect(t.db.select().from(checks).all().length).toBe(0);
    expect(t.db.select().from(buchungen).all().length).toBe(1);   // nur die Seed-Zeile
    expect(revalidiert).toEqual([]);
  });

  it("weist ein STILLGELEGTES Fahrzeug ab und schreibt NICHTS — auf einer SCHREIBENDEN Nutzlast", async () => {
    // Die Stilllegung passiert WAEHREND des Checks: die Nutzlast ist dieselbe,
    // die im Riegel-Block oben nachweislich schriebe. `sollPositionen` und
    // Handlagerbestand bleiben unangetastet, die Nutzlast liefe also durch alle
    // vier bestehenden Wuerfe hindurch.
    t.db.update(lagerorte).set({ aktiv: false }).where(eq(lagerorte.id, "fz-1")).run();
    const r = await checkAbschluss(SCHREIBENDE_NUTZLAST, t.db);
    expect(!r.ok && r.grund).toBe("eingabe");
    expect(t.db.select().from(checks).all().length).toBe(0);
    expect(t.db.select().from(buchungen).all().length).toBe(1);
    expect(revalidiert).toEqual([]);
  });

  it("der Grund oeffnet KEIN Erneuerungsfeld — ein stillgelegtes Fahrzeug wird davon nicht aktiv", async () => {
    t.db.update(lagerorte).set({ aktiv: false }).where(eq(lagerorte.id, "fz-1")).run();
    const r = await checkAbschluss({ fahrzeugId: "fz-1", ...leer }, t.db);
    expect(r.ok).toBe(false);
    expect(!r.ok && darfErneuern(r.grund)).toBe(false);
  });

  /**
   * DRK-309, Reviewrunde 10 — DER RENNWEG NENNT DIE ART.
   *
   * ⚠️ DIE INSEL GIBT DIESEN TEXT WOERTLICH WEITER (§7.3, `CheckFlow`
   * formuliert eine Servermeldung grundsaetzlich nicht neu). Ohne die Art waere
   * das die EINZIGE Stelle der ganzen Checkstrecke, an der eine Tasche wieder
   * zum Fahrzeug wird — und zwar auf einem Weg, den der Quelltext daneben als
   * ERWARTET beschreibt: die Verwaltung legt still, waehrend jemand zaehlt, und
   * ein Check dauert zehn bis zwanzig Minuten.
   */
  it("nennt beim Stilllegen die ART der Einheit — Fahrzeug wie Tasche", async () => {
    t.db.update(lagerorte).set({ aktiv: false }).where(eq(lagerorte.id, "fz-1")).run();
    const fahrzeug = await checkAbschluss({ fahrzeugId: "fz-1", ...leer }, t.db);
    expect(!fahrzeug.ok && fahrzeug.text)
      .toBe("Dieses Fahrzeug ist nicht mehr aktiv. Bitte die Seite neu laden.");

    t.db.update(lagerorte).set({ aktiv: false }).where(eq(lagerorte.id, "tasche-1")).run();
    const tasche = await checkAbschluss({ fahrzeugId: "tasche-1", ...leer }, t.db);
    expect(!tasche.ok && tasche.text)
      .toBe("Diese Tasche ist nicht mehr aktiv. Bitte die Seite neu laden.");
  });

  it("das AKTIVE Fahrzeug laeuft weiterhin durch — der Riegel diskriminiert (Regel 4)", async () => {
    const r = await checkAbschluss(SCHREIBENDE_NUTZLAST, t.db);
    expect(r.ok).toBe(true);
    expect(t.db.select().from(checks).all().length).toBe(1);
  });
});

describe("checkAbschluss — die vier Wuerfe bleiben Wuerfe (§7.3, Riegelfall)", () => {
  it("fremde Soll-Position", async () => {
    await expect(checkAbschluss({
      fahrzeugId: "fz-1", ...leer,
      positionen: [{ sollPositionId: "sp-fremd", ist: 1, nachfuellMenge: 0 }],
    }, t.db)).rejects.toThrow("Soll-Position gehört nicht zu diesem Fahrzeug");
  });

  it("fremdes Geraet", async () => {
    await expect(checkAbschluss({
      fahrzeugId: "fz-1", ...leer,
      geraete: [{ geraetId: "g-fremd", vorhanden: true, zustand: "In Ordnung" }],
    }, t.db)).rejects.toThrow("Gerät gehört nicht zu diesem Fahrzeug");
  });

  it("fremde Flasche", async () => {
    await expect(checkAbschluss({
      fahrzeugId: "fz-1", ...leer,
      flaschen: [{ flascheId: "o-fremd", druckBar: 180 }],
    }, t.db)).rejects.toThrow("Flasche gehört nicht zu diesem Fahrzeug");
  });

  it("fremder Artikel im Verfall", async () => {
    await expect(checkAbschluss({
      fahrzeugId: "fz-1", ...leer,
      verfaelle: [{ artikelId: "art-unbekannt", verfall: "2027-03" }],
    }, t.db)).rejects.toThrow("Artikel gehört nicht zu diesem Fahrzeug");
  });

  it("ein Wurf laesst die Transaktion VOLLSTAENDIG zuruecklaufen", async () => {
    // Ein halb geschriebener Check waere der teuerste Zustand: Bestand
    // verschoben, aber kein Check-Eintrag, der es erklaert. Die Umlagerung
    // steht VOR der Geraetepruefung und hat zum Wurfzeitpunkt bereits zwei
    // Legs geschrieben.
    await checkAbschluss({
      fahrzeugId: "fz-1",
      positionen: [{ sollPositionId: "sp-1", ist: 0, nachfuellMenge: 5 }],
      geraete: [{ geraetId: "g-fremd", vorhanden: false }],
      flaschen: [], verfaelle: [],
    }, t.db).catch(() => {});
    expect(t.db.select().from(checks).all().length).toBe(0);
    expect(t.db.select().from(buchungen).all().length).toBe(1);   // nur die Seed-Zeile
    expect(revalidiert).toEqual([]);
  });
});

describe("checkAbschluss — Abgleich und Nachfuellen, pro ARTIKEL", () => {
  it("setzt den Fahrzeugbestand auf die Summe der gezaehlten Ist (I4)", async () => {
    const r = await checkAbschluss({
      fahrzeugId: "fz-1", ...leer,
      positionen: [{ sollPositionId: "sp-1", ist: 2, nachfuellMenge: 0 }],
    }, t.db);
    expect(r.ok).toBe(true);
    const amFahrzeug = t.db.select().from(buchungen).all()
      .filter((b) => b.lagerortId === "fz-1")
      .reduce((s, b) => s + b.menge, 0);
    expect(amFahrzeug).toBe(2);
  });

  /**
   * DRK-309, Reviewrunde 8 — DIE GESCHRIEBENEN KOMMENTARE SIND NEUTRAL.
   *
   * ⚠️ DAS IST DIE EINE STELLE, AN DER DIESES TICKET BEWUSST *NICHT*
   * ART-BEWUSST WIRD, und der Grund ist die Lebensdauer: `setEinheitenart`
   * erlaubt, die Art einer bestehenden Einheit zu korrigieren, und das Journal
   * ist append-only. Ein „Fahrzeug-Check Abgleich" in einer Buchungszeile
   * waere nach so einer Korrektur eine Behauptung, die die Einheit selbst
   * widerlegt — und niemand schreibt sie um. Die ANZEIGE darf art-bewusst
   * sein, weil sie die heutige Art liest; ein Eintrag im Buch kann das nicht.
   *
   * ⚠️ DIE ZUSICHERUNG HAENGT AN DER KONSTANTE, NICHT AN IHREM WERT — sonst
   * pruefte sie sich selbst. Was sie festhaelt, ist das NEGATIVE: in keiner
   * geschriebenen Zeile steht mehr „Fahrzeug".
   */
  it("schreibt neutrale Kommentare — das Wort Fahrzeug steht in keiner Zeile", async () => {
    const r = await checkAbschluss({
      fahrzeugId: "fz-1", ...leer,
      positionen: [{ sollPositionId: "sp-1", ist: 2, nachfuellMenge: 1 }],
    }, t.db);
    expect(r.ok).toBe(true);

    const kommentare = t.db.select().from(buchungen).all()
      .map((b) => b.kommentar)
      .filter((k): k is string => k !== null && k !== "");
    expect(kommentare.length).toBeGreaterThan(0);
    expect(kommentare).toContain(CHECK_ABGLEICH);
    for (const k of kommentare) expect(k, k).not.toContain("Fahrzeug");
  });

  it("rechnet pro ARTIKEL, nicht pro Position — zwei Faecher teilen EINEN Bestand (§5.7.1)", async () => {
    // Derselbe Artikel in zwei Faechern: 3 + 2 gezaehlt ⇒ EIN Fahrzeugbestand
    // von 5. Pro Position gerechnet ergaebe die zweite Korrektur `ist − 3`
    // und der Bestand stuende am Ende auf 2.
    t.db.insert(sollPositionen).values([
      { id: "sp-1b", fahrzeugId: "fz-1", fachLabel: "Fach 3", sort: 3, artikelId: "art-1",
        soll: 4, entfernt: false },
    ]).run();
    const r = await checkAbschluss({
      fahrzeugId: "fz-1", ...leer,
      positionen: [
        { sollPositionId: "sp-1", ist: 3, nachfuellMenge: 0 },
        { sollPositionId: "sp-1b", ist: 2, nachfuellMenge: 0 },
      ],
    }, t.db);
    expect(r.ok).toBe(true);
    const amFahrzeug = t.db.select().from(buchungen).all()
      .filter((b) => b.lagerortId === "fz-1")
      .reduce((s, b) => s + b.menge, 0);
    expect(amFahrzeug).toBe(5);
    const roh = JSON.parse(t.db.select().from(checks).all()[0].ergebnis!);
    expect(roh.artikel.length).toBe(1);
    expect(roh.artikel[0].positionen).toBe(2);
    expect(roh.artikel[0].sollSumme).toBe(9);
    expect(roh.positionen.length).toBe(2);
  });

  it("lagert die bestaetigte Menge um und meldet BEIDE Zahlen", async () => {
    const r = await checkAbschluss({
      fahrzeugId: "fz-1", ...leer,
      positionen: [{ sollPositionId: "sp-1", ist: 0, nachfuellMenge: 5 }],
    }, t.db);
    expect(r.ok && r.wert.nachgefuellt).toBe(5);
    expect(r.ok && r.wert.nachfuellBestaetigt).toBe(5);
  });

  it("kappt an der Handlager-Verfuegbarkeit — und sagt es (§7.9.4, NEU)", async () => {
    // `umlagerung` kappt STILL, und der Helfer hat die Teile in der Hand. Ohne
    // die zweite Zahl legt er sie ins Fahrzeug und das Journal weiss es nicht.
    t.db.insert(buchungen).values([
      { id: "b-2", ts: new Date(), typ: "entnahme", artikelId: "art-1", chargeId: "ch-1",
        lagerortId: HANDLAGER_ID, menge: -8, quelleTyp: "system", quelleId: "seed",
        kommentar: null, referenz: null },
    ]).run();   // nur noch 2 im Handlager
    const r = await checkAbschluss({
      fahrzeugId: "fz-1", ...leer,
      positionen: [{ sollPositionId: "sp-1", ist: 0, nachfuellMenge: 5 }],
    }, t.db);
    expect(r.ok && r.wert.nachfuellBestaetigt).toBe(5);
    expect(r.ok && r.wert.nachgefuellt).toBe(2);
    // Die zwei Zahlen sind hier VERSCHIEDEN — genau das ist die Zusage. Eine
    // Implementierung, die `nachfuellBestaetigt` aus dem gebuchten Wert
    // ableitet, bestuende die drei Nachbartests und diesen nicht.
    expect(r.ok && r.wert.nachgefuellt).not.toBe(r.ok && r.wert.nachfuellBestaetigt);
  });

  it("nimmt keine Nachfuellmenge an, wo nichts fehlt", async () => {
    // Der Client zeigt dort keinen Zaehler, aber die Nutzlast ist
    // Nutzereingabe. Ohne die Klemmung laegen hier 99 bzw. 10 im Fahrzeug —
    // das Handlager hat 10.
    const r = await checkAbschluss({
      fahrzeugId: "fz-1", ...leer,
      positionen: [{ sollPositionId: "sp-1", ist: 5, nachfuellMenge: 99 }],
    }, t.db);
    expect(r.ok && r.wert.nachgefuellt).toBe(0);
    expect(r.ok && r.wert.nachfuellBestaetigt).toBe(0);
    const imHandlager = t.db.select().from(buchungen).all()
      .filter((b) => b.lagerortId === HANDLAGER_ID)
      .reduce((s, b) => s + b.menge, 0);
    expect(imHandlager).toBe(10);
  });

  it("IDA-444: bucht aufgefuellt auch ueber die Luecke hinaus", async () => {
    // Soll 5, gezaehlt 2, eine ganze Packung mit 8 hineingelegt: im Fach liegen 10.
    const r = await checkAbschluss({
      fahrzeugId: "fz-1", ...leer,
      positionen: [{ sollPositionId: "sp-1", ist: 2, nachfuellMenge: 8 }],
    }, t.db);
    expect(r.ok && r.wert.nachfuellBestaetigt).toBe(8);
    expect(r.ok && r.wert.nachgefuellt).toBe(8);
    expect(r.ok && r.wert.offen).toBe(0);
    const imFahrzeug = t.db.select().from(buchungen).all()
      .filter((b) => b.lagerortId === "fz-1" && b.artikelId === "art-1")
      .reduce((s, b) => s + b.menge, 0);
    expect(imFahrzeug).toBe(10);
  });

  it("meldet `offen` = Soll − Ist − nachgefuellt", async () => {
    t.db.insert(buchungen).values([
      { id: "b-3", ts: new Date(), typ: "entnahme", artikelId: "art-1", chargeId: "ch-1",
        lagerortId: HANDLAGER_ID, menge: -9, quelleTyp: "system", quelleId: "seed",
        kommentar: null, referenz: null },
    ]).run();   // nur noch 1 im Handlager
    const r = await checkAbschluss({
      fahrzeugId: "fz-1", ...leer,
      positionen: [{ sollPositionId: "sp-1", ist: 1, nachfuellMenge: 4 }],
    }, t.db);
    // 5 − 1 − 1: bestaetigt sind 4, gebucht wird 1 (mehr liegt nicht da).
    // Aus `nachfuellBestaetigt` gerechnet stuende hier 0.
    expect(r.ok && r.wert.offen).toBe(3);
    expect(r.ok && r.wert.nachfuellBestaetigt).toBe(4);
    expect(r.ok && r.wert.nachgefuellt).toBe(1);
  });

  it("IDA-442: speichert die Zählung beim Aufdecken nur, wenn sie danach geändert wurde", async () => {
    t.db.insert(sollPositionen).values([
      { id: "sp-1b", fahrzeugId: "fz-1", fachLabel: "Fach 3", sort: 3, artikelId: "art-1",
        soll: 4, entfernt: false },
    ]).run();
    const r = await checkAbschluss({
      fahrzeugId: "fz-1", ...leer,
      positionen: [
        { sollPositionId: "sp-1", ist: 3, nachfuellMenge: 0, istAufgedeckt: 1 },
        // Gleich geblieben: kein Vermerk, auch wenn ein Client den Wert mitschickt.
        { sollPositionId: "sp-1b", ist: 2, nachfuellMenge: 0, istAufgedeckt: 2 },
      ],
    }, t.db);
    expect(r.ok).toBe(true);
    const roh = JSON.parse(t.db.select().from(checks).all()[0].ergebnis!);
    const je = new Map(roh.positionen.map((p: { sollPositionId: string }) => [p.sollPositionId, p]));
    expect(je.get("sp-1")).toMatchObject({ ist: 3, istAufgedeckt: 1 });
    expect(je.get("sp-1b")).not.toHaveProperty("istAufgedeckt");
  });

  it("ignoriert Grabstein-Positionen (`entfernt`)", async () => {
    t.db.update(sollPositionen).set({ entfernt: true }).where(eq(sollPositionen.id, "sp-1")).run();
    await expect(checkAbschluss({
      fahrzeugId: "fz-1", ...leer,
      positionen: [{ sollPositionId: "sp-1", ist: 1, nachfuellMenge: 0 }],
    }, t.db)).rejects.toThrow("Soll-Position gehört nicht zu diesem Fahrzeug");
  });
});

describe("checkAbschluss — Geraete", () => {
  it("zaehlt ein FEHLENDES Geraet als auffaellig", async () => {
    const r = await checkAbschluss({
      fahrzeugId: "fz-1", ...leer,
      geraete: [{ geraetId: "g-1", vorhanden: false }],
    }, t.db);
    expect(r.ok && r.wert.geraeteAuffaellig).toBe(1);
  });

  it("zaehlt ein vorhandenes, aber DEFEKTES Geraet als auffaellig", async () => {
    // Der zweite Zweig des ODER. Ohne ihn bliebe der Test oben gruen.
    const r = await checkAbschluss({
      fahrzeugId: "fz-1", ...leer,
      geraete: [{ geraetId: "g-1", vorhanden: true, zustand: "Defekt" }],
    }, t.db);
    expect(r.ok && r.wert.geraeteAuffaellig).toBe(1);
  });

  it("zaehlt ein vorhandenes Geraet in Ordnung NICHT", async () => {
    const r = await checkAbschluss({
      fahrzeugId: "fz-1", ...leer,
      geraete: [{ geraetId: "g-1", vorhanden: true, zustand: "In Ordnung" }],
    }, t.db);
    expect(r.ok && r.wert.geraeteAuffaellig).toBe(0);
  });

  it("weist einen unbekannten Zustandswert als Eingabefehler ab (z.enum, §5.8.2)", async () => {
    const r = await checkAbschluss({
      fahrzeugId: "fz-1", ...leer,
      geraete: [{ geraetId: "g-1", vorhanden: true, zustand: "kaputt" }],
    }, t.db);
    expect(!r.ok && r.grund).toBe("eingabe");
  });
});

describe("checkAbschluss — IDA-377: ein auffaelliges Geraet wird ein Mangel", () => {
  it("legt fuer „fehlt“ und „Defekt“ je einen Mangel an — am Ort, am Geraet, mit Check und Bemerkung", async () => {
    t.db.insert(geraete).values({
      id: "g-2", typ: "medizin", name: "AED", lagerortId: "fz-1", aktiv: true, createdAt: new Date(),
    }).run();
    const r = await checkAbschluss({
      fahrzeugId: "fz-1", ...leer,
      geraete: [
        { geraetId: "g-1", vorhanden: true, zustand: "Defekt", bemerkung: "Schlauch gerissen" },
        { geraetId: "g-2", vorhanden: false },
      ],
    }, t.db);
    expect(r.ok && r.wert.geraeteAuffaellig).toBe(2);
    expect(r.ok && r.wert.geraeteGemeldet).toBe(2);
    const m = t.db.select().from(maengel).all().sort((a, b) => a.geraetId!.localeCompare(b.geraetId!));
    expect(m.map((x) => ({
      ort: x.lagerortId, geraet: x.geraetId, punkte: x.punkte, text: x.beschreibung,
      check: x.checkId, quelle: x.quelleId, offen: x.erledigtAt === null,
    }))).toEqual([
      { ort: "fz-1", geraet: "g-1", punkte: ["Gerät im Fahrzeug defekt"], text: "Schlauch gerissen",
        check: r.ok ? r.wert.checkId : "", quelle: "482-137", offen: true },
      { ort: "fz-1", geraet: "g-2", punkte: ["Ausrüstung fehlt"], text: null,
        check: r.ok ? r.wert.checkId : "", quelle: "482-137", offen: true },
    ]);
    expect(revalidiert).toContain("/m/lagerbuch/verwaltung/maengel");
  });

  it("legt keinen zweiten an, solange zum Geraet einer offen ist — und meldet es trotzdem als gemeldet", async () => {
    const nutzlast = {
      fahrzeugId: "fz-1", ...leer, geraete: [{ geraetId: "g-1", vorhanden: false }],
    };
    await checkAbschluss(nutzlast, t.db);
    const r = await checkAbschluss(nutzlast, t.db);
    expect(r.ok && r.wert.geraeteGemeldet).toBe(1);
    expect(t.db.select().from(maengel).all()).toHaveLength(1);
  });

  it("ein Geraet in Ordnung oder mit Gebrauchsspuren wird KEIN Mangel", async () => {
    const r = await checkAbschluss({
      fahrzeugId: "fz-1", ...leer,
      geraete: [{ geraetId: "g-1", vorhanden: true, zustand: "Gebrauchsspuren" }],
    }, t.db);
    expect(r.ok && r.wert.geraeteGemeldet).toBe(0);
    expect(t.db.select().from(maengel).all()).toHaveLength(0);
    expect(revalidiert).not.toContain("/m/lagerbuch/verwaltung/maengel");
  });

  it("an einer TASCHE heisst der Punkt nach der Tasche", async () => {
    t.db.insert(geraete).values({
      id: "g-t", typ: "objekt", name: "Blutdruckgeraet", lagerortId: "tasche-1", aktiv: true, createdAt: new Date(),
    }).run();
    await checkAbschluss({
      fahrzeugId: "tasche-1", ...leer, geraete: [{ geraetId: "g-t", vorhanden: true, zustand: "Defekt" }],
    }, t.db);
    expect(t.db.select().from(maengel).all()[0].punkte).toEqual(["Gerät in der Tasche defekt"]);
  });
});

describe("checkAbschluss — IDA-447: ein gescanntes Gerät einer anderen Einheit", () => {
  it("wird ein Mangel „falsches Gerät“ an der prüfenden Einheit, am Gerät — und nicht umgebucht", async () => {
    const r = await checkAbschluss({
      fahrzeugId: "fz-1", ...leer, fremdeGeraete: [{ geraetId: "g-fremd" }],
    }, t.db);
    expect(r.ok).toBe(true);
    expect(r.ok && r.wert.geraeteAuffaellig).toBe(1);
    expect(r.ok && r.wert.geraeteGemeldet).toBe(1);
    const m = t.db.select().from(maengel).all();
    expect(m.map((x) => ({ ort: x.lagerortId, geraet: x.geraetId, punkte: x.punkte, text: x.beschreibung })))
      .toEqual([{ ort: "fz-1", geraet: "g-fremd", punkte: ["Etwas anderes"], text: "Falsches Gerät: Fremd gehört zu MTW" }]);
    // Kein Umbuchen: das Gerät steht weiter, wo die Verwaltung es führt.
    expect(t.db.select().from(geraete).where(eq(geraete.id, "g-fremd")).get()?.lagerortId).toBe("fz-2");
    const roh = JSON.parse(t.db.select().from(checks).all()[0]!.ergebnis!);
    expect(roh.fremdeGeraete).toEqual([{ geraetId: "g-fremd", name: "Fremd", ort: "MTW" }]);
  });

  it("legt keinen zweiten Mangel an, solange derselbe offen ist", async () => {
    const nutzlast = { fahrzeugId: "fz-1", ...leer, fremdeGeraete: [{ geraetId: "g-fremd" }] };
    await checkAbschluss(nutzlast, t.db);
    const r = await checkAbschluss(nutzlast, t.db);
    expect(r.ok && r.wert.geraeteGemeldet).toBe(1);
    expect(t.db.select().from(maengel).all()).toHaveLength(1);
  });

  it("ein eigenes Gerät in der Liste wird übergangen, ohne Ergebnisfeld", async () => {
    const r = await checkAbschluss({
      fahrzeugId: "fz-1", ...leer, fremdeGeraete: [{ geraetId: "g-1" }],
    }, t.db);
    expect(r.ok && r.wert.geraeteGemeldet).toBe(0);
    expect(t.db.select().from(maengel).all()).toEqual([]);
    expect(JSON.parse(t.db.select().from(checks).all()[0]!.ergebnis!)).not.toHaveProperty("fremdeGeraete");
  });

  it("ein unbekanntes oder stillgelegtes Gerät wirft — und nichts ist geschrieben", async () => {
    t.db.update(geraete).set({ aktiv: false }).where(eq(geraete.id, "g-fremd")).run();
    for (const geraetId of ["g-fremd", "gibt-es-nicht"]) {
      await expect(checkAbschluss({ fahrzeugId: "fz-1", ...leer, fremdeGeraete: [{ geraetId }] }, t.db))
        .rejects.toThrow();
    }
    expect(t.db.select().from(checks).all()).toEqual([]);
    expect(t.db.select().from(maengel).all()).toEqual([]);
  });
});

describe("checkGeraetZuCode — IDA-447: der Gerätescan im Check", () => {
  beforeEach(() => {
    t.db.update(geraete).set({ barcode: "SN-1", fachLabel: "Heck" }).where(eq(geraete.id, "g-1")).run();
    t.db.update(geraete).set({ barcode: "SN-2" }).where(eq(geraete.id, "g-fremd")).run();
  });

  it("findet ein Gerät dieser Einheit als „hier“, auch über den /g/-Link", async () => {
    const erwartet = {
      ok: true,
      wert: { art: "hier", geraet: { id: "g-1", typ: "medizin", name: "Absaugpumpe", selbsttest: false, fachLabel: "Heck" } },
    };
    expect(await checkGeraetZuCode({ fahrzeugId: "fz-1", code: " SN-1 " }, t.db)).toEqual(erwartet);
    expect(await checkGeraetZuCode({ fahrzeugId: "fz-1", code: "https://x.example/g/SN-1" }, t.db)).toEqual(erwartet);
  });

  it("nennt ein Gerät einer anderen Einheit „fremd“, mit deren Namen", async () => {
    expect(await checkGeraetZuCode({ fahrzeugId: "fz-1", code: "SN-2" }, t.db)).toEqual({
      ok: true, wert: { art: "fremd", geraet: { id: "g-fremd", name: "Fremd", ort: "MTW" } },
    });
  });

  it("antwortet mit null für unbekannt, stillgelegt oder leer — und schreibt nichts", async () => {
    t.db.update(geraete).set({ aktiv: false }).where(eq(geraete.id, "g-fremd")).run();
    for (const code of ["SN-9", "SN-2", "   "]) {
      expect(await checkGeraetZuCode({ fahrzeugId: "fz-1", code }, t.db)).toEqual({ ok: true, wert: null });
    }
    expect(t.db.select().from(checks).all()).toEqual([]);
  });

  it("trägt denselben Riegel wie der Abschluss — auch die Absage für den Regal-Code", async () => {
    riegel.mockResolvedValue({ ok: false, grund: "sitzung" });
    expect(await checkGeraetZuCode({ fahrzeugId: "fz-1", code: "SN-1" }, t.db))
      .toEqual({ ok: false, grund: "sitzung", text: RIEGEL_TEXTE.sitzung });
    riegel.mockResolvedValue({ ...ZUGANG_OK, zugang: { ...ZUGANG_OK.zugang, reichweite: ["entnahme"] as const } });
    expect(await checkGeraetZuCode({ fahrzeugId: "fz-1", code: "SN-1" }, t.db))
      .toMatchObject({ ok: false, grund: "bereich" });
  });
});

describe("checkAbschluss — IDA-433: BZ-Geräte, nur „vorhanden“", () => {
  const bz = (id: string, lagerortId: string, fachLabel: string | null = null, aktiv = true) =>
    t.db.insert(bzGeraete).values({
      id, name: `BZ ${id}`, lagerortId, fachLabel, aktiv, createdAt: new Date(),
    }).run();

  it("schreibt die Antwort in den Nachweis; ein fehlendes Gerät ist auffällig und wird EIN Mangel", async () => {
    bz("bz-1", "fz-1", "Fach 1");
    bz("bz-2", "fz-1");
    const nutzlast = {
      fahrzeugId: "fz-1", ...leer,
      bzGeraete: [{ bzGeraetId: "bz-1", vorhanden: true }, { bzGeraetId: "bz-2", vorhanden: false }],
    };
    const r = await checkAbschluss(nutzlast, t.db);
    expect(r.ok && r.wert.geraeteAuffaellig).toBe(1);
    expect(r.ok && r.wert.geraeteGemeldet).toBe(1);
    const zeile = t.db.select().from(checks).all()[0];
    expect(JSON.parse(zeile.ergebnis!).bzGeraete).toEqual([
      { bzGeraetId: "bz-1", vorhanden: true }, { bzGeraetId: "bz-2", vorhanden: false },
    ]);
    const m = t.db.select().from(maengel).all();
    expect(m.map((x) => [x.lagerortId, x.punkte, x.beschreibung, x.geraetId]))
      .toEqual([["fz-1", ["Ausrüstung fehlt"], "BZ bz-2 fehlt", null]]);
    // Derselbe Befund beim nächsten Check: kein zweiter Mangel.
    await checkAbschluss(nutzlast, t.db);
    expect(t.db.select().from(maengel).all()).toHaveLength(1);
  });

  it("wirft bei einem BZ-Gerät einer anderen Einheit oder einem stillgelegten", async () => {
    bz("bz-fremd", "fz-2");
    bz("bz-alt", "fz-1", null, false);
    for (const id of ["bz-fremd", "bz-alt"]) {
      await expect(checkAbschluss({
        fahrzeugId: "fz-1", ...leer, bzGeraete: [{ bzGeraetId: id, vorhanden: true }],
      }, t.db)).rejects.toThrow("BZ-Gerät gehört nicht zu diesem Fahrzeug");
    }
    expect(t.db.select().from(checks).all()).toHaveLength(0);
  });

  // IDA-457: eine Plombe deckt nichts ab — also zieht eine offene auch kein BZ-Gerät nach.
  it("Kurzcheck: eine offene Plombe verlangt das BZ-Gerät in ihrem Fach nicht", async () => {
    bz("bz-1", "fz-1", "Fach 1");
    t.db.insert(plomben).values({
      id: "pl", lagerortId: "fz-1", bezeichnung: "Koffer", fachLabel: "Fach 1",
      nummer: "111", gesetztAt: new Date(), createdAt: new Date(),
    }).run();
    const basis = {
      fahrzeugId: "fz-1", ...leer, art: "kurz",
      plomben: [{ plombeId: "pl", nummer: null }],
      positionen: [{ sollPositionId: "sp-1", ist: 5, nachfuellMenge: 0 }],
    };
    const r = await checkAbschluss(basis, t.db);
    expect(r.ok && r.wert.plombenOffen).toBe(1);
  });
});

describe("checkAbschluss — IDA-411: der Selbsttest", () => {
  const c3 = () => t.db.insert(geraete).values({
    id: "g-c3", typ: "medizin", name: "corpuls C3", lagerortId: "fz-1", aktiv: true,
    createdAt: new Date(), selbsttest: true,
  }).run();
  const geraetImNachweis = (checkId: string) =>
    (JSON.parse(t.db.select().from(checks).where(eq(checks.id, checkId)).get()!.ergebnis!) as {
      geraete: Record<string, unknown>[];
    }).geraete;

  it("nicht bestanden ist auffaellig und wird ein Mangel — der Text sagt es, die Bemerkung steht dahinter", async () => {
    c3();
    const r = await checkAbschluss({
      fahrzeugId: "fz-1", ...leer,
      geraete: [{ geraetId: "g-c3", vorhanden: true, zustand: "In Ordnung", selbsttest: false, bemerkung: "Fehler 12" }],
    }, t.db);
    expect(r.ok && r.wert.geraeteAuffaellig).toBe(1);
    expect(r.ok && r.wert.geraeteGemeldet).toBe(1);
    const m = t.db.select().from(maengel).all();
    expect(m.map((x) => ({ geraet: x.geraetId, punkte: x.punkte, text: x.beschreibung }))).toEqual([
      { geraet: "g-c3", punkte: ["Gerät im Fahrzeug defekt"], text: "Selbsttest nicht bestanden — Fehler 12" },
    ]);
    expect(geraetImNachweis(r.ok ? r.wert.checkId : "")[0]).toMatchObject({ selbsttest: false });
  });

  it("bestanden ist unauffaellig und steht im Nachweis", async () => {
    c3();
    const r = await checkAbschluss({
      fahrzeugId: "fz-1", ...leer,
      geraete: [{ geraetId: "g-c3", vorhanden: true, zustand: "In Ordnung", selbsttest: true }],
    }, t.db);
    expect(r.ok && r.wert.geraeteAuffaellig).toBe(0);
    expect(t.db.select().from(maengel).all()).toHaveLength(0);
    expect(geraetImNachweis(r.ok ? r.wert.checkId : "")[0]).toMatchObject({ selbsttest: true });
  });

  it("ein Entwurf von vor IDA-411 ohne das Feld kommt an — und behauptet keinen Selbsttest", async () => {
    c3();
    const r = await checkAbschluss({
      fahrzeugId: "fz-1", ...leer,
      geraete: [{ geraetId: "g-c3", vorhanden: true, zustand: "In Ordnung" }],
    }, t.db);
    expect(r.ok).toBe(true);
    expect(geraetImNachweis(r.ok ? r.wert.checkId : "")[0]).not.toHaveProperty("selbsttest");
  });

  it("bei einem Geraet OHNE die Frage wird ein mitgesendeter Wert verworfen", async () => {
    const r = await checkAbschluss({
      fahrzeugId: "fz-1", ...leer,
      geraete: [{ geraetId: "g-1", vorhanden: true, zustand: "In Ordnung", selbsttest: false }],
    }, t.db);
    expect(r.ok && r.wert.geraeteAuffaellig).toBe(0);
    expect(geraetImNachweis(r.ok ? r.wert.checkId : "")[0]).not.toHaveProperty("selbsttest");
  });
});

/**
 * IDA-461 — DER ERSTE-HILFE-KASTEN HAT EIN ABLAUFDATUM. Der Check liest den Monat vom Kasten ab; der
 * Abschluss schreibt ihn an das Gerät, und ein abgelaufener Kasten wird ein Mangel.
 */
describe("checkAbschluss — IDA-461: das Ablaufdatum des Erste-Hilfe-Kastens", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-08T10:00:00Z"));
  });
  afterEach(() => { vi.useRealTimers(); });

  const kasten = (ablaufdatum: string | null, mehr: Partial<typeof geraete.$inferInsert> = {}) =>
    t.db.insert(geraete).values({
      id: "g-eh", typ: "objekt", name: "KFZ-Verbandkasten", lagerortId: "fz-1", aktiv: true,
      createdAt: new Date(), ablaufdatum, ...mehr,
    }).run();
  const gespeichert = () => t.db.select().from(geraete).where(eq(geraete.id, "g-eh")).get()!.ablaufdatum;
  const nachweis = (checkId: string) =>
    (JSON.parse(t.db.select().from(checks).where(eq(checks.id, checkId)).get()!.ergebnis!) as {
      geraete: Record<string, unknown>[];
    }).geraete[0];
  const pruefe = (ablauf?: string, mehr: Record<string, unknown> = {}) => checkAbschluss({
    fahrzeugId: "fz-1", ...leer,
    geraete: [{ geraetId: "g-eh", vorhanden: true, zustand: "In Ordnung", ...(ablauf ? { ablauf } : {}), ...mehr }],
  }, t.db);

  it("schreibt den abgelesenen Monat als letzten Tag des Monats an das Geraet", async () => {
    kasten(null);
    const r = await pruefe("2028-02");
    expect(r.ok && r.wert.geraeteAuffaellig).toBe(0);
    expect(gespeichert()).toBe("2028-02-29");
    expect(nachweis(r.ok ? r.wert.checkId : "")).toMatchObject({ ablaufGesetzt: "2028-02-29" });
    expect(t.db.select().from(maengel).all()).toHaveLength(0);
  });

  it("derselbe Monat laesst ein tagesgenau gepflegtes Datum stehen", async () => {
    kasten("2028-02-10");
    const r = await pruefe("2028-02");
    expect(gespeichert()).toBe("2028-02-10");
    expect(nachweis(r.ok ? r.wert.checkId : "")).not.toHaveProperty("ablaufGesetzt");
  });

  it("ohne Angabe bleibt das Datum, wie es ist — der Check loescht keins", async () => {
    kasten("2028-02-10");
    await pruefe();
    expect(gespeichert()).toBe("2028-02-10");
  });

  it("ein abgelaufener Kasten ist auffaellig und wird ein Mangel — auch ohne neue Angabe", async () => {
    kasten("2026-10-31");
    const r = await pruefe(undefined, { bemerkung: "Siegel ist noch zu" });
    expect(r.ok && r.wert.geraeteAuffaellig).toBe(1);
    expect(r.ok && r.wert.geraeteGemeldet).toBe(1);
    expect(t.db.select().from(maengel).all().map((m) => ({ geraet: m.geraetId, text: m.beschreibung }))).toEqual([
      { geraet: "g-eh", text: "Abgelaufen, galt bis 10/2026 — Siegel ist noch zu" },
    ]);
    expect(nachweis(r.ok ? r.wert.checkId : "")).toMatchObject({ abgelaufen: true });
  });

  it("der laufende Monat gilt noch: abgelaufen ist der Kasten erst danach", async () => {
    kasten(null);
    const r = await pruefe("2026-12");
    expect(r.ok && r.wert.geraeteAuffaellig).toBe(0);
    expect(gespeichert()).toBe("2026-12-31");
  });

  it("ein neuer Kasten mit neuem Datum raeumt den Befund aus: kein Mangel", async () => {
    kasten("2026-10-31");
    const r = await pruefe("2031-05");
    expect(r.ok && r.wert.geraeteAuffaellig).toBe(0);
    expect(gespeichert()).toBe("2031-05-31");
    expect(t.db.select().from(maengel).all()).toHaveLength(0);
  });

  it("ein fehlender Kasten bekommt kein Datum", async () => {
    kasten(null);
    await checkAbschluss({
      fahrzeugId: "fz-1", ...leer, geraete: [{ geraetId: "g-eh", vorhanden: false, ablauf: "2031-05" }],
    }, t.db);
    expect(gespeichert()).toBeNull();
  });

  it("andere Geraete bleiben, wie sie waren: kein Datum, kein Mangel aus dem Ablauf", async () => {
    kasten("2026-10-31", { name: "Warnwesten-Satz" });
    const r = await pruefe("2031-05");
    expect(r.ok && r.wert.geraeteAuffaellig).toBe(0);
    expect(gespeichert()).toBe("2026-10-31");
  });

  it("weist eine Angabe ab, die kein Monat ist", async () => {
    kasten(null);
    const r = await pruefe("2031-13");
    expect(r.ok).toBe(false);
    expect(gespeichert()).toBeNull();
  });
});

describe("checkAbschluss — Flaschen", () => {
  it("IDA-377: weist einen Druck ueber 110 % des Nennfuelldrucks ab — als Rueckgabewert, ohne zu schreiben", async () => {
    const r = await checkAbschluss({
      fahrzeugId: "fz-1", ...leer, flaschen: [{ flascheId: "o-1", druckBar: 950 }],
    }, t.db);
    expect(!r.ok && r.grund).toBe("eingabe");
    expect(t.db.select().from(o2Messungen).all()).toHaveLength(0);
    expect(t.db.select().from(checks).all()).toHaveLength(0);
    // 220 bar auf einer 200-bar-Flasche ist warm gefuellt und geht durch; ohne Nennfuelldruck keine Grenze.
    const ok = await checkAbschluss({
      fahrzeugId: "fz-1", ...leer,
      flaschen: [{ flascheId: "o-1", druckBar: 220 }, { flascheId: "o-null", druckBar: 950 }],
    }, t.db);
    expect(ok.ok).toBe(true);
  });

  it("schreibt je Flasche eine append-only Messung mit dem CODE als Quelle", async () => {
    await checkAbschluss({
      fahrzeugId: "fz-1", ...leer, flaschen: [{ flascheId: "o-1", druckBar: 180 }],
    }, t.db);
    const m = t.db.select().from(o2Messungen).all();
    expect(m.length).toBe(1);
    expect(m[0].druckBar).toBe(180);
    expect(m[0].quelleTyp).toBe("token");
    // Der CODE aus der Token-Zeile, NICHT die Token-Kennung: das Journal zeigt
    // ihn als Klarnamen. `tokenId` waere hier "tk1".
    expect(m[0].quelleId).toBe("482-137");
    expect(m[0].quelleId).not.toBe("tk1");
  });

  it("zaehlt eine niedrige Flasche als auffaellig", async () => {
    const r = await checkAbschluss({
      fahrzeugId: "fz-1", ...leer, flaschen: [{ flascheId: "o-1", druckBar: 20 }],
    }, t.db);
    expect(r.ok && r.wert.flaschenAuffaellig).toBe(1);
    expect(r.ok && r.wert.flaschenNichtBewertbar).toBe(0);
  });

  it("zaehlt eine volle Flasche NICHT als auffaellig", async () => {
    const r = await checkAbschluss({
      fahrzeugId: "fz-1", ...leer, flaschen: [{ flascheId: "o-1", druckBar: 180 }],
    }, t.db);
    expect(r.ok && r.wert.flaschenAuffaellig).toBe(0);
  });

  it("eine Flasche OHNE Nennfuelldruck ist NICHT BEWERTBAR, nicht ‚niedrig' (§5.12, NEU)", async () => {
    // `fuellstandProzent` gibt bei nennfuelldruck <= 0 eine 0 zurueck
    // (in `o2.ts`), und `o2Status` macht daraus ampel "rot", niedrig true. Die
    // Flasche erschiene als niedrig, obwohl sie schlicht nicht bewertbar ist —
    // und die Helferin liefe los, um eine VOLLE Flasche zu tauschen.
    const r = await checkAbschluss({
      fahrzeugId: "fz-1", ...leer, flaschen: [{ flascheId: "o-null", druckBar: 190 }],
    }, t.db);
    expect(r.ok && r.wert.flaschenNichtBewertbar).toBe(1);
    expect(r.ok && r.wert.flaschenAuffaellig).toBe(0);
  });

  it("schreibt die Messung TROTZDEM — sie ist Rohdatum und bleibt richtig", async () => {
    await checkAbschluss({
      fahrzeugId: "fz-1", ...leer, flaschen: [{ flascheId: "o-null", druckBar: 190 }],
    }, t.db);
    const m = t.db.select().from(o2Messungen).all();
    expect(m.length).toBe(1);
    expect(m[0].druckBar).toBe(190);
  });

  it("schreibt den Nennfuelldruck als Snapshot ins Ergebnis", async () => {
    await checkAbschluss({
      fahrzeugId: "fz-1", ...leer, flaschen: [{ flascheId: "o-1", druckBar: 180 }],
    }, t.db);
    const roh = JSON.parse(t.db.select().from(checks).all()[0].ergebnis!);
    expect(roh.flaschen[0].nennfuelldruckBar).toBe(200);
  });

  it("schreibt bei unbekanntem Nennfuelldruck `null` in den Snapshot — NIE die 0", async () => {
    // ⚠️ `CheckFlascheRoh` unterscheidet DREI Zustaende (`_lib/checkErgebnis.ts:58-65`):
    // eine Zahl = Snapshot, `undefined` = Snapshot fehlt (Altcheck), `null` =
    // ausdruecklich „unbekannt" — und `null` ist der Wert, den DIESE Datei „ab
    // jetzt schreibt".
    //
    // Eine geschriebene `0` ist dagegen eine ZAHL und passiert jeden
    // `?? `-Riegel: `_lib/lesepfade/checks.ts:174` prueft `nenn === null`, und
    // `o2Status(190, 0)` liefert 0 %, ampel „rot", `niedrig: true`. Das ist
    // GENAU die Falle, die der Live-Zweig oben (`flaschenNichtBewertbar`)
    // abfaengt — eine Ebene tiefer, im historischen Nachweis.
    await checkAbschluss({
      fahrzeugId: "fz-1", ...leer, flaschen: [{ flascheId: "o-null", druckBar: 190 }],
    }, t.db);
    const roh = JSON.parse(t.db.select().from(checks).all()[0].ergebnis!);
    expect(roh.flaschen[0].nennfuelldruckBar).toBe(null);
    expect(roh.flaschen[0].nennfuelldruckBar).not.toBe(0);
    // Der Druck bleibt die gemessene Zahl — nur die BEZUGSGROESSE ist unbekannt.
    expect(roh.flaschen[0].druckBar).toBe(190);
  });
});

describe("checkAbschluss — Verfall", () => {
  it("setzt einen gemeldeten Verfall und zaehlt den GANZEN Fahrzeugstand, nicht nur die angefassten Artikel", async () => {
    // „Nach dem Schreiben zaehlen, damit die Rueckmeldung den GANZEN
    // Fahrzeugstand widerspiegelt — nicht nur die in diesem Check angefassten
    // Artikel." `art-2` steht seit VOR diesem Check auf abgelaufen und kommt in
    // der Nutzlast NICHT vor. Wer nur die gerade gesetzten Verfaelle zaehlt,
    // meldet hier 1 statt 2.
    t.db.insert(lagerortVerfall).values([
      { id: "lv-alt", lagerortId: "fz-1", artikelId: "art-2", verfall: "2019-05",
        erfasstAt: new Date(), quelleTyp: "system", quelleId: "seed" },
    ]).run();
    const r = await checkAbschluss({
      fahrzeugId: "fz-1",
      positionen: [{ sollPositionId: "sp-1", ist: 5, nachfuellMenge: 0 }],
      geraete: [], flaschen: [],
      verfaelle: [{ artikelId: "art-1", verfall: "2020-01" }],
    }, t.db);
    expect(r.ok && r.wert.verfallAuffaellig).toBe(2);
    const roh = JSON.parse(t.db.select().from(checks).all()[0].ergebnis!);
    expect(roh.verfall.length).toBe(2);
  });

  it("`null` LOESCHT eine frueher gemeldete Angabe — die Zeile ist danach WEG", async () => {
    await checkAbschluss({
      fahrzeugId: "fz-1", ...leer, verfaelle: [{ artikelId: "art-1", verfall: "2020-01" }],
    }, t.db);
    // Die erste Meldung ist ABGELAUFEN und damit sichtbar auffaellig — sonst
    // waere die Erwartung unten auch ohne jede Loeschung erfuellt.
    expect(t.db.select().from(lagerortVerfall).all().length).toBe(1);

    const r = await checkAbschluss({
      fahrzeugId: "fz-1", ...leer, verfaelle: [{ artikelId: "art-1", verfall: null }],
    }, t.db);
    expect(r.ok && r.wert.verfallAuffaellig).toBe(0);
    // Die Tabellenzusicherung diskriminiert unabhaengig von jeder Ampelschwelle.
    expect(t.db.select().from(lagerortVerfall).all().length).toBe(0);
  });

  it("ein FEHLENDER Eintrag laesst die Angabe unangetastet", async () => {
    await checkAbschluss({
      fahrzeugId: "fz-1", ...leer, verfaelle: [{ artikelId: "art-1", verfall: "2020-01" }],
    }, t.db);
    const r = await checkAbschluss({ fahrzeugId: "fz-1", ...leer }, t.db);
    expect(r.ok && r.wert.verfallAuffaellig).toBe(1);
    expect(t.db.select().from(lagerortVerfall).all().length).toBe(1);
  });

  it("weist ein Verfallsformat ausserhalb `YYYY-MM` ab — als Rueckgabewert, nicht als Wurf", async () => {
    const r = await checkAbschluss({
      fahrzeugId: "fz-1", ...leer, verfaelle: [{ artikelId: "art-1", verfall: "März 2027" }],
    }, t.db);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.grund).toBe("eingabe");
  });

  it("weist auch den laxen Monat `2027-00` ab (MONAT_REGEX, Entscheidung 6)", async () => {
    const r = await checkAbschluss({
      fahrzeugId: "fz-1", ...leer, verfaelle: [{ artikelId: "art-1", verfall: "2027-00" }],
    }, t.db);
    expect(!r.ok && r.grund).toBe("eingabe");
  });
});

describe("checkAbschluss — IDA-412: Verfall je Fach", () => {
  beforeEach(() => {
    t.db.insert(sollPositionen).values([
      { id: "sp-1b", fahrzeugId: "fz-1", fachLabel: "Rucksack", sort: 3, artikelId: "art-1",
        soll: 4, entfernt: false },
    ]).run();
  });
  const fachDaten = () => Object.fromEntries(
    t.db.select().from(fachVerfall).all().map((z) => [z.sollPositionId, z.verfall]),
  );
  const einheit = () => t.db.select().from(lagerortVerfall).all()
    .find((z) => z.lagerortId === "fz-1" && z.artikelId === "art-1")?.verfall ?? null;

  it("speichert je Fach und warnt an der Einheit mit dem frühesten Datum", async () => {
    const r = await checkAbschluss({
      fahrzeugId: "fz-1", ...leer,
      verfaelle: [
        { sollPositionId: "sp-1", verfall: "2027-03" },
        { sollPositionId: "sp-1b", verfall: "2027-06" },
      ],
    }, t.db);
    expect(r.ok).toBe(true);
    expect(fachDaten()).toEqual({ "sp-1": "2027-03", "sp-1b": "2027-06" });
    expect(einheit()).toBe("2027-03");
  });

  it("ein Fach einer anderen Einheit wirft (WURF 4) — und nichts ist geschrieben", async () => {
    await expect(checkAbschluss({
      fahrzeugId: "fz-1", ...leer, verfaelle: [{ sollPositionId: "sp-fremd", verfall: "2027-03" }],
    }, t.db)).rejects.toThrow(/Fach gehört nicht/);
    expect(t.db.select().from(fachVerfall).all()).toHaveLength(0);
    expect(t.db.select().from(checks).all()).toHaveLength(0);
  });

  it("ein Entwurf von vorher (je Artikel) kommt an, gilt für den Artikel und verwirft das Fachdetail", async () => {
    await checkAbschluss({
      fahrzeugId: "fz-1", ...leer,
      verfaelle: [{ sollPositionId: "sp-1", verfall: "2027-03" }, { sollPositionId: "sp-1b", verfall: "2027-06" }],
    }, t.db);
    const r = await checkAbschluss({
      fahrzeugId: "fz-1", ...leer, verfaelle: [{ artikelId: "art-1", verfall: "2027-01" }],
    }, t.db);
    expect(r.ok).toBe(true);
    expect(fachDaten()).toEqual({});
    expect(einheit()).toBe("2027-01");
  });
});

describe("checkAbschluss — der Check-Eintrag", () => {
  it("schreibt genau EINEN Eintrag mit Quelle `token` und dem CODE", async () => {
    const r = await checkAbschluss({
      fahrzeugId: "fz-1", ...leer,
      positionen: [{ sollPositionId: "sp-1", ist: 5, nachfuellMenge: 0 }],
    }, t.db);
    const rows = t.db.select().from(checks).all();
    expect(rows.length).toBe(1);
    expect(rows[0].fahrzeugId).toBe("fz-1");
    expect(rows[0].quelleTyp).toBe("token");
    expect(rows[0].quelleId).toBe("482-137");
    expect(r.ok && r.wert.checkId).toBe(rows[0].id);
  });

  it("klammert die Journalzeilen ueber `check:<id>` an den Eintrag", async () => {
    // Die EINZIGE Verbindung zwischen Journalzeile und ausloesendem Vorgang —
    // es gibt keinen Fremdschluessel (1:1-Pflicht 12).
    const r = await checkAbschluss({
      fahrzeugId: "fz-1", ...leer,
      positionen: [{ sollPositionId: "sp-1", ist: 0, nachfuellMenge: 5 }],
    }, t.db);
    const id = r.ok ? r.wert.checkId : "";
    const referenzen = t.db.select().from(buchungen).all()
      .filter((b) => b.referenz !== null).map((b) => b.referenz);
    expect(referenzen.length).toBeGreaterThanOrEqual(2);
    expect(new Set(referenzen)).toEqual(new Set([`check:${id}`]));
  });

  it("das JSON traegt `version: 2` und alle fuenf Listen", async () => {
    // Der Diskriminator steht ab jetzt IM DATUM. `parseCheckErgebnis` (Teil 3,
    // T37) erkennt Alt-Objekte ohne `version` weiterhin; ein geschriebenes Feld
    // macht die Unterscheidung fuer alles NEUE explizit statt geraten.
    await checkAbschluss({
      fahrzeugId: "fz-1",
      positionen: [{ sollPositionId: "sp-1", ist: 5, nachfuellMenge: 0 }],
      geraete: [{ geraetId: "g-1", vorhanden: true, zustand: "In Ordnung" }],
      flaschen: [{ flascheId: "o-1", druckBar: 180 }],
      verfaelle: [{ artikelId: "art-1", verfall: "2027-03" }],
    }, t.db);
    const roh = JSON.parse(t.db.select().from(checks).all()[0].ergebnis!);
    expect(roh.version).toBe(2);
    for (const feld of ["positionen", "artikel", "geraete", "flaschen", "verfall"]) {
      expect(Array.isArray(roh[feld]), `${feld} fehlt`).toBe(true);
      expect(roh[feld].length, `${feld} ist leer`).toBe(1);
    }
    // Feldnamen sind NICHT umbenennbar (§4.10, 1:1-Pflicht 2) — sonst wird jede
    // historische Auswertung stumm 0.
    expect(roh.positionen[0].sollPositionId).toBe("sp-1");
    expect(roh.artikel[0].nachfuellGebucht).toBe(0);
    expect(roh.geraete[0].geraetId).toBe("g-1");
    expect(roh.flaschen[0].nennfuelldruckBar).toBe(200);
    expect(roh.verfall[0].artikelId).toBe("art-1");
  });
});

describe("checkAbschluss — revalidatePath, INNERE Pfade (§7.9.5)", () => {
  it("die Bestandsflaechen plus genau das, was NUR ein Check aendert", async () => {
    // Innen hier, aussen dort — und beide Sorten stehen in derselben Datei.
    // Alle 61 Aufrufe des Bestands uebergeben den AEUSSEREN Pfad; alle vier
    // Suite-Module den inneren (Falle 49). Ein falscher Pfad, der nichts tut,
    // wird beim naechsten Caching-Schritt zum stillen Defekt.
    //
    // ⚠️ BIS DRK-374 STANDEN HIER SECHS PFADE. Der Check IST ein
    // Bestandsschreiber — `korrekturAufLagerort` und `umlagerungAusBereich`
    // schreiben Buchungszeilen —, und ihm fehlten mit `verwaltung/journal`,
    // `verwaltung/lagerorte`, `verwaltung/bestellung`, `verwaltung/artikel`,
    // `verwaltung/inventur`, `verwaltung/entnahmebox`, `auffuellen` und
    // `helfer` acht Flaechen, die seine eigenen Buchungen zeigen. Der Sollwert
    // der Liste steht woertlich in `_lib/revalidierung.test.ts`; hier zaehlt,
    // was DANEBEN steht — und dass das Fahrzeug seine Kennung mitbekommt.
    await checkAbschluss({ fahrzeugId: "fz-1", ...leer }, t.db);
    expect(revalidiert).toEqual([
      ...BESTANDSFLAECHEN,
      "/m/lagerbuch/verwaltung/checks",
      "/m/lagerbuch/verwaltung/sauerstoff",
    ]);
  });

  it("kein einziger Pfad traegt die AEUSSERE Form", async () => {
    // Die Richtung, nicht die Existenz: `/lagerbuch/helfer/check` ist der
    // aeussere Pfad und trifft im Router dieser Suite nichts.
    await checkAbschluss({ fahrzeugId: "fz-1", ...leer }, t.db);
    expect(revalidiert.length).toBe(BESTANDSFLAECHEN.length + 2);
    for (const p of revalidiert) {
      expect(p.startsWith("/m/lagerbuch/"), `aeusserer Pfad: ${p}`).toBe(true);
    }
  });

  it("revalidiert NICHT nach einem Riegel-Nein", async () => {
    riegel.mockResolvedValue({ ok: false, grund: "gesperrt" });
    await checkAbschluss({ fahrzeugId: "fz-1", ...leer }, t.db);
    expect(revalidiert).toEqual([]);
  });
});

describe("Bauform", () => {
  it("traegt \"use server\" und exportiert genau den Abschluss und den Gerätescan (IDA-447)", () => {
    const q = ohneKommentare(readFileSync(QUELLE, "utf8"));
    expect(q).toMatch(/^"use server";/m);
    expect([...q.matchAll(/^export async function (\w+)/gm)].map((m) => m[1]))
      .toEqual(["checkAbschluss", "checkGeraetZuCode"]);
  });

  it("ruft `requireLagerbuchHost` NICHT — der Riegel ruft ihn intern", () => {
    // Ein zweiter Aufruf waere nicht falsch, aber er luede die naechste Action
    // dazu ein, sich AUF den doppelten Aufruf zu verlassen statt auf den
    // inneren — und dann faellt die Zusage „durch Konstruktion" (Teil 1, T10).
    //
    // ⚠️ Dieser Scan hat KEIN Verhaltensaequivalent: ein NICHT-Aufruf ist bei
    // gemocktem Riegel nicht beobachtbar. Er laeuft ueber `ohneKommentare()`,
    // weil die Begruendung in `check.ts` den Namen woertlich nennt (Befund 1).
    expect(ohneKommentare(readFileSync(QUELLE, "utf8"))).not.toMatch(/requireLagerbuchHost/);
  });

  it("traegt den Ansatzpunkt-Kommentar fuer `scope_lagerort_id` (offene Frage 5)", () => {
    // ⚠️ ROHTEXT, mit Absicht — und als EINZIGER Scan dieser Datei. Die
    // Zeichenfolge steht ausschliesslich IM KOMMENTAR; ueber `ohneKommentare()`
    // waere dieser Test garantiert rot. Wer ihn „vereinheitlicht", loescht die
    // Zusicherung.
    expect(readFileSync(QUELLE, "utf8")).toMatch(/scope_lagerort_id/);
  });
});

/**
 * DRK-305 — DER FAHRZEUG-CHECK AUS EINEM ANGEMELDETEN KONTO.
 *
 * Die fachliche Rechnung ist dieselbe und wird oben geprüft. Hier geht es
 * ausschließlich um die HERKUNFT: drei Schreibstellen (`checks`, `buchungen`,
 * `o2_messungen`) und das Zugriffsprotokoll. Jede vergessene
 * Fallunterscheidung schriebe eine append-only-Zeile, die dauerhaft auf nichts
 * auflöst — und keine davon meldet sich.
 */
describe("DRK-305 — der angemeldete Check schreibt als PERSON", () => {
  beforeEach(() => {
    riegel.mockResolvedValue({
      ok: true,
      zugang: {
        herkunft: "konto" as const,
        sub: "sub-42",
        name: "A. Verwaltung",
        laeuftAb: null,
        fahrzeugBindung: null,
        reichweite: VOLLE_REICHWEITE,
      },
    });
  });

  it("die checks-Zeile trägt quelleTyp oidc mit dem SUB", async () => {
    const r = await checkAbschluss({ fahrzeugId: "fz-1", ...leer }, t.db);
    expect(r.ok).toBe(true);
    const zeilen = t.db.select().from(checks).all();
    expect(zeilen).toHaveLength(1);
    expect(zeilen[0].quelleTyp).toBe("oidc");
    expect(zeilen[0].quelleId).toBe("sub-42");
  });

  it("die BUCHUNGEN des Abgleichs tragen dieselbe Quelle", async () => {
    // Nicht nur die Kopfzeile: Korrektur und Nachfüllung schreiben eigene
    // Zeilen, und die Quelle wird ihnen als Objekt durchgereicht.
    const r = await checkAbschluss({
      fahrzeugId: "fz-1",
      ...leer,
      positionen: [{ sollPositionId: "sp-1", ist: 2, nachfuellMenge: 3 }],
    }, t.db);
    expect(r.ok).toBe(true);
    const gebucht = t.db.select().from(buchungen).all().filter((b) => b.quelleId !== "seed");
    expect(gebucht.length).toBeGreaterThan(0);
    for (const b of gebucht) {
      expect(b.quelleTyp).toBe("oidc");
      expect(b.quelleId).toBe("sub-42");
    }
  });

  it("die O2-Messung trägt dieselbe Quelle", async () => {
    await checkAbschluss({
      fahrzeugId: "fz-1", ...leer, flaschen: [{ flascheId: "o-1", druckBar: 180 }],
    }, t.db);
    const m = t.db.select().from(o2Messungen).all();
    expect(m).toHaveLength(1);
    expect(m[0].quelleTyp).toBe("oidc");
    expect(m[0].quelleId).toBe("sub-42");
  });

  it("das Zugriffsprotokoll nennt die PERSON, nicht einen gemeinsamen Code", async () => {
    t.sqlite.exec("DELETE FROM audit_outbox");
    expect((await checkAbschluss({ fahrzeugId: "fz-1", ...leer }, t.db)).ok).toBe(true);
    const rows = t.sqlite.prepare("SELECT actor FROM audit_outbox").all() as { actor: string }[];
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(JSON.parse(row.actor)).toEqual({ kind: "user", id: "sub-42", name: "A. Verwaltung" });
    }
  });

  it("ein stillgelegtes Fahrzeug bleibt auch angemeldet gesperrt", async () => {
    // Riegel 5 hängt am FAHRZEUG, nicht an der Herkunft. „Mehr Freiheiten"
    // heißt freie Fahrzeugwahl, nicht ein zweiter Weg an den Prüfungen vorbei.
    t.db.update(lagerorte).set({ aktiv: false }).where(eq(lagerorte.id, "fz-1")).run();
    const r = await checkAbschluss({ fahrzeugId: "fz-1", ...leer }, t.db);
    expect(r.ok).toBe(false);
    expect(t.db.select().from(checks).all()).toEqual([]);
  });
});


/**
 * DER REGAL-CODE KOMMT NICHT IN DEN CHECK — DRK-406.
 *
 * ⚠️ GEMESSEN AM ECHTEN RIEGEL, nicht an einer Attrappe. `bereichsAbweisung`
 * liegt bewusst in `_lib/helferBereich.ts` und damit ausserhalb der Attrappe für
 * `_lib/helferZugang` — die Begründung steht im Kopf jener Datei. Stünde er
 * drüben, müsste diese Datei ihn nachbilden, und die Zusicherung prüfte eine
 * Funktion, die im Test gar nicht läuft.
 */
describe("DRK-406 — der Ortscode des Handlagers darf nicht checken", () => {
  it("weist den Abschluss mit `bereich` ab, bevor irgendetwas geschrieben ist", async () => {
    riegel.mockResolvedValue({
      ...ZUGANG_OK,
      zugang: { ...ZUGANG_OK.zugang, reichweite: ["entnahme"] as const },
    });

    const buchungenVorher = t.db.select().from(buchungen).all().length;

    const r = await checkAbschluss(
      { fahrzeugId: "fz1", positionen: [], geraete: [], flaschen: [], verfall: [] },
      t.db,
    );

    expect(r.ok).toBe(false);
    expect((r as { grund: string }).grund).toBe("bereich");
    expect((r as { text: string }).text).toBe(bereichText(["entnahme"]));
    /*
     * ⚠️ DIE ZWEITE HÄLFTE IST DIE WICHTIGERE: keine `checks`-Zeile, keine
     * Buchung, keine Revalidierung. Eine Absage, die vorher schon geschrieben
     * hat, ist keine Absage — und ein Check ist der teuerste Schreibvorgang des
     * Moduls (er setzt den ganzen Fahrzeugbestand).
     */
    expect(t.db.select().from(checks).all()).toEqual([]);
    // ⚠️ GEGEN DEN STAND VORHER, nicht gegen `[]`: die Vorbereitung dieses
    // Laufs legt Bestandsbuchungen an. Ein `toEqual([])` waere hier rot, ohne
    // dass die Action etwas falsch gemacht haette.
    expect(t.db.select().from(buchungen).all()).toHaveLength(buchungenVorher);
    expect(revalidiert).toEqual([]);
  });

  /**
   * ⚠️ „NICHT `gesperrt` MITBENUTZEN" — der Satz dort lautet wörtlich „Dieses
   * Kärtchen wurde gesperrt". Für einen voll gültigen Regal-Code ist das
   * falsch, und wer ihn liest, meldet der Verwaltung einen Defekt, den es nicht
   * gibt.
   */
  it("nennt einen eigenen Grund und nicht `gesperrt`", async () => {
    riegel.mockResolvedValue({
      ...ZUGANG_OK,
      zugang: { ...ZUGANG_OK.zugang, reichweite: ["entnahme"] as const },
    });

    const r = await checkAbschluss(
      { fahrzeugId: "fz1", positionen: [], geraete: [], flaschen: [], verfall: [] },
      t.db,
    );

    expect((r as { grund: string }).grund).not.toBe("gesperrt");
    expect((r as { text: string }).text).not.toContain("gesperrt");
    // §11.7 — der abgelehnte Weg nennt den Weg, der bleibt.
    expect((r as { text: string }).text).toContain("Fahrzeug");
  });
});

describe("IDA-247 — der Überschuss über „OK bis“ wandert in die Entnahmebox", () => {
  const bestandAn = (ort: string) => t.db.select().from(buchungen).all()
    .filter((b) => b.lagerortId === ort && b.artikelId === "art-1")
    .reduce((summe, b) => summe + b.menge, 0);

  it("bucht die bestätigte Menge vom Fahrzeug in die Kiste, wie „In die Box legen“", async () => {
    const r = await checkAbschluss({
      fahrzeugId: "fz-1", ...leer,
      positionen: [{ sollPositionId: "sp-1", ist: 8, nachfuellMenge: 0, boxMenge: 3 }],
    }, t.db);

    expect(r.ok && r.wert.inBox).toBe(3);
    expect(bestandAn("fz-1")).toBe(5);
    expect(bestandAn(ENTNAHMEBOX_ID)).toBe(3);
    const boxZeilen = t.db.select().from(buchungen).all()
      .filter((b) => b.lagerortId === ENTNAHMEBOX_ID);
    // Dieselbe Referenz wie die Helfer-Abgabe — die Einraeumflaeche liest daraus die Herkunft.
    expect(boxZeilen.map((b) => [b.referenz, b.kommentar]))
      .toEqual([["entnahmebox:fz-1", ENTNAHMEBOX_KOMMENTAR]]);
    const roh = JSON.parse(t.db.select().from(checks).all()[0]!.ergebnis!);
    expect(roh.artikel[0].boxGebucht).toBe(3);
    expect(roh.positionen[0].box).toBe(3);
  });

  it("klemmt auf den Überschuss über „OK bis“ und schreibt den Bereich in den Nachweis", async () => {
    t.db.update(sollPositionen).set({ sollMax: 6 }).where(eq(sollPositionen.id, "sp-1")).run();
    const r = await checkAbschluss({
      fahrzeugId: "fz-1", ...leer,
      positionen: [{ sollPositionId: "sp-1", ist: 8, nachfuellMenge: 0, boxMenge: 5 }],
    }, t.db);

    expect(r.ok && r.wert.inBox).toBe(2);
    expect(bestandAn("fz-1")).toBe(6);
    const roh = JSON.parse(t.db.select().from(checks).all()[0]!.ergebnis!);
    expect(roh.positionen[0]).toMatchObject({ soll: 5, sollMax: 6, ist: 8, box: 2 });
  });

  it("legt ohne `boxMenge` nichts in die Kiste — die Nutzlast von vor IDA-247", async () => {
    const r = await checkAbschluss({
      fahrzeugId: "fz-1", ...leer,
      positionen: [{ sollPositionId: "sp-1", ist: 8, nachfuellMenge: 0 }],
    }, t.db);

    expect(r.ok && r.wert.inBox).toBe(0);
    expect(bestandAn("fz-1")).toBe(8);
    const roh = JSON.parse(t.db.select().from(checks).all()[0]!.ergebnis!);
    expect(roh.artikel[0]).not.toHaveProperty("boxGebucht");
    expect(roh.positionen[0]).not.toHaveProperty("box");
  });

  it("rechnet `offen` je Artikel mit der Kiste — ein Fach zu viel, ein anderes leer", async () => {
    t.db.insert(sollPositionen).values([
      { id: "sp-1b", fahrzeugId: "fz-1", fachLabel: "Fach 3", sort: 3, artikelId: "art-1",
        soll: 4, entfernt: false },
    ]).run();
    const r = await checkAbschluss({
      fahrzeugId: "fz-1", ...leer,
      positionen: [
        { sollPositionId: "sp-1", ist: 8, nachfuellMenge: 0, boxMenge: 3 },
        { sollPositionId: "sp-1b", ist: 0, nachfuellMenge: 0 },
      ],
    }, t.db);

    // Soll 9, gezaehlt 8, 3 in die Kiste: am Fahrzeug fehlen 4.
    expect(r.ok && r.wert.offen).toBe(4);
  });

  it("weist ab und bucht nichts, wenn die Kiste stillgelegt ist", async () => {
    t.db.update(lagerorte).set({ aktiv: false }).where(eq(lagerorte.id, ENTNAHMEBOX_ID)).run();
    const r = await checkAbschluss({
      fahrzeugId: "fz-1", ...leer,
      positionen: [{ sollPositionId: "sp-1", ist: 8, nachfuellMenge: 0, boxMenge: 3 }],
    }, t.db);

    expect(r.ok).toBe(false);
    expect(!r.ok && r.grund).toBe("eingabe");
    expect(t.db.select().from(checks).all()).toHaveLength(0);
    expect(bestandAn("fz-1")).toBe(0);
  });
});

describe("IDA-448 — Verfall und Tausch der O2-Flasche", () => {
  it("ein Tausch ohne Verfall ist eine `eingabe` und schreibt nichts", async () => {
    const r = await checkAbschluss({
      fahrzeugId: "fz-1", ...leer, flaschen: [{ flascheId: "o-1", druckBar: 200, getauscht: true }],
    }, t.db);
    expect(!r.ok && r.grund).toBe("eingabe");
    expect(t.db.select().from(o2Messungen).all()).toHaveLength(0);
    expect(t.db.select().from(checks).all()).toHaveLength(0);
  });

  it("ein Tausch schreibt den neuen Verfall und zählt ihn", async () => {
    t.db.update(o2Flaschen).set({ verfall: "2026-01" }).where(eq(o2Flaschen.id, "o-1")).run();
    const r = await checkAbschluss({
      fahrzeugId: "fz-1", ...leer,
      flaschen: [{ flascheId: "o-1", druckBar: 200, getauscht: true, verfall: "2031-04" }],
    }, t.db);
    expect(r.ok && r.wert.flaschenGetauscht).toBe(1);
    expect(r.ok && r.wert.flaschenAbgelaufen).toBe(0);
    expect(t.db.select().from(o2Flaschen).where(eq(o2Flaschen.id, "o-1")).get()?.verfall).toBe("2031-04");
    expect(t.db.select().from(maengel).all()).toHaveLength(0);
  });

  it("abgelaufen und nicht getauscht: ein Mangel, und die Mängelliste wird neu gerendert", async () => {
    t.db.update(o2Flaschen).set({ verfall: "2020-01" }).where(eq(o2Flaschen.id, "o-1")).run();
    const r = await checkAbschluss({
      fahrzeugId: "fz-1", ...leer, flaschen: [{ flascheId: "o-1", druckBar: 190 }],
    }, t.db);
    expect(r.ok && r.wert.flaschenAbgelaufen).toBe(1);
    const m = t.db.select().from(maengel).all();
    expect(m).toHaveLength(1);
    expect(m[0].punkte).toEqual(["Sauerstoffflasche abgelaufen"]);
    expect(m[0].lagerortId).toBe("fz-1");
    expect(revalidiert).toContain("/m/lagerbuch/verwaltung/maengel");
  });
});
