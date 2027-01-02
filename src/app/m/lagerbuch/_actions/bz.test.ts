import { eq } from "drizzle-orm";
import { pruefFehler, SEITE_VERALTET } from "@/core/formular/fehler";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { migrierteTestDb, type TestDb } from "../_db/testdb";
import {
  bzGeraete,
  bzKontrollen,
  geraete,
  lagerorte,
} from "../_db/schema";
import { ENTNAHMEBOX_ID } from "../_lib/konstanten";

const {
  adminRiegel,
  bewertungOverride,
  protokoll,
  revalidiert,
} = vi.hoisted(() => ({
  adminRiegel: vi.fn<() => Promise<unknown>>(),
  bewertungOverride: {
    current: null as null | {
      level1ImBereich: boolean | null;
      level2ImBereich: boolean | null;
      bestanden: boolean;
    },
  },
  revalidiert: [] as string[],
  /** DRK-311, Reviewrunde 3 — die ausdruecklichen Protokollereignisse. */
  protokoll: [] as { action: string; objectType: string; objectRef?: string }[],
}));

// IDA-559: der Abgleich selbst hat eigene Tests (`wartung/_lib/lagerbuch.test.ts`).
const abgleich = vi.hoisted(() => vi.fn());
vi.mock("@/app/m/wartung/_lib/lagerbuchLauf", () => ({ lagerbuchAbgleichen: () => abgleich() }));

vi.mock("next/cache", () => ({
  revalidatePath: (pfad: string) => { revalidiert.push(pfad); },
}));

/**
 * ⚠️ NUR `auditEvent` WIRD ABGEFANGEN, der Rest bleibt echt. `withAuditContext`
 * und `auditActor` tragen den Akteur — waeren sie mitgefaelscht, pruefte der
 * Test seine eigene Attrappe. Und `auditEvent` schluckt seine Fehler
 * (`core/audit/server.ts`): ohne diesen Griff liefe ein fehlendes Ereignis
 * unbemerkt durch, denn geschrieben wird es in die AUDIT-Datenbank, nicht in
 * die Modul-Testdatenbank.
 */
vi.mock("@/core/audit/server", async (importOriginal) => {
  const echt = await importOriginal<typeof import("@/core/audit/server")>();
  return {
    ...echt,
    auditEvent: (ereignis: { action: string; objectType: string; objectRef?: string }) => {
      protokoll.push(ereignis);
    },
  };
});

vi.mock("../_lib/zugang", () => ({
  requireLagerbuchAdmin: () => adminRiegel(),
}));

vi.mock("../_db/client", () => ({
  getDb: () => { throw new Error("getDb() im Test - jeder Aufruf uebergibt t.db"); },
}));

vi.mock("../_lib/domain/bz", async (importOriginal) => {
  const echt = await importOriginal<typeof import("../_lib/domain/bz")>();
  return {
    ...echt,
    bewerteKontrolle: (
      eingabe: Parameters<typeof echt.bewerteKontrolle>[0],
    ) => bewertungOverride.current ?? echt.bewerteKontrolle(eingabe),
  };
});

import {
  beachtungSetzen,
  geraetSpeichern,
  geraetZuBarcode,
  kontrolleErfassen,
  kontrolleStornieren,
  setGeraetAktiv,
} from "./bz";

const JETZT = new Date("2026-08-07T10:00:00Z");
const VIEWER = {
  sub: "u-admin",
  groups: ["lagerbuch"],
  name: "A. Verwaltung",
  email: null,
};
const LISTENPFAD = "/m/lagerbuch/verwaltung/bz";
/** IDA-379: der Kompressen-Verfall ist Pflicht — jede gueltige Kontrolle traegt ihn. */
const KOMPRESSE = "2027-05";
const LAGERORT_FEHLER = "Diesen Standort gibt es nicht mehr, oder er ist stillgelegt. Wähl einen anderen.";
const REF_SNAPSHOT = "{\"streifenLot\":\"LOT-A\",\"level1Label\":\"L1\",\"level1Min\":40,\"level1Max\":60,\"level2Label\":\"L2\",\"level2Min\":250,\"level2Max\":350}";

let t: TestDb;

beforeEach(() => {
  abgleich.mockClear();
  revalidiert.length = 0;
  protokoll.length = 0;
  bewertungOverride.current = null;
  adminRiegel.mockResolvedValue(VIEWER);
  t = migrierteTestDb("lagerbuch-actions-bz-");
  t.db.insert(lagerorte).values([
    { id: "ort-aktiv", name: "Lager aktiv", typ: "lager", aktiv: true },
    { id: "ort-inaktiv", name: "Lager inaktiv", typ: "lager", aktiv: false },
  ]).run();
});

afterEach(() => {
  t.schliessen();
  vi.clearAllMocks();
});

function wertVon<T>(erg: { ok: boolean }): T {
  expect(erg.ok).toBe(true);
  return (erg as { ok: true; wert: T }).wert;
}

function fehlerVon(erg: { ok: boolean }) {
  return erg as {
    ok: false;
    fehler: string;
    feldFehler?: Record<string, string>;
  };
}

function bzZeilen() {
  return t.db.select().from(bzGeraete).all();
}

function kontrollZeilen() {
  return t.db.select().from(bzKontrollen).all();
}

/**
 * ⚠️ DIE ERFASSUNGSSEITE GEHOERT DAZU (Reviewrunde 3). `/bz/<id>/kontrolle`
 * liest die Geraetezeile — Referenzbereiche UND den Merker, ob schon ein
 * Beachtungshinweis steht. Ohne sie bleibt das Formular nach „Beachtung: ja"
 * auf dem alten Stand und behauptet weiter, es gebe keinen Hinweis.
 */
function erwartetePfade(id: string) {
  return [LISTENPFAD, `${LISTENPFAD}/${id}`, `${LISTENPFAD}/${id}/kontrolle`];
}

function sqliteAenderungen() {
  return (t.sqlite.prepare("SELECT total_changes() AS anzahl").get() as {
    anzahl: number;
  }).anzahl;
}

async function geraetMitBereichen(): Promise<string> {
  const erg = await geraetSpeichern({
    name: "Accu-Chek",
    barcode: "BZ-1",
    lagerortId: "ort-aktiv",
    streifenLot: "LOT-A",
    level1Label: "L1",
    level1Min: 40,
    level1Max: 60,
    level2Label: "L2",
    level2Min: 250,
    level2Max: 350,
  }, t.db);
  return wertVon<{ id: string }>(erg).id;
}

async function geraetOhneBereiche(): Promise<string> {
  const erg = await geraetSpeichern({
    name: "Ohne Bereiche",
    lagerortId: "ort-aktiv",
  }, t.db);
  return wertVon<{ id: string }>(erg).id;
}

describe("Bauform und Riegel", () => {
  it("exportiert genau die sechs bewachten Actions", async () => {
    const mod = await import("./bz");

    expect(Object.keys(mod).sort()).toEqual([
      "beachtungSetzen",
      "geraetSpeichern",
      "geraetZuBarcode",
      "kontrolleErfassen",
      "kontrolleStornieren",
      "setGeraetAktiv",
    ]);
  });

  it.each([
    ["geraetSpeichern", () => geraetSpeichern({}, t.db)],
    ["setGeraetAktiv", () => setGeraetAktiv({}, t.db)],
    ["geraetZuBarcode", () => geraetZuBarcode("BZ-1", t.db)],
    ["kontrolleErfassen", () => kontrolleErfassen({}, t.db)],
    ["beachtungSetzen", () => beachtungSetzen({}, t.db)],
    ["kontrolleStornieren", () => kontrolleStornieren({}, t.db)],
  ])("%s ruft den Admin-Riegel vor Validierung oder Datenzugriff auf", async (_name, aufruf) => {
    const riegelFehler = new Error("Riegel vor Eingabe und DB");
    adminRiegel.mockRejectedValueOnce(riegelFehler);

    await expect(aufruf()).rejects.toBe(riegelFehler);

    expect(bzZeilen()).toEqual([]);
    expect(kontrollZeilen()).toEqual([]);
    expect(revalidiert).toEqual([]);
  });
});

describe("geraetSpeichern", () => {
  it("legt alle Felder byte-exakt an, trimmt Text und revalidiert Liste vor Detail", async () => {
    const erg = await geraetSpeichern({
      name: "  Accu-Chek  ",
      barcode: "  bz-klein  ",
      lagerortId: "ort-aktiv",
      streifenLot: "  LOT-A  ",
      level1Label: "  L1  ",
      level1Min: "40",
      level1Max: 60,
      level2Label: "  L2  ",
      level2Min: 250,
      level2Max: "350",
    }, t.db);
    const id = wertVon<{ id: string }>(erg).id;
    expect(abgleich).toHaveBeenCalledOnce();

    expect(t.db.select().from(bzGeraete).where(eq(bzGeraete.id, id)).get())
      .toMatchObject({
        id,
        name: "Accu-Chek",
        barcode: "bz-klein",
        lagerortId: "ort-aktiv",
        streifenLot: "LOT-A",
        level1Label: "L1",
        level1Min: 40,
        level1Max: 60,
        level2Label: "L2",
        level2Min: 250,
        level2Max: 350,
        aktiv: true,
      });
    expect(revalidiert).toEqual(erwartetePfade(id));
  });

  it("aktualisiert dieselbe Zeile und leert jedes ausgelassene optionale Feld", async () => {
    const id = await geraetMitBereichen();
    const createdAt = t.db.select().from(bzGeraete)
      .where(eq(bzGeraete.id, id)).get()!.createdAt;
    await setGeraetAktiv({ id, aktiv: false }, t.db);
    revalidiert.length = 0;

    const erg = await geraetSpeichern({
      id,
      name: "Accu-Chek ohne Referenzen",
      lagerortId: "ort-aktiv",
    }, t.db);

    expect(wertVon<{ id: string }>(erg).id).toBe(id);
    expect(bzZeilen()).toHaveLength(1);
    expect(t.db.select().from(bzGeraete).where(eq(bzGeraete.id, id)).get())
      .toEqual({
        id,
        name: "Accu-Chek ohne Referenzen",
        fachLabel: null,
        barcode: null,
        lagerortId: "ort-aktiv",
        streifenLot: null,
        level1Label: null,
        level1Min: null,
        level1Max: null,
        level2Label: null,
        level2Min: null,
        level2Max: null,
        aktiv: false,
        createdAt,
        // DRK-311: `geraetSpeichern` fasst die Beachtung NICHT an — sie hat
        // ihre eigene Action. Stuenden die beiden Spalten in `felder`, loeschte
        // jedes Speichern der Referenzbereiche still den Hinweis.
        beachtungHinweis: null,
        beachtungSeit: null,
        hiorgId: null,
      });
    expect(revalidiert).toEqual(erwartetePfade(id));
  });

  it("IDA-541: nimmt die HiOrg-ID in jeder Form, lässt sie ohne Angabe stehen und leert sie auf Wunsch", async () => {
    const stamm = { name: "Accu-Chek", lagerortId: "ort-aktiv" };
    const { id } = wertVon<{ id: string }>(await geraetSpeichern({ ...stamm, hiorgId: " 123K12345 " }, t.db));
    const nummer = () => bzZeilen()[0].hiorgId;
    expect(nummer()).toBe("123K12345");
    await geraetSpeichern({ id, ...stamm }, t.db);
    expect(nummer()).toBe("123K12345");
    await geraetSpeichern({ id, ...stamm, hiorgId: "" }, t.db);
    expect(nummer()).toBeNull();
  });

  it.each(["ort-fehlt", "ort-inaktiv"])(
    "lehnt den fehlenden oder inaktiven Lagerort %s mit dem festen Fehler ab",
    async (lagerortId) => {
      const erg = await geraetSpeichern({
        name: "Accu-Chek",
        lagerortId,
      }, t.db);

      expect(erg).toEqual(pruefFehler({ lagerortId: LAGERORT_FEHLER }));
      expect(bzZeilen()).toEqual([]);
      expect(revalidiert).toEqual([]);
    },
  );

  /*
   * ⚠️ DIE ENTNAHMEBOX IST EIN AKTIVER LAGERORT — DIE PROBE DARUEBER REICHT
   * ALSO NICHT (DRK-314, Codex-Review zu PR #175). Der Test belegt beides in
   * einem Zug: dass die Zeile aus der Migration da UND aktiv ist, und dass die
   * Action sie trotzdem abweist. Ohne die erste Haelfte pruefte er die falsche
   * Ursache und bliebe gruen, wenn der eigene Riegel wieder verschwaende.
   */
  it("lehnt die Entnahmebox ab, obwohl sie ein aktiver Lagerort ist", async () => {
    const box = t.db.select().from(lagerorte)
      .where(eq(lagerorte.id, ENTNAHMEBOX_ID)).get();
    expect(box?.aktiv, "Vorbedingung: die Box steht aus der Migration da und ist aktiv").toBe(true);

    const erg = await geraetSpeichern({
      name: "Accu-Chek",
      lagerortId: ENTNAHMEBOX_ID,
    }, t.db);

    expect(erg).toEqual(pruefFehler({ lagerortId: LAGERORT_FEHLER }));
    expect(bzZeilen()).toEqual([]);
    expect(revalidiert).toEqual([]);
  });

  it("lehnt eine unbekannte Bearbeitungs-ID vor Lagerort- und Barcode-Pruefung ab", async () => {
    t.db.insert(geraete).values({
      id: "generic-1",
      typ: "objekt",
      name: "Generisch",
      barcode: "DOPPELT",
      lagerortId: "ort-aktiv",
      aktiv: true,
      createdAt: JETZT,
    }).run();

    const ohneLagerort = await geraetSpeichern({
      id: "bz-fehlt",
      name: "Unbekannt",
      lagerortId: "ort-fehlt",
      barcode: "frei",
    }, t.db);
    const mitKollision = await geraetSpeichern({
      id: "bz-fehlt",
      name: "Unbekannt",
      lagerortId: "ort-aktiv",
      barcode: "DOPPELT",
    }, t.db);

    expect(ohneLagerort).toEqual({ ok: false, fehler: "Dieses BZ-Gerät gibt es nicht mehr. Lade die Seite neu." });
    expect(mitKollision).toEqual({ ok: false, fehler: "Dieses BZ-Gerät gibt es nicht mehr. Lade die Seite neu." });
    expect(bzZeilen()).toEqual([]);
    expect(t.db.select().from(geraete).all()).toHaveLength(1);
    expect(revalidiert).toEqual([]);
  });

  it("blockiert einen Barcode aus der generischen Geraetetabelle mit festem Feldfehler", async () => {
    t.db.insert(geraete).values({
      id: "generic-1",
      typ: "objekt",
      name: "Generisch",
      barcode: "DOPPELT",
      lagerortId: "ort-aktiv",
      aktiv: true,
      createdAt: JETZT,
    }).run();

    const erg = await geraetSpeichern({
      name: "BZ",
      lagerortId: "ort-aktiv",
      barcode: "DOPPELT",
    }, t.db);

    expect(erg).toEqual({
      ok: false,
      fehler: "Diesen Barcode hat schon ein anderes Gerät.",
      feldFehler: { barcode: "Diesen Barcode hat schon ein anderes Gerät." },
    });
    expect(bzZeilen()).toEqual([]);
    expect(revalidiert).toEqual([]);
  });

  it("nimmt beim Bearbeiten genau die eigene BZ-Zeile vom Barcode-Riegel aus", async () => {
    const erstellt = await geraetSpeichern({
      name: "BZ",
      lagerortId: "ort-aktiv",
      barcode: "Eigen-1",
    }, t.db);
    const id = wertVon<{ id: string }>(erstellt).id;
    revalidiert.length = 0;

    const erg = await geraetSpeichern({
      id,
      name: "BZ neu",
      lagerortId: "ort-aktiv",
      barcode: "Eigen-1",
    }, t.db);

    expect(wertVon<{ id: string }>(erg).id).toBe(id);
    expect(bzZeilen()).toHaveLength(1);
    expect(bzZeilen()[0]).toMatchObject({ id, name: "BZ neu", barcode: "Eigen-1" });
    expect(revalidiert).toEqual(erwartetePfade(id));
  });

  it("gibt bei einem Infrastrukturfehler nur den festen Speicherfehler zurueck", async () => {
    t.sqlite.exec(`
      CREATE TRIGGER bz_geraete_insert_defekt
      BEFORE INSERT ON bz_geraete
      BEGIN
        SELECT RAISE(ABORT, 'BZ_SQL_GEHEIMNIS');
      END;
    `);

    const erg = await geraetSpeichern({
      name: "BZ",
      lagerortId: "ort-aktiv",
    }, t.db);

    expect(erg).toEqual({ ok: false, fehler: "Das BZ-Gerät konnte nicht gespeichert werden. Versuch es bitte noch einmal." });
    expect(fehlerVon(erg).fehler).not.toContain("BZ_SQL_GEHEIMNIS");
    expect(bzZeilen()).toEqual([]);
    expect(revalidiert).toEqual([]);
  });
});

describe("setGeraetAktiv", () => {
  it("lehnt eine ungueltige Eingabe ohne Schreiben oder Revalidierung ab", async () => {
    const erg = await setGeraetAktiv({ id: "", aktiv: "nein" }, t.db);

    expect(erg).toEqual({ ok: false, fehler: SEITE_VERALTET });
    expect(bzZeilen()).toEqual([]);
    expect(revalidiert).toEqual([]);
  });

  it("schaltet nur aktiv und revalidiert Liste vor Detail", async () => {
    const id = await geraetOhneBereiche();
    const vorher = t.db.select().from(bzGeraete).where(eq(bzGeraete.id, id)).get()!;
    revalidiert.length = 0;

    abgleich.mockClear();
    const erg = await setGeraetAktiv({ id, aktiv: false }, t.db);

    expect(erg).toEqual({ ok: true });
    expect(abgleich).toHaveBeenCalledOnce();
    expect(t.db.select().from(bzGeraete).where(eq(bzGeraete.id, id)).get())
      .toEqual({ ...vorher, aktiv: false });
    expect(revalidiert).toEqual(erwartetePfade(id));
  });

  it("lehnt eine unbekannte ID mit festem Fehler ohne Aenderung oder Revalidierung ab", async () => {
    await geraetOhneBereiche();
    revalidiert.length = 0;
    const vorher = bzZeilen();

    const erg = await setGeraetAktiv({ id: "bz-fehlt", aktiv: false }, t.db);

    expect(erg).toEqual({ ok: false, fehler: "Dieses BZ-Gerät gibt es nicht mehr. Lade die Seite neu." });
    expect(bzZeilen()).toEqual(vorher);
    expect(revalidiert).toEqual([]);
  });

  it("gibt bei einem Infrastrukturfehler nur den festen Statusfehler zurueck", async () => {
    const id = await geraetOhneBereiche();
    revalidiert.length = 0;
    t.sqlite.exec(`
      CREATE TRIGGER bz_geraete_update_defekt
      BEFORE UPDATE ON bz_geraete
      BEGIN
        SELECT RAISE(ABORT, 'STATUS_GEHEIMNIS');
      END;
    `);

    const erg = await setGeraetAktiv({ id, aktiv: false }, t.db);

    expect(erg).toEqual({
      ok: false,
      fehler: "Der Status des BZ-Geräts konnte nicht geändert werden. Versuch es bitte noch einmal.",
    });
    expect(fehlerVon(erg).fehler).not.toContain("STATUS_GEHEIMNIS");
    expect(t.db.select().from(bzGeraete).where(eq(bzGeraete.id, id)).get()?.aktiv)
      .toBe(true);
    expect(revalidiert).toEqual([]);
  });
});

describe("geraetZuBarcode", () => {
  it("findet raw und /g/-Deep-Links byte-exakt, bleibt bei kaputtem Prozent total und read-only", async () => {
    const klein = wertVon<{ id: string }>(await geraetSpeichern({
      name: "klein",
      lagerortId: "ort-aktiv",
      barcode: "bz-klein",
    }, t.db)).id;
    const prozent = wertVon<{ id: string }>(await geraetSpeichern({
      name: "prozent",
      lagerortId: "ort-aktiv",
      barcode: "BZ%ZZ",
    }, t.db)).id;
    revalidiert.length = 0;
    const aenderungenVorher = sqliteAenderungen();

    expect(wertVon<{ id: string } | null>(await geraetZuBarcode("  bz-klein  ", t.db)))
      .toEqual({ id: klein });
    expect(wertVon<{ id: string } | null>(
      await geraetZuBarcode("https://lagerbuch.example/g/bz-klein?quelle=qr", t.db),
    )).toEqual({ id: klein });
    expect(wertVon<{ id: string } | null>(await geraetZuBarcode("BZ-KLEIN", t.db)))
      .toBeNull();
    await expect(geraetZuBarcode("https://lagerbuch.example/g/BZ%ZZ", t.db))
      .resolves.toEqual({ ok: true, wert: { id: prozent } });
    expect(wertVon<{ id: string } | null>(await geraetZuBarcode("unbekannt", t.db)))
      .toBeNull();

    expect(sqliteAenderungen()).toBe(aenderungenVorher);
    expect(revalidiert).toEqual([]);
  });

  it("gibt bei einem Infrastrukturfehler nur den festen Suchfehler zurueck", async () => {
    t.sqlite.exec("DROP TABLE bz_geraete");

    const erg = await geraetZuBarcode("BZ-1", t.db);

    expect(erg).toEqual({ ok: false, fehler: "Das BZ-Gerät konnte nicht gesucht werden. Versuch es bitte noch einmal." });
    expect(fehlerVon(erg).fehler).not.toMatch(/no such table|sqlite/i);
    expect(revalidiert).toEqual([]);
  });
});

describe("kontrolleErfassen", () => {
  it("schreibt Grenzurteile, Quelle und den exakten siebenfeldrigen Roh-Snapshot", async () => {
    const geraetId = await geraetMitBereichen();
    revalidiert.length = 0;

    const erg = await kontrolleErfassen({
      geraetId,
      level1Wert: 40,
      level2Wert: 350,
      kompresseVerfall: "2027-05",
      sticks: 25,
      lanzetten: 10,
      batterieGewechselt: true,
      kommentar: "  in Ordnung  ",
    }, t.db);
    const wert = wertVon<{ id: string; bestanden: boolean }>(erg);
    const kontrolle = t.db.select().from(bzKontrollen)
      .where(eq(bzKontrollen.id, wert.id)).get()!;

    expect(wert.bestanden).toBe(true);
    expect(kontrolle).toMatchObject({
      geraetId,
      quelleTyp: "oidc",
      quelleId: "u-admin",
      level1Wert: 40,
      level1ImBereich: true,
      level2Wert: 350,
      level2ImBereich: true,
      kompresseVerfall: "2027-05",
      sticks: 25,
      lanzetten: 10,
      batterieGewechselt: true,
      kommentar: "in Ordnung",
      bestanden: true,
      refSnapshot: REF_SNAPSHOT,
    });
    expect(kontrolle.refSnapshot).toBe(REF_SNAPSHOT);
    expect(revalidiert).toEqual(erwartetePfade(geraetId));
  });

  it("uebernimmt die Bewertung aus bewerteKontrolle statt Grenzen nachzubauen", async () => {
    const geraetId = await geraetMitBereichen();
    revalidiert.length = 0;
    bewertungOverride.current = {
      level1ImBereich: false,
      level2ImBereich: true,
      bestanden: true,
    };

    const erg = await kontrolleErfassen({
      geraetId,
      level1Wert: 999,
      level2Wert: 1,
      kompresseVerfall: KOMPRESSE,
    }, t.db);
    const wert = wertVon<{ id: string; bestanden: boolean }>(erg);

    expect(wert.bestanden).toBe(true);
    expect(t.db.select().from(bzKontrollen).where(eq(bzKontrollen.id, wert.id)).get())
      .toMatchObject({
        level1ImBereich: false,
        level2ImBereich: true,
        bestanden: true,
      });
  });

  it("laesst spaetere Referenz-Aenderungen den alten Roh-Snapshot nicht umschreiben", async () => {
    const geraetId = await geraetMitBereichen();
    const kontrolle = wertVon<{ id: string; bestanden: boolean }>(
      await kontrolleErfassen({
        geraetId,
        level1Wert: 50,
        level2Wert: 300,
        kompresseVerfall: KOMPRESSE,
      }, t.db),
    );
    const vorher = t.db.select().from(bzKontrollen)
      .where(eq(bzKontrollen.id, kontrolle.id)).get()!.refSnapshot;

    await geraetSpeichern({
      id: geraetId,
      name: "Accu-Chek neu",
      barcode: "BZ-1",
      lagerortId: "ort-aktiv",
      streifenLot: "LOT-B",
      level1Label: "L1 neu",
      level1Min: 100,
      level1Max: 200,
      level2Label: "L2 neu",
      level2Min: 500,
      level2Max: 600,
    }, t.db);

    expect(vorher).toBe(REF_SNAPSHOT);
    expect(t.db.select().from(bzKontrollen)
      .where(eq(bzKontrollen.id, kontrolle.id)).get()!.refSnapshot)
      .toBe(REF_SNAPSHOT);
  });

  /**
   * IDA-379 — EIN LEER ABGESCHICKTES FORMULAR WIRD NICHT MEHR GESPEICHERT. Vorher
   * entstand daraus eine append-only Zeile „NICHT bestanden", die die Frist um
   * einen Monat schob und sich nicht mehr entfernen liess.
   */
  it("weist eine komplett leere Kontrolle mit Feldfehlern ab, ohne zu schreiben", async () => {
    const geraetId = await geraetOhneBereiche();
    revalidiert.length = 0;

    const erg = await kontrolleErfassen({ geraetId }, t.db);

    expect(fehlerVon(erg)).toEqual({
      ok: false,
      fehler: "Bitte mindestens einen Messwert eingeben. Der Verfall der Kompressen fehlt.",
      feldFehler: {
        level1Wert: "Bitte mindestens einen Messwert eingeben.",
        kompresseVerfall: "Der Verfall der Kompressen fehlt.",
      },
    });
    expect(kontrollZeilen()).toEqual([]);
    expect(revalidiert).toEqual([]);
  });

  it("nimmt ein geleertes Feld (null) als fehlend, nicht als 0", async () => {
    const geraetId = await geraetMitBereichen();
    revalidiert.length = 0;

    const erg = await kontrolleErfassen({
      geraetId,
      level1Wert: 50,
      level2Wert: null,
      kompresseVerfall: KOMPRESSE,
    } as unknown as Parameters<typeof kontrolleErfassen>[0], t.db);

    expect(fehlerVon(erg).feldFehler).toEqual({ level2Wert: "Bitte den Messwert eingeben." });
    expect(kontrollZeilen()).toEqual([]);
  });

  it("verlangt jedes konfigurierte Level und schreibt ohne es nichts", async () => {
    const geraetId = await geraetMitBereichen();
    revalidiert.length = 0;

    const erg = await kontrolleErfassen({
      geraetId,
      level1Wert: 50,
      kompresseVerfall: KOMPRESSE,
    }, t.db);

    expect(fehlerVon(erg).feldFehler).toEqual({ level2Wert: "Bitte den Messwert eingeben." });
    expect(kontrollZeilen()).toEqual([]);
    expect(revalidiert).toEqual([]);
  });

  it("nimmt bei einem Geraet ohne Bereiche EINEN Messwert und laesst Sticks/Lanzetten bei 0", async () => {
    const geraetId = await geraetOhneBereiche();

    const wert = wertVon<{ id: string; bestanden: boolean }>(
      await kontrolleErfassen({ geraetId, level2Wert: 120, kompresseVerfall: KOMPRESSE }, t.db),
    );

    expect(wert.bestanden).toBe(true);
    expect(kontrollZeilen()[0]).toMatchObject({ level1Wert: null, level2Wert: 120, sticks: 0, lanzetten: 0 });
  });

  it("speichert eine vollstaendige Kontrolle ausserhalb des Bereichs als nicht bestanden", async () => {
    const geraetId = await geraetMitBereichen();

    const wert = wertVon<{ id: string; bestanden: boolean }>(
      await kontrolleErfassen({ geraetId, level1Wert: 99, level2Wert: 300, kompresseVerfall: KOMPRESSE }, t.db),
    );

    expect(wert.bestanden).toBe(false);
    expect(kontrollZeilen()[0]).toMatchObject({ level1ImBereich: false, level2ImBereich: true });
  });

  it("lehnt ein unbekanntes Geraet ohne Schreiben oder Revalidierung ab", async () => {
    const erg = await kontrolleErfassen({
      geraetId: "gibts-nicht",
      level1Wert: 50,
    }, t.db);

    expect(erg).toEqual({ ok: false, fehler: "Dieses Gerät gibt es nicht mehr. Lade die Seite neu." });
    expect(kontrollZeilen()).toEqual([]);
    expect(revalidiert).toEqual([]);
  });

  it("lehnt einen ungueltigen Kompressen-Verfall ohne Schreiben oder Revalidierung ab", async () => {
    const geraetId = await geraetOhneBereiche();
    revalidiert.length = 0;

    const erg = await kontrolleErfassen({
      geraetId,
      kompresseVerfall: "2027",
    }, t.db);

    expect(erg.ok).toBe(false);
    expect(fehlerVon(erg).feldFehler?.kompresseVerfall).toBe("Der Verfall muss ein Monat sein, zum Beispiel 03/2027.");
    expect(kontrollZeilen()).toEqual([]);
    expect(revalidiert).toEqual([]);
  });

  it("schreibt nur INSERT-Zeilen, die von den Append-only-Triggern geschuetzt sind", async () => {
    const geraetId = await geraetOhneBereiche();
    const kontrolleId = wertVon<{ id: string; bestanden: boolean }>(
      await kontrolleErfassen({ geraetId, level1Wert: 1, kompresseVerfall: KOMPRESSE }, t.db),
    ).id;

    expect(() => t.db.update(bzKontrollen)
      .set({ kommentar: "nachtraeglich" })
      .where(eq(bzKontrollen.id, kontrolleId))
      .run()).toThrow(/append-only/i);
    expect(() => t.db.delete(bzKontrollen)
      .where(eq(bzKontrollen.id, kontrolleId))
      .run()).toThrow(/append-only/i);
    expect(kontrollZeilen()).toHaveLength(1);
  });

  it("gibt bei einem Infrastrukturfehler nur den festen Kontrollfehler zurueck", async () => {
    const geraetId = await geraetOhneBereiche();
    revalidiert.length = 0;
    t.sqlite.exec(`
      CREATE TRIGGER bz_kontrollen_insert_defekt
      BEFORE INSERT ON bz_kontrollen
      BEGIN
        SELECT RAISE(ABORT, 'KONTROLLE_GEHEIMNIS');
      END;
    `);

    const erg = await kontrolleErfassen({ geraetId, level1Wert: 1, kompresseVerfall: KOMPRESSE }, t.db);

    expect(erg).toEqual({ ok: false, fehler: "Die Kontrolle konnte nicht gespeichert werden. Versuch es bitte noch einmal." });
    expect(fehlerVon(erg).fehler).not.toContain("KONTROLLE_GEHEIMNIS");
    expect(kontrollZeilen()).toEqual([]);
    expect(revalidiert).toEqual([]);
  });
});

/**
 * DER AUFMERKSAMKEITSHINWEIS — DRK-311.
 *
 * ⚠️ DER GANZE ABSCHNITT PRUEFT EINE EINZIGE ENTSCHEIDUNG AUS ZWEI RICHTUNGEN:
 * Beachtung ist ZUSTAND DES GERAETS, nicht Inhalt einer Kontrolle. Deshalb
 * kann sie unabhaengig von einer Kontrolle aufgehoben werden — und deshalb
 * hebt eine Kontrolle sie nicht still auf.
 */
describe("beachtungSetzen", () => {
  function geraetZeile(id: string) {
    return t.db.select().from(bzGeraete).where(eq(bzGeraete.id, id)).get()!;
  }

  it("setzt Hinweis und Zeitstempel und revalidiert beide Pfade", async () => {
    const id = await geraetOhneBereiche();
    revalidiert.length = 0;

    const erg = await beachtungSetzen({ geraetId: id, hinweis: "  Display flackert  " }, t.db);

    expect(wertVon<{ erforderlich: boolean }>(erg)).toEqual({ erforderlich: true });
    const zeile = geraetZeile(id);
    expect(zeile.beachtungHinweis).toBe("Display flackert");
    expect(zeile.beachtungSeit).toBeInstanceOf(Date);
    expect(revalidiert).toEqual(erwartetePfade(id));
  });

  /** ⚠️ Die Standzeit ist die Zahl, an der auffaellt, dass sich niemand
   *  kuemmert — ein praeziser formulierter Satz darf sie nicht zuruecksetzen. */
  it("laesst beim Umformulieren den Zeitstempel stehen", async () => {
    const id = await geraetOhneBereiche();
    await beachtungSetzen({ geraetId: id, hinweis: "Display flackert" }, t.db);
    const seit = geraetZeile(id).beachtungSeit;

    await beachtungSetzen({ geraetId: id, hinweis: "Display flackert beim Einschalten" }, t.db);

    const zeile = geraetZeile(id);
    expect(zeile.beachtungHinweis).toBe("Display flackert beim Einschalten");
    expect(zeile.beachtungSeit?.getTime()).toBe(seit?.getTime());
  });

  /**
   * ⚠️ DER EINZIGE WEG ZURUECK, und er liegt hier statt an der Kontrolle:
   * `bz_kontrollen` ist append-only, ein Hinweis dort waere nur loszuwerden,
   * indem jemand eine Kontrolle erfindet, die nie stattgefunden hat.
   */
  it("hebt bei leerem Hinweis auf und raeumt beide Spalten", async () => {
    const id = await geraetOhneBereiche();
    await beachtungSetzen({ geraetId: id, hinweis: "Display flackert" }, t.db);

    const erg = await beachtungSetzen({ geraetId: id, hinweis: "   " }, t.db);

    expect(wertVon<{ erforderlich: boolean }>(erg)).toEqual({ erforderlich: false });
    expect(geraetZeile(id)).toMatchObject({
      beachtungHinweis: null,
      beachtungSeit: null,
    });
  });

  /**
   * DAS PROTOKOLL MUSS SETZEN UND AUFHEBEN UNTERSCHEIDEN — Reviewrunde 3.
   *
   * ⚠️ DER DATENBANK-TRIGGER KANN DAS NICHT. `audit_bz_geraete_update` schreibt
   * `action: "update"`, `objectType: "bz_geraete"` — ununterscheidbar von einer
   * Namensaenderung, und das Ereignisschema traegt keine Spaltenliste. Genau
   * die Nachvollziehbarkeit war aber die Begruendung dafuer, die Beachtung ans
   * Geraet zu haengen statt in die append-only Kontrolltabelle.
   */
  it("protokolliert das Setzen als update und das Aufheben als delete", async () => {
    const id = await geraetOhneBereiche();
    protokoll.length = 0;

    await beachtungSetzen({ geraetId: id, hinweis: "Display flackert" }, t.db);
    await beachtungSetzen({ geraetId: id, hinweis: "" }, t.db);

    expect(protokoll).toEqual([
      { module: "lagerbuch", action: "update", objectType: "bz_beachtung",
        objectRef: id, result: "success", origin: "server" },
      { module: "lagerbuch", action: "delete", objectType: "bz_beachtung",
        objectRef: id, result: "success", origin: "server" },
    ]);
  });

  /**
   * ⚠️ ZWEI PERSONEN AUF DEMSELBEN GERAETEBLATT — Reviewrunde 4. Eine hebt die
   * Beachtung auf, die andere drueckt auf ihrem VERALTETEN Stand ebenfalls
   * „Aufheben". Der zweite Klick legt `NULL` ueber `NULL`; schriebe er ein
   * zweites `delete`, naennte das Protokoll als Urheberin die Person, die gar
   * nichts mehr aufgehoben hat — falsch genau in dem Feld, wegen dessen dieses
   * Ereignis existiert.
   */
  it("protokolliert ein folgenloses Aufheben NICHT", async () => {
    const id = await geraetOhneBereiche();
    await beachtungSetzen({ geraetId: id, hinweis: "Display flackert" }, t.db);
    await beachtungSetzen({ geraetId: id, hinweis: "" }, t.db);
    protokoll.length = 0;

    await beachtungSetzen({ geraetId: id, hinweis: "" }, t.db);

    expect(protokoll).toEqual([]);
  });

  /** Dieselbe Regel fuer den unveraenderten Text: wer denselben Satz noch
   *  einmal speichert, hat nichts geaendert. */
  it("protokolliert ein unveraendertes Umformulieren NICHT", async () => {
    const id = await geraetOhneBereiche();
    await beachtungSetzen({ geraetId: id, hinweis: "Display flackert" }, t.db);
    protokoll.length = 0;

    // Mit anderen Leerzeichen ringsum — `bzBeachtung` trimmt, es ist derselbe
    // Hinweis.
    await beachtungSetzen({ geraetId: id, hinweis: "  Display flackert  " }, t.db);

    expect(protokoll).toEqual([]);
    expect(geraetZeile(id).beachtungHinweis).toBe("Display flackert");
  });

  it("meldet ein unbekanntes Geraet, ohne etwas zu schreiben", async () => {
    revalidiert.length = 0;
    const vorher = sqliteAenderungen();

    const erg = await beachtungSetzen({ geraetId: "gibtsnicht", hinweis: "x" }, t.db);

    expect(erg).toEqual({ ok: false, fehler: "Dieses BZ-Gerät gibt es nicht mehr. Lade die Seite neu." });
    expect(sqliteAenderungen()).toBe(vorher);
    expect(revalidiert).toEqual([]);
    expect(protokoll).toEqual([]);
  });

  it("weist einen zu langen Hinweis als Feldfehler ab", async () => {
    const id = await geraetOhneBereiche();

    const erg = await beachtungSetzen({ geraetId: id, hinweis: "x".repeat(501) }, t.db);

    expect(fehlerVon(erg).feldFehler?.hinweis)
      .toBe("Der Hinweis darf höchstens 500 Zeichen lang sein.");
    expect(geraetZeile(id).beachtungHinweis).toBeNull();
  });

  /** Die Gegenprobe zur Zeile darueber — genau auf der Grenze geht es durch. */
  it("nimmt genau 500 Zeichen an", async () => {
    const id = await geraetOhneBereiche();

    const erg = await beachtungSetzen({ geraetId: id, hinweis: "x".repeat(500) }, t.db);

    expect(wertVon<{ erforderlich: boolean }>(erg)).toEqual({ erforderlich: true });
    expect(geraetZeile(id).beachtungHinweis).toHaveLength(500);
  });
});

describe("kontrolleErfassen — Beachtung", () => {
  function geraetZeile(id: string) {
    return t.db.select().from(bzGeraete).where(eq(bzGeraete.id, id)).get()!;
  }

  it("setzt bei „ja“ den Kommentar als Hinweis ans Geraet", async () => {
    const id = await geraetOhneBereiche();
    revalidiert.length = 0;

    await kontrolleErfassen(
      { geraetId: id, level1Wert: 1, kompresseVerfall: KOMPRESSE, kommentar: "Display flackert", beachtung: true },
      t.db,
    );

    /*
     * ⚠️ DIE ERFASSUNGSSEITE MUSS MIT (Reviewrunde 3). Das Formular bleibt nach
     * dem Speichern stehen; ohne diese Revalidierung sagt sein Erklaertext
     * weiter „es gibt keinen Hinweis", und ein zweites „ja" ersetzt den gerade
     * gesetzten Vermerk, ohne die Ersetzung anzukuendigen.
     */
    expect(revalidiert).toEqual(erwartetePfade(id));

    const zeile = geraetZeile(id);
    expect(zeile.beachtungHinweis).toBe("Display flackert");
    expect(zeile.beachtungSeit).toBeInstanceOf(Date);
    // Die Bemerkung steht zusaetzlich an der Kontrolle — der Nachweis behaelt
    // seinen eigenen Text, der Zustand ist eine Kopie davon.
    expect(kontrollZeilen()[0].kommentar).toBe("Display flackert");
    // ⚠️ AUCH AUF DIESEM WEG ausdruecklich protokolliert — die Frage „wer hat
    // den Hinweis gesetzt?" darf nicht davon abhaengen, ueber welches Formular
    // es geschah.
    expect(protokoll).toEqual([
      { module: "lagerbuch", action: "update", objectType: "bz_beachtung",
        objectRef: id, result: "success", origin: "server" },
    ]);
  });

  /**
   * ⚠️ DIE REGEL, DIE DAS TICKET ERZWINGT: kein gelber Status ohne
   * verstaendlichen Hinweis. Und die Kontrolle darf dabei NICHT halb
   * geschrieben sein — `bz_kontrollen` ist append-only, eine Zeile hier waere
   * fuer immer da.
   */
  it("verweigert „ja“ ohne Kommentar, ohne die Kontrolle zu schreiben", async () => {
    const id = await geraetOhneBereiche();
    revalidiert.length = 0;

    const erg = await kontrolleErfassen({ geraetId: id, level1Wert: 1, kompresseVerfall: KOMPRESSE, beachtung: true }, t.db);

    expect(fehlerVon(erg).feldFehler?.kommentar).toContain("Bitte kurz aufschreiben");
    expect(kontrollZeilen()).toEqual([]);
    expect(geraetZeile(id).beachtungHinweis).toBeNull();
    expect(revalidiert).toEqual([]);
  });

  /**
   * ⚠️ „nein“ HEISST „ich habe nichts Neues zu melden", NICHT „das Vorherige hat
   * sich erledigt". Eine turnusmaessige Kontrolle wuerde sonst still den
   * Hinweis loeschen, den jemand anders letzte Woche gesetzt hat — und niemand
   * merkte es, weil die Liste danach einfach wieder unauffaellig waere.
   */
  it("laesst bei „nein“ einen bestehenden Hinweis unangetastet", async () => {
    const id = await geraetOhneBereiche();
    await beachtungSetzen({ geraetId: id, hinweis: "Display flackert" }, t.db);
    const seit = geraetZeile(id).beachtungSeit;

    await kontrolleErfassen(
      { geraetId: id, level1Wert: 1, kompresseVerfall: KOMPRESSE, kommentar: "Streifen nachbestellt", beachtung: false },
      t.db,
    );

    const zeile = geraetZeile(id);
    expect(zeile.beachtungHinweis).toBe("Display flackert");
    expect(zeile.beachtungSeit?.getTime()).toBe(seit?.getTime());
  });

  /**
   * ⚠️ DIE LAENGENGRENZE GILT AUF BEIDEN WEGEN (Review zu DRK-311). Der
   * Kommentar einer Kontrolle kennt als Nachweisfeld keine Grenze — wird er
   * aber zum Beachtungshinweis, gilt dieselbe Zahl wie in `beachtungSetzen`.
   * Ohne diesen Riegel entstuende ein Hinweis, den das Geraeteblatt nicht mehr
   * speichern kann, ohne ihn vorher zu kuerzen.
   */
  it("weist einen zu langen Kommentar ab, wenn er zum Hinweis werden soll", async () => {
    const id = await geraetOhneBereiche();
    revalidiert.length = 0;

    const erg = await kontrolleErfassen(
      { geraetId: id, level1Wert: 1, kompresseVerfall: KOMPRESSE, kommentar: "x".repeat(501), beachtung: true },
      t.db,
    );

    expect(fehlerVon(erg).feldFehler?.kommentar)
      .toBe("Der Hinweis darf höchstens 500 Zeichen lang sein.");
    // ⚠️ Die Kontrolle wird GAR NICHT erst geschrieben — `bz_kontrollen` ist
    // append-only, ein halber Vorgang bliebe fuer immer stehen.
    expect(kontrollZeilen()).toEqual([]);
    expect(geraetZeile(id).beachtungHinweis).toBeNull();
    expect(revalidiert).toEqual([]);
  });

  /**
   * ⚠️ UND DIE GEGENPROBE: OHNE Beachtung bleibt der Kommentar ungedeckelt. Er
   * ist ein Nachweisfeld; was jemand ueber ein Medizinprodukt aufschreibt, wird
   * nicht an einer Anzeigegrenze abgeschnitten.
   */
  it("laesst einen langen Kommentar ohne Beachtung unangetastet durch", async () => {
    const id = await geraetOhneBereiche();

    const erg = await kontrolleErfassen(
      { geraetId: id, level1Wert: 1, kompresseVerfall: KOMPRESSE, kommentar: "x".repeat(501) },
      t.db,
    );

    expect(erg.ok).toBe(true);
    expect(kontrollZeilen()[0].kommentar).toHaveLength(501);
    expect(geraetZeile(id).beachtungHinweis).toBeNull();
  });

  /**
   * ⚠️ DIE GEGENPROBE ZUR GESPRAECHSNOTIZ („Nicht jede Bemerkung automatisch
   * als Warnung interpretieren"): ein Kommentar allein loest nichts aus.
   */
  /** ⚠️ Dieselbe Regel auf dem Kontrollweg (Reviewrunde 4). */
  it("protokolliert „ja“ mit unveraendertem Hinweis NICHT", async () => {
    const id = await geraetOhneBereiche();
    await beachtungSetzen({ geraetId: id, hinweis: "Display flackert" }, t.db);
    protokoll.length = 0;

    await kontrolleErfassen(
      { geraetId: id, level1Wert: 1, kompresseVerfall: KOMPRESSE, kommentar: "Display flackert", beachtung: true },
      t.db,
    );

    expect(protokoll).toEqual([]);
    // Die Kontrolle selbst ist trotzdem geschrieben — nur das Protokoll zur
    // Beachtung schweigt, weil sich an ihr nichts geaendert hat.
    expect(kontrollZeilen()).toHaveLength(1);
  });

  it("macht aus einem blossen Kommentar keine Beachtung", async () => {
    const id = await geraetOhneBereiche();

    await kontrolleErfassen(
      { geraetId: id, level1Wert: 1, kompresseVerfall: KOMPRESSE, kommentar: "Streifen nachbestellt" },
      t.db,
    );

    expect(geraetZeile(id)).toMatchObject({
      beachtungHinweis: null,
      beachtungSeit: null,
    });
    // ⚠️ KEIN Ereignis: es hat sich an der Beachtung nichts geaendert, und ein
    // Protokoll voller Nichtereignisse ist eins, das niemand mehr durchsieht.
    expect(protokoll).toEqual([]);
  });
});

describe("IDA-358 — kontrolleErfassen mit Sendungs-ID", () => {
  it("legt bei einer Wiederholung keine zweite Kontrolle an und antwortet mit damals", async () => {
    const geraetId = await geraetMitBereichen();
    const sendungId = "7e6d5c4b-3a29-4180-9f7e-6d5c4b3a2918";
    const eingabe = { geraetId, level1Wert: 50, level2Wert: 300, kompresseVerfall: KOMPRESSE, sendungId };
    const erste = await kontrolleErfassen(eingabe, t.db);
    const zweite = await kontrolleErfassen(eingabe, t.db);
    expect(erste).toEqual({ ok: true, wert: { id: sendungId, bestanden: true } });
    expect(zweite).toEqual(erste);
    expect(kontrollZeilen()).toHaveLength(1);
  });
});

/**
 * IDA-379 — EINE FEHLEINGABE STORNIEREN. Kein Loeschen: die Zeile bleibt mit
 * allen Werten stehen und bekommt nur den Vermerk (0025).
 */
describe("kontrolleStornieren", () => {
  async function kontrolle(): Promise<{ geraetId: string; id: string }> {
    const geraetId = await geraetMitBereichen();
    const { id } = wertVon<{ id: string; bestanden: boolean }>(await kontrolleErfassen({
      geraetId, level1Wert: 50, level2Wert: 300, kompresseVerfall: KOMPRESSE,
    }, t.db));
    revalidiert.length = 0;
    return { geraetId, id };
  }

  it("setzt den Vermerk mit Person, laesst die Werte stehen und revalidiert wie die anderen", async () => {
    const { geraetId, id } = await kontrolle();
    const vorher = kontrollZeilen()[0];

    expect(await kontrolleStornieren({ kontrolleId: id }, t.db)).toEqual({ ok: true });

    const nachher = kontrollZeilen()[0];
    expect(nachher.storniertAt).toBeInstanceOf(Date);
    expect(nachher.storniertVon).toBe("u-admin");
    expect({ ...nachher, storniertAt: null, storniertVon: null }).toEqual(vorher);
    expect(revalidiert).toEqual(erwartetePfade(geraetId));
  });

  it("verweigert einen zweiten Storno mit festem Fehler, ohne den Vermerk zu aendern", async () => {
    const { id } = await kontrolle();
    await kontrolleStornieren({ kontrolleId: id }, t.db);
    const erster = kontrollZeilen()[0].storniertAt;
    revalidiert.length = 0;
    adminRiegel.mockResolvedValue({ ...VIEWER, sub: "u-zweite" });

    expect(await kontrolleStornieren({ kontrolleId: id }, t.db))
      .toEqual({ ok: false, fehler: "Diese Kontrolle ist schon storniert. Lade die Seite neu." });
    expect(kontrollZeilen()[0]).toMatchObject({ storniertAt: erster, storniertVon: "u-admin" });
    expect(revalidiert).toEqual([]);
  });

  it("meldet eine unbekannte Kontrolle und eine ungueltige Eingabe", async () => {
    expect(await kontrolleStornieren({ kontrolleId: "gibts-nicht" }, t.db))
      .toEqual({ ok: false, fehler: "Diese Kontrolle gibt es nicht mehr. Lade die Seite neu." });
    expect(await kontrolleStornieren({}, t.db)).toEqual({ ok: false, fehler: SEITE_VERALTET });
    expect(revalidiert).toEqual([]);
  });

  it("gibt bei einem Infrastrukturfehler nur den festen Stornofehler zurueck", async () => {
    const { id } = await kontrolle();
    t.sqlite.exec(`
      CREATE TRIGGER bz_kontrollen_storno_defekt
      BEFORE UPDATE ON bz_kontrollen
      BEGIN
        SELECT RAISE(ABORT, 'STORNO_GEHEIMNIS');
      END;
    `);

    expect(await kontrolleStornieren({ kontrolleId: id }, t.db))
      .toEqual({ ok: false, fehler: "Die Kontrolle konnte nicht storniert werden. Versuch es bitte noch einmal." });
    expect(kontrollZeilen()[0].storniertAt).toBeNull();
    expect(revalidiert).toEqual([]);
  });
});
