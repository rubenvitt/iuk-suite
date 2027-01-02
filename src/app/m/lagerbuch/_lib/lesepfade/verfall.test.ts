import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { migrierteTestDb, type TestDb } from "../../_db/testdb";
import { artikel, buchungen, chargen, lagerorte, lagerortVerfall, newId } from "../../_db/schema";
import { verfallListe, verfallSeitenListe, lagerortVerfallListe, verfallFuerLagerort } from "./verfall";
import { BUNDLAGER_ID, HANDLAGER_ID } from "../konstanten";
import { ZAEHLORT_WURZEL_LABEL } from "../inventurOrt";

/**
 * DIE VERFALLSSCHWELLEN WERDEN AUSDRUECKLICH GEPINNT.
 *
 * Der Pfad ruft `verfallSchwellen()` ohne Argument, liest also `process.env` —
 * und dieser Test behauptet konkrete Ampelwerte. Ein Entwickler mit
 * `LAGERBUCH_VERFALL_ROT_TAGE=7` in seiner Shell bekaeme sonst eine rote Datei
 * mit einer Meldung, die nichts erklaert. Teil 2 hat die Regel in
 * `grenzen.test.ts` aufgeschrieben: „Der Test darf nicht davon abhaengen, was in
 * der Entwicklerumgebung zufaellig gesetzt ist."
 *
 * `vi.stubEnv`/`vi.unstubAllEnvs` ist das etablierte Muster des Repos fuer genau
 * diesen Fall (`core/bootstrap.test.ts`, `devLogin.test.ts`) — `process.env.X = …`
 * scheitert an Nexts `readonly`-Augmentierung.
 *
 * ⚠️ NICHT „vereinfachen". Ohne den Pin ist die Datei rennabhaengig gruen.
 */
function pinneSchwellen(): void {
  vi.stubEnv("LAGERBUCH_VERFALL_ROT_TAGE", "31");
  vi.stubEnv("LAGERBUCH_VERFALL_GELB_TAGE", "56");
}

const NOW = new Date("2026-06-15T10:00:00Z");
let t: TestDb;

beforeEach(() => {
  pinneSchwellen();
  t = migrierteTestDb("lagerbuch-lp-verfall-");
  t.db.insert(lagerorte).values([
    { id: "rtw-1", name: "RTW 1", typ: "fahrzeug", kennung: "MS-1", aktiv: true },
    { id: "rtw-2", name: "ELW", typ: "fahrzeug", kennung: "MS-2", aktiv: true },
    // ⚠️ NAME BEWUSST AM ENDE DES ALPHABETS. Er traegt die FRUEHESTEN Verfaelle;
    // damit gewinnt er ueber das ZWEITkriterium (`verfall`) und verliert ueber
    // das dritte (`lagerortName`) — nur so ist das zweite Kriterium ueberhaupt
    // beobachtbar (I-9).
    { id: "rtw-3", name: "ZZZ Reserve", typ: "fahrzeug", kennung: "MS-3", aktiv: true },
  ]).run();
  t.db.insert(artikel).values([
    { id: "a1", name: "Verband", einheit: "Stk.", fach: "A1",
      mindestbestand: 0, aktiv: true, createdAt: NOW },
    { id: "a2", name: "NaCl", einheit: "Fl.", fach: "B2",
      mindestbestand: 0, aktiv: true, createdAt: NOW },
  ]).run();
  // Verfallsdaten gegen NOW=2026-06-15 UND die gepinnten Schwellen (31/56 Tage)
  // NACHGERECHNET (nicht aus dem Brief abgeschrieben — der Brief nannte hier
  // "2026-07"/"2026-08", was tatsaechlich gelb/gruen ergibt statt rot/gelb;
  // T45-Lehre: eine Ampel-Erwartung im Brief war rechnerisch falsch).
  //   "2026-06" → ~16 Tage bis Monatsende → rot   (<= 31)
  //   "2026-07" → ~47 Tage bis Monatsende → gelb  (> 31, <= 56)
  //   "2029-01" → weit in der Zukunft     → gruen (> 56)
  // EINFUEGEREIHENFOLGE ABSICHTLICH NICHT ALPHABETISCH/SOLL-REIHENFOLGE (T30/T46-Lehre):
  // `db.select().from(chargen).all()` liefert ohne ORDER BY die Einfuegereihenfolge
  // (SQLite-rowid) — faellt sie zufaellig mit der erwarteten Sortierung zusammen,
  // bliebe ein geloeschtes `.sort()` in `verfallListe` unbemerkt gruen.
  t.db.insert(chargen).values([
    { id: "c-gelb", artikelId: "a1", chargenNr: "GELB", verfall: "2026-07", createdAt: NOW },
    { id: "c-gruen", artikelId: "a1", chargenNr: "GRUEN", verfall: "2029-01", createdAt: NOW },
    { id: "c-pseudo", artikelId: "a2", chargenNr: "Korrektur", verfall: "2099-12", createdAt: NOW },
    { id: "c-alt", artikelId: "a1", chargenNr: "ALT", verfall: "2020-01", createdAt: NOW },
    { id: "c-nurfzg", artikelId: "a2", chargenNr: "FZG", verfall: "2020-01", createdAt: NOW },
    { id: "c-rot", artikelId: "a1", chargenNr: "ROT", verfall: "2026-06", createdAt: NOW },
  ]).run();
  const b = (artikelId: string, chargeId: string, lagerortId: string, menge: number) => ({
    id: newId(), ts: NOW, typ: "zugang" as const, artikelId, chargeId, lagerortId, menge,
    quelleTyp: "system" as const, quelleId: "t", referenz: null, kommentar: null,
  });
  t.db.insert(buchungen).values([
    b("a1", "c-alt", HANDLAGER_ID, 3),
    b("a1", "c-rot", HANDLAGER_ID, 5),
    b("a1", "c-gelb", HANDLAGER_ID, 2),
    b("a1", "c-gruen", HANDLAGER_ID, 9),
    b("a2", "c-nurfzg", "rtw-1", 4),          // NUR im Fahrzeug
    b("a2", "c-pseudo", HANDLAGER_ID, 7),
  ]).run();
  /**
   * DIE VIER RAENGE VON `lagerortVerfallListe` — je Rang mindestens einer, und
   * die Einfuegereihenfolge steht GEGEN die Sollreihenfolge (T30/T46-Lehre).
   *
   * Vorher kannte die Fixture nur Rang 1 (zweimal rot, beide "2026-06") und
   * Rang 3 (gruen); getragen wurde ausschliesslich das DRITTE Kriterium
   * (`lagerortName`).
   *
   *   rtw-3/a2 "2020-01" → abgelaufen, Rang 0, Name „ZZZ Reserve"
   *   rtw-2/a2 "2021-05" → abgelaufen, Rang 0, Name „ELW"
   *   rtw-1/a1 "2026-06" → rot,        Rang 1, Name „RTW 1"
   *   rtw-2/a1 "2026-06" → rot,        Rang 1, Name „ELW"
   *   rtw-3/a1 "2026-07" → gelb,       Rang 2
   *   rtw-1/a2 "2029-01" → gruen,      Rang 3
   *
   * Die beiden Rang-0-Zeilen sind der Fall, der das ZWEITE Kriterium isoliert:
   * „ZZZ Reserve" gewinnt nur ueber den frueheren Verfall und verliert ueber den
   * Namen.
   */
  t.db.insert(lagerortVerfall).values([
    { id: newId(), lagerortId: "rtw-1", artikelId: "a2", verfall: "2029-01",
      erfasstAt: NOW, quelleTyp: "oidc", quelleId: "sub-1" },
    { id: newId(), lagerortId: "rtw-1", artikelId: "a1", verfall: "2026-06",
      erfasstAt: NOW, quelleTyp: "token", quelleId: "111-111" },
    { id: newId(), lagerortId: "rtw-3", artikelId: "a1", verfall: "2026-07",
      erfasstAt: NOW, quelleTyp: "token", quelleId: "111-111" },
    { id: newId(), lagerortId: "rtw-2", artikelId: "a1", verfall: "2026-06",
      erfasstAt: NOW, quelleTyp: "token", quelleId: "111-111" },
    { id: newId(), lagerortId: "rtw-2", artikelId: "a2", verfall: "2021-05",
      erfasstAt: NOW, quelleTyp: "token", quelleId: "111-111" },
    { id: newId(), lagerortId: "rtw-3", artikelId: "a2", verfall: "2020-01",
      erfasstAt: NOW, quelleTyp: "token", quelleId: "111-111" },
  ]).run();
});
afterEach(() => {
  t.schliessen();
  vi.unstubAllEnvs();
});

describe("verfallListe — Handlager-Rest, gruen ausgeblendet", () => {
  it("zeigt nur Chargen mit HANDLAGER-Rest > 0 und Ampel != gruen", () => {
    expect(verfallListe(t.db, NOW).map((e) => e.chargeId)).toEqual(["c-alt", "c-rot", "c-gelb"]);
  });

  it("laesst eine abgelaufene Charge WEG, die nur im Fahrzeug liegt", () => {
    /**
     * `queries.ts:192-194`: sonst erschiene sie hier, und der Aussondern-Knopf —
     * der ausschliesslich den HANDLAGER-Rest bucht — wuerde reproduzierbar
     * fehlschlagen.
     */
    expect(verfallListe(t.db, NOW).some((e) => e.chargeId === "c-nurfzg")).toBe(false);
  });

  it("laesst die Pseudo-Charge weg (2099-12 ist gruen)", () => {
    expect(verfallListe(t.db, NOW).some((e) => e.chargeId === "c-pseudo")).toBe(false);
  });

  it("sortiert in DREI Raengen: abgelaufen, rot, gelb — dann nach Verfall", () => {
    // Einfuegereihenfolge der Chargen (oben) weicht bewusst von dieser
    // Erwartung ab, damit ein geloeschtes `.sort()` NICHT zufaellig gruen bliebe.
    const l = verfallListe(t.db, NOW);
    expect(l.map((e) => e.chargeId)).toEqual(["c-alt", "c-rot", "c-gelb"]);
    expect(l[0].abgelaufen).toBe(true);
    expect(l[1].ampel).toBe("rot");
    expect(l[2].ampel).toBe("gelb");
  });

  it("traegt den Chip-Text und die Artikelangaben", () => {
    const e = verfallListe(t.db, NOW)[0];
    expect(e.text).toBe("abgelaufen 01/20");
    expect(e.artikelName).toBe("Verband");
    expect(e.einheit).toBe("Stk.");
    expect(e.fach).toBe("A1");
    expect(e.rest).toBe(3);
  });
});

/**
 * DRK-339 — DIE LIEGEPLAETZE. Bis hierher sagte die Arbeitsliste, WAS
 * abgelaufen ist, aber nicht, WO es liegt; wer eine Charge aus einem Schrank
 * holen wollte, schlug in der Artikelschublade nach.
 */
describe("verfallListe — die Liegeplaetze im Handlager (DRK-339)", () => {
  beforeEach(() => {
    t.db.insert(lagerorte).values([
      // ⚠️ `sortierung` GEGEN DIE ALPHABETISCHE REIHENFOLGE: „GF-Schrank" steht
      // vor „Schrank 1", kommt aber spaeter — nur so ist ueberhaupt zu sehen,
      // dass die Reihenfolge aus `handlagerOrte` stammt und nicht aus dem Namen.
      { id: "schrank-1", name: "Schrank 1", typ: "lager", kennung: null,
        aktiv: true, parentId: HANDLAGER_ID, sortierung: 10 },
      { id: "schrank-gf", name: "GF-Schrank", typ: "lager", kennung: null,
        zugangshinweis: "Schlüssel beim Gruppenführer",
        aktiv: true, parentId: HANDLAGER_ID, sortierung: 90 },
    ]).run();
  });

  const orteVon = (chargeId: string) =>
    verfallListe(t.db, NOW).find((e) => e.chargeId === chargeId)?.orte ?? [];

  const buchen = (chargeId: string, lagerortId: string, menge: number) =>
    t.db.insert(buchungen).values({
      id: newId(), ts: NOW, typ: "zugang", artikelId: "a1", chargeId, lagerortId,
      menge, quelleTyp: "system", quelleId: "t", referenz: null, kommentar: null,
    }).run();

  it("nennt die Wurzel „Handlager ohne Schrank“, nicht bloß „Handlager“ (IDA-380)", () => {
    /**
     * ⚠️ DER STAMMNAME WAERE HIER IRREFUEHREND. Die Karte heisst „Chargen im
     * Handlager"; ein Chip „Handlager: 3" daneben klaenge nach dem ganzen
     * Bereich statt nach „in keinem Schrank" — dieselbe Verwechslung, die
     * DRK-337 fuer die Zaehlauswahl bereits entschieden hat.
     */
    expect(orteVon("c-alt")).toEqual([
      { id: HANDLAGER_ID, name: "Handlager ohne Schrank", menge: 3, zugangshinweis: null },
    ]);
  });

  it("fuehrt eine Charge aus zwei Schraenken in der Reihenfolge von handlagerOrte", () => {
    buchen("c-alt", "schrank-gf", 6);
    buchen("c-alt", "schrank-1", 4);

    expect(orteVon("c-alt").map((o) => [o.id, o.menge])).toEqual([
      [HANDLAGER_ID, 3], ["schrank-1", 4], ["schrank-gf", 6],
    ]);
  });

  it("traegt den Zugangshinweis des Orts mit", () => {
    buchen("c-alt", "schrank-gf", 6);

    expect(orteVon("c-alt").at(-1)?.zugangshinweis).toBe("Schlüssel beim Gruppenführer");
  });

  it("laesst einen Ort ohne positiven Saldo weg — und `rest` zaehlt ihn nicht mit", () => {
    /**
     * ⚠️ DIE ZAHL UEBER DEM KNOPF IST DIE WIRKUNG DES KNOPFES. `aussondern`
     * schreibt ueber einen Ort mit Saldo <= 0 keine Buchung; zaehlte `rest`
     * ihn trotzdem mit, kuendigte die Zeile eine andere Menge an, als sie
     * bucht — still, und nur in diesem Datenzustand.
     */
    buchen("c-alt", "schrank-1", 5);
    buchen("c-alt", "schrank-1", -5);

    const eintrag = verfallListe(t.db, NOW).find((e) => e.chargeId === "c-alt");
    expect(eintrag?.orte.map((o) => o.id)).toEqual([HANDLAGER_ID]);
    expect(eintrag?.rest).toBe(3);
  });

  /**
   * DIE BESCHRIFTUNG IST EINDEUTIG, WEIL AN IHR EINE BUCHUNG HAENGT
   * (Codex-Befund zu PR #173).
   *
   * ⚠️ ZWEI SCHRAENKE DUERFEN HEUTE GLEICH HEISSEN, und ein Schrank namens
   * „Handlager ohne Schrank" kollidiert mit der Wurzel (`inventurOrt.ts` schreibt
   * genau diese Richtung aus). In der Ortswahl stuenden dann zwei optisch
   * identische Zeilen „nur Handlager ohne Schrank (4 Stk.)" — wer danebengreift,
   * bucht den falschen Ort leer, und die Zeile daneben verraet nicht, welcher
   * es war.
   */
  it("haengt die Kennung an, wenn ein Schrank wie die Wurzel heisst", () => {
    t.db.insert(lagerorte).values({
      id: "schrank-doppelt", name: ZAEHLORT_WURZEL_LABEL, typ: "lager", kennung: null,
      aktiv: true, parentId: HANDLAGER_ID, sortierung: 50,
    }).run();
    buchen("c-alt", "schrank-doppelt", 4);

    expect(orteVon("c-alt").map((o) => o.name)).toEqual([
      `${ZAEHLORT_WURZEL_LABEL} (${HANDLAGER_ID})`,
      `${ZAEHLORT_WURZEL_LABEL} (schrank-doppelt)`,
    ]);
  });

  it("laesst die Kennung weg, solange die Namen verschieden sind", () => {
    /** Die haessliche Kennung erscheint NUR in der Lage, die selbst schon ein
     *  Fehler ist — sonst traege jede Zeile technischen Ballast. */
    buchen("c-alt", "schrank-1", 4);

    expect(orteVon("c-alt").map((o) => o.name))
      .toEqual([ZAEHLORT_WURZEL_LABEL, "Schrank 1"]);
  });

  it("zeigt eine Charge, die AUSSCHLIESSLICH in einem Schrank liegt", () => {
    /**
     * Genau der Fall, den DRK-297 erstmals in diese Liste gebracht hat: vorher
     * summierte der Lesepfad nur die Wurzel, und eine Charge im GF-Schrank
     * fehlte hier ganz.
     */
    t.db.insert(chargen).values({
      id: "c-nur-gf", artikelId: "a1", chargenNr: "GF", verfall: "2020-01", createdAt: NOW,
    }).run();
    buchen("c-nur-gf", "schrank-gf", 7);

    expect(orteVon("c-nur-gf")).toEqual([
      { id: "schrank-gf", name: "GF-Schrank", menge: 7,
        zugangshinweis: "Schlüssel beim Gruppenführer" },
    ]);
  });
});

describe("lagerortVerfallListe — vier Raenge, drittes Kriterium Lagerortname", () => {
  it("zeigt per Vorgabe ALLE Meldungen, auch gruene", () => {
    expect(lagerortVerfallListe(t.db, {}, NOW)).toHaveLength(6);
  });

  it("nurWarnend blendet gruen aus", () => {
    expect(lagerortVerfallListe(t.db, { nurWarnend: true }, NOW)).toHaveLength(5);
  });

  it("filtert auf einen Lagerort", () => {
    expect(lagerortVerfallListe(t.db, { lagerortId: "rtw-2" }, NOW)).toHaveLength(2);
  });

  it("sortiert die VOLLE Liste ueber alle vier Raenge — ohne nurWarnend", () => {
    /**
     * Die einzige Reihenfolgezusicherung lief bisher ueber `nurWarnend`, wo beide
     * verbliebenen Zeilen gleichen Rang UND gleichen Verfall trugen — Rang 0 und
     * Rang 2 wurden nie befahren, das Zweitkriterium `verfall` nie erreicht.
     *
     * ⚠️ EHRLICHE GRENZE DIESES FALLES: der `rang`-Term ist gegen die
     * `verfall`-Zweitsortierung STRUKTURELL redundant und mit KEINER Fixture
     * einzeln beobachtbar. `rang` ist eine monoton nicht-fallende Funktion von
     * `verfall` (abgelaufen < rot < gelb < gruen sind aufsteigende
     * Verfallsfenster gegen dasselbe `now`), also liefert
     * `rang || verfall || name` fuer JEDE Eingabe dieselbe Ordnung wie
     * `verfall || name`. Der Term steht als Absicht und traegt, sobald die
     * Ampelzuordnung nicht mehr monoton ist; ein Test kann ihn nicht bewachen.
     * Was dieser Fall bewacht: dass alle vier Raenge in der richtigen Ordnung
     * herauskommen UND dass das zweite Kriterium wirklich greift.
     */
    const l = lagerortVerfallListe(t.db, {}, NOW);
    expect(l.map((z) => `${z.lagerortName}/${z.verfall}`)).toEqual([
      "ZZZ Reserve/2020-01",   // Rang 0, frueherer Verfall — gewinnt ueber `verfall`
      "ELW/2021-05",           // Rang 0, spaeterer Verfall — obwohl der Name vorn steht
      "ELW/2026-06",           // Rang 1, Namens-Tiebreaker
      "RTW 1/2026-06",         // Rang 1
      "ZZZ Reserve/2026-07",   // Rang 2 (gelb)
      "RTW 1/2029-01",         // Rang 3 (gruen)
    ]);
    expect(l.map((z) => z.ampel)).toEqual(["rot", "rot", "rot", "rot", "gelb", "gruen"]);
    expect(l.map((z) => z.abgelaufen)).toEqual([true, true, false, false, false, false]);
  });

  it("sortiert bei gleichem Rang und gleichem Verfall nach LAGERORTNAME", () => {
    // rtw-1 heisst „RTW 1", rtw-2 heisst „ELW" — alphabetisch steht ELW vorn.
    const l = lagerortVerfallListe(t.db, { nurWarnend: true }, NOW)
      .filter((z) => z.verfall === "2026-06");
    expect(l.map((z) => z.lagerortName)).toEqual(["ELW", "RTW 1"]);
  });

  it("traegt Kennung, Artikelangaben und erfasstAt", () => {
    const z = lagerortVerfallListe(t.db, { lagerortId: "rtw-1", nurWarnend: true }, NOW)[0];
    expect(z.lagerortKennung).toBe("MS-1");
    expect(z.artikelName).toBe("Verband");
    expect(z.erfasstAt.getTime()).toBe(NOW.getTime());
    expect(z.text).toBe("läuft 06/26 ab");
  });
});

describe("verfallFuerLagerort — je Artikel HOECHSTENS einer", () => {
  it("liefert eine Map, geschluesselt nach artikelId", () => {
    const m = verfallFuerLagerort(t.db, "rtw-1", NOW);
    expect([...m.keys()].sort()).toEqual(["a1", "a2"]);
    expect(m.get("a1")?.verfall).toBe("2026-06");
    expect(m.get("a1")?.ampel).toBe("rot");
    expect(m.get("a2")?.ampel).toBe("gruen");
  });

  it("liefert fuer einen Lagerort ohne Meldung eine LEERE Map", () => {
    expect(verfallFuerLagerort(t.db, "gibtsnicht", NOW).size).toBe(0);
  });

  /**
   * H11: `verfallFuerLagerort` nimmt `Leser`, nicht `DB`, WEIL `checkAbschluss`
   * (Teil 4) es NACH dem Schreiben INNERHALB derselben Transaktion ruft (§5.6.3).
   * Ohne diesen Test prueft nichts als der Typ, dass das auch tatsaechlich laeuft.
   */
  it("laeuft INNERHALB einer Transaktion (H11, §5.6.3)", () => {
    const m = t.db.transaction((tx) => verfallFuerLagerort(tx, "rtw-1", NOW));
    expect(m.get("a1")?.ampel).toBe("rot");
  });
});

/**
 * IDA-379 — DIE LISTE DER VERFALL-SEITE: `verfallListe` plus die abgelaufenen
 * Chargen, die nur noch draussen liegen, und an jeder Zeile die Orte draussen.
 *
 * Die Fixture kennt den Befund schon: `c-nurfzg` ist abgelaufen und liegt NUR
 * in „RTW 1". `verfallListe` laesst sie aus (Handlager-Bindung, Test oben);
 * auf der Seite fehlte sie damit ganz.
 */
describe("verfallSeitenListe — auch, was draussen liegt (IDA-379)", () => {
  const b = (artikelId: string, chargeId: string, lagerortId: string, menge: number) => ({
    id: newId(), ts: NOW, typ: "zugang" as const, artikelId, chargeId, lagerortId, menge,
    quelleTyp: "system" as const, quelleId: "t", referenz: null, kommentar: null,
  });

  it("fuehrt eine abgelaufene Charge ohne Handlager-Rest, mit Rest 0 und ihren Orten", () => {
    const e = verfallSeitenListe(t.db, NOW).find((x) => x.chargeId === "c-nurfzg");
    expect(e).toMatchObject({
      chargenNr: "FZG", artikelName: "NaCl", abgelaufen: true, rest: 0, orte: [],
      draussen: [{ id: "rtw-1", name: "RTW 1", menge: 4, typ: "fahrzeug" }],
    });
  });

  it("enthaelt jede Zeile von `verfallListe`, in derselben Dringlichkeit", () => {
    const seite = verfallSeitenListe(t.db, NOW).map((e) => e.chargeId);
    // Beide abgelaufen ("2020-01"): die Reihenfolge der Handlager-Liste bleibt.
    expect(seite).toEqual(["c-alt", "c-nurfzg", "c-rot", "c-gelb"]);
    expect(seite.filter((id) => id !== "c-nurfzg"))
      .toEqual(verfallListe(t.db, NOW).map((e) => e.chargeId));
  });

  it("nennt an einer Handlager-Charge die Orte draussen, sortiert, ohne Handlager-Orte", () => {
    t.db.insert(lagerorte).values({
      id: "schrank-1", name: "Schrank 1", typ: "lager", kennung: null,
      aktiv: true, parentId: HANDLAGER_ID, sortierung: 10,
    }).run();
    t.db.insert(buchungen).values([
      b("a1", "c-alt", "schrank-1", 2),
      b("a1", "c-alt", "rtw-3", 1),
      b("a1", "c-alt", "entnahmebox", 6),
      b("a1", "c-alt", "rtw-2", 5),
      b("a1", "c-alt", "rtw-2", -5),           // ausgeraeumt: kein Ort mehr
    ]).run();

    const e = verfallSeitenListe(t.db, NOW).find((x) => x.chargeId === "c-alt");
    expect(e?.orte.map((o) => o.id)).toEqual([HANDLAGER_ID, "schrank-1"]);
    expect(e?.rest).toBe(5);
    // `sortierung` (Default 0 bei allen) und dann der Name.
    expect(e?.draussen.map((o) => [o.name, o.menge, o.typ])).toEqual([
      ["Entnahmebox", 6, "lager"],
      ["ZZZ Reserve", 1, "fahrzeug"],
    ]);
  });

  it("laesst eine nur draussen liegende Charge weg, solange sie nicht abgelaufen ist", () => {
    t.db.insert(chargen).values({
      id: "c-rot-draussen", artikelId: "a1", chargenNr: "ROT-FZG", verfall: "2026-06", createdAt: NOW,
    }).run();
    t.db.insert(buchungen).values(b("a1", "c-rot-draussen", "rtw-1", 2)).run();

    expect(verfallSeitenListe(t.db, NOW).some((e) => e.chargeId === "c-rot-draussen")).toBe(false);
  });

  it("laesst eine draussen aufgebrauchte abgelaufene Charge weg", () => {
    t.db.insert(buchungen).values(b("a2", "c-nurfzg", "rtw-1", -4)).run();

    expect(verfallSeitenListe(t.db, NOW).some((e) => e.chargeId === "c-nurfzg")).toBe(false);
  });

  it("aendert `verfallListe` nicht: die Handlager-Liste kennt die Charge weiter nicht", () => {
    expect(verfallListe(t.db, NOW).some((e) => e.chargeId === "c-nurfzg")).toBe(false);
  });
});

describe("IDA-454 — Verfall je Lager", () => {
  const zugang = (chargeId: string, lagerortId: string, menge: number) => ({
    id: newId(), ts: NOW, typ: "zugang" as const, artikelId: "a1", chargeId, lagerortId, menge,
    quelleTyp: "system" as const, quelleId: "t", referenz: null, kommentar: null,
  });

  it("führt eine Bund-Charge nur in der Sicht des Bund-Lagers, mit dessen Rest", () => {
    t.db.insert(chargen).values(
      { id: "c-bund", artikelId: "a1", chargenNr: "BUND", verfall: "2020-02", createdAt: NOW },
    ).run();
    t.db.insert(buchungen).values([zugang("c-bund", BUNDLAGER_ID, 6), zugang("c-alt", BUNDLAGER_ID, 1)]).run();

    const bund = verfallSeitenListe(t.db, NOW, BUNDLAGER_ID);
    expect(bund.map((e) => [e.chargeId, e.rest])).toEqual([["c-alt", 1], ["c-bund", 6]]);
    // Der Handlager-Rest derselben Charge steht in der Bund-Sicht als „draussen".
    expect(bund[0]!.draussen.map((o) => o.id)).toEqual([HANDLAGER_ID]);
    // Keine „nur draussen"-Zeilen in der Bund-Sicht (die stehen beim Handlager).
    expect(bund.some((e) => e.chargeId === "c-nurfzg")).toBe(false);

    const hand = verfallSeitenListe(t.db, NOW);
    expect(hand.some((e) => e.chargeId === "c-bund")).toBe(false);
    expect(hand.find((e) => e.chargeId === "c-alt")?.rest).toBe(3);
  });
});
