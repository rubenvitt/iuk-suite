import { eq } from "drizzle-orm";
import { pruefFehler, SEITE_VERALTET } from "@/core/formular/fehler";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { migrierteTestDb, type TestDb } from "../_db/testdb";
import { bzGeraete, geraete, lagerorte } from "../_db/schema";
import { ENTNAHMEBOX_ID } from "../_lib/konstanten";

const { adminRiegel, revalidiert } = vi.hoisted(() => ({
  adminRiegel: vi.fn<() => Promise<unknown>>(),
  revalidiert: [] as string[],
}));

vi.mock("next/cache", () => ({
  revalidatePath: (pfad: string) => { revalidiert.push(pfad); },
}));

vi.mock("../_lib/zugang", () => ({
  requireLagerbuchAdmin: () => adminRiegel(),
}));

vi.mock("../_db/client", () => ({
  getDb: () => { throw new Error("getDb() im Test - jeder Aufruf uebergibt t.db"); },
}));

// IDA-477: der Abgleich mit der Gerätewartung hat eigene Tests (`wartung/_lib/lagerbuch.test.ts`).
const { wartungsakte } = vi.hoisted(() => ({ wartungsakte: vi.fn<(id: string) => string | null>(() => null) }));
vi.mock("@/app/m/wartung/_lib/lagerbuchLauf", () => ({ lagerbuchAbgleichen: () => null }));
vi.mock("@/app/m/wartung/_lib/bereitstellung", () => ({ wartungsakteZuLagerbuch: (id: string) => wartungsakte(id) }));

import {
  geraetSpeichern,
  geraetUmsetzen,
  geraetZuBarcode,
  setGeraetAktiv,
} from "./geraete";

const JETZT = new Date("2026-08-07T10:00:00Z");
const VIEWER = {
  sub: "u-admin",
  groups: ["lagerbuch"],
  name: "A. Verwaltung",
  email: null,
};
const LISTENPFAD = "/m/lagerbuch/verwaltung/geraete";
const LAGERORT_FEHLER = "Diesen Standort gibt es nicht mehr, oder er ist stillgelegt. Wähl einen anderen.";

let t: TestDb;

beforeEach(() => {
  revalidiert.length = 0;
  adminRiegel.mockResolvedValue(VIEWER);
  t = migrierteTestDb("lagerbuch-actions-geraete-");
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
  return erg as { ok: false; fehler: string; feldFehler?: Record<string, string> };
}

function geraeteZeilen() {
  return t.db.select().from(geraete).all();
}

function erwartetePfade(id: string) {
  return [LISTENPFAD, `${LISTENPFAD}/${id}`];
}

function sqliteAenderungen() {
  return (t.sqlite.prepare("SELECT total_changes() AS anzahl").get() as { anzahl: number }).anzahl;
}

describe("HiOrg-ID (IDA-541)", () => {
  const stamm = { typ: "objekt", name: "Spineboard", lagerortId: "ort-aktiv" };

  it("ist freiwillig, ohne Formatprüfung, bleibt ohne Angabe stehen und lässt sich leeren", async () => {
    const { id } = wertVon<{ id: string }>(await geraetSpeichern(stamm, t.db));
    const nummer = () => geraeteZeilen()[0].hiorgId;
    expect(nummer()).toBeNull();
    await geraetSpeichern({ id, ...stamm, hiorgId: " altes Inventar/7 " }, t.db);
    expect(nummer()).toBe("altes Inventar/7");
    await geraetSpeichern({ id, ...stamm }, t.db);
    expect(nummer()).toBe("altes Inventar/7");
    await geraetSpeichern({ id, ...stamm, hiorgId: "" }, t.db);
    expect(nummer()).toBeNull();
  });

  it("weist eine zu lange Nummer am Feld ab", async () => {
    const erg = fehlerVon(await geraetSpeichern({ ...stamm, hiorgId: "1".repeat(61) }, t.db));
    expect(erg.feldFehler?.hiorgId).toContain("60 Zeichen");
    expect(geraeteZeilen()).toEqual([]);
  });
});

describe("Bauform und Riegel", () => {
  it("exportiert genau die vier bewachten Actions", async () => {
    const mod = await import("./geraete");

    expect(Object.keys(mod).sort()).toEqual([
      "geraetSpeichern",
      "geraetUmsetzen",
      "geraetZuBarcode",
      "setGeraetAktiv",
    ]);
  });

  it.each([
    ["geraetSpeichern", () => geraetSpeichern({}, t.db)],
    ["setGeraetAktiv", () => setGeraetAktiv({}, t.db)],
    ["geraetUmsetzen", () => geraetUmsetzen({}, t.db)],
    ["geraetZuBarcode", () => geraetZuBarcode("SN-1", t.db)],
  ])("%s ruft den Admin-Riegel vor Validierung oder Datenzugriff auf", async (_name, aufruf) => {
    const riegelFehler = new Error("Riegel vor Eingabe und DB");
    adminRiegel.mockRejectedValueOnce(riegelFehler);

    await expect(aufruf()).rejects.toBe(riegelFehler);

    expect(geraeteZeilen()).toEqual([]);
    expect(revalidiert).toEqual([]);
  });
});

describe("geraetSpeichern", () => {
  it("legt Medizin byte-exakt an, trimmt Text und nullt alle Objektfelder", async () => {
    const erg = await geraetSpeichern({
      typ: "medizin",
      name: "  Defi  ",
      barcode: "  sn-1  ",
      lagerortId: "ort-aktiv",
      anmerkung: "  geprüft  ",
      mtkFaellig: "2027-05-31",
      beschreibung: "wird verworfen",
      ablaufdatum: "2028-01-01",
    }, t.db);
    const id = wertVon<{ id: string }>(erg).id;

    expect(t.db.select().from(geraete).where(eq(geraete.id, id)).get()).toMatchObject({
      id,
      typ: "medizin",
      name: "Defi",
      barcode: "sn-1",
      lagerortId: "ort-aktiv",
      anmerkung: "geprüft",
      mtkFaellig: "2027-05-31",
      beschreibung: null,
      ablaufdatum: null,
      aktiv: true,
    });
    expect(revalidiert).toEqual(erwartetePfade(id));
  });

  it("lässt die MTK stehen, wenn die Gerätewartung eine Akte führt", async () => {
    const erg = await geraetSpeichern({ typ: "medizin", name: "C3", lagerortId: "ort-aktiv", mtkFaellig: "2027-05-31" }, t.db);
    const id = wertVon<{ id: string }>(erg).id;
    wartungsakte.mockImplementation((g) => (g === id ? "akte-1" : null));
    try {
      await geraetSpeichern({ id, typ: "medizin", name: "C3 neu", lagerortId: "ort-aktiv", mtkFaellig: "2020-01-01" }, t.db);
    } finally {
      wartungsakte.mockImplementation(() => null);
    }
    expect(t.db.select().from(geraete).where(eq(geraete.id, id)).get()).toMatchObject({
      name: "C3 neu",
      mtkFaellig: "2027-05-31",
    });
  });

  it("nullt beim Typwechsel in beide Richtungen jedes typfremde Feld", async () => {
    const erstellt = await geraetSpeichern({
      typ: "medizin",
      name: "Koffer",
      lagerortId: "ort-aktiv",
      mtkFaellig: "2027-05-31",
    }, t.db);
    const id = wertVon<{ id: string }>(erstellt).id;
    const createdAt = t.db.select().from(geraete).where(eq(geraete.id, id)).get()!.createdAt;

    revalidiert.length = 0;
    const zuObjekt = await geraetSpeichern({
      id,
      typ: "objekt",
      name: "Koffer als Objekt",
      lagerortId: "ort-aktiv",
      mtkFaellig: "2028-01-01",
      beschreibung: "mit Inhalt",
      ablaufdatum: "2029-12-31",
    }, t.db);
    expect(wertVon<{ id: string }>(zuObjekt).id).toBe(id);
    expect(t.db.select().from(geraete).where(eq(geraete.id, id)).get()).toMatchObject({
      id,
      typ: "objekt",
      mtkFaellig: null,
      beschreibung: "mit Inhalt",
      ablaufdatum: "2029-12-31",
      aktiv: true,
      createdAt,
    });
    expect(revalidiert).toEqual(erwartetePfade(id));

    revalidiert.length = 0;
    await geraetSpeichern({
      id,
      typ: "medizin",
      name: "Koffer wieder Medizin",
      lagerortId: "ort-aktiv",
      mtkFaellig: "2030-01-01",
      beschreibung: "muss weg",
      ablaufdatum: "2031-01-01",
    }, t.db);
    expect(geraeteZeilen()).toHaveLength(1);
    expect(t.db.select().from(geraete).where(eq(geraete.id, id)).get()).toMatchObject({
      id,
      typ: "medizin",
      mtkFaellig: "2030-01-01",
      beschreibung: null,
      ablaufdatum: null,
      aktiv: true,
      createdAt,
    });
    expect(revalidiert).toEqual(erwartetePfade(id));
  });

  it.each([
    ["mtkFaellig", {
      typ: "medizin", name: "Defi", lagerortId: "ort-aktiv", mtkFaellig: "2026-02-31",
    }],
    ["ablaufdatum", {
      typ: "objekt", name: "Zelt", lagerortId: "ort-aktiv", ablaufdatum: "2026-02-31",
    }],
  ])("weist einen formrichtigen, aber unechten Kalendertag in %s ab", async (feld, eingabe) => {
    const erg = await geraetSpeichern(eingabe, t.db);

    expect(erg.ok).toBe(false);
    expect(fehlerVon(erg).feldFehler?.[feld]).toMatch(/Dieses Datum gibt es nicht/);
    expect(geraeteZeilen()).toEqual([]);
    expect(revalidiert).toEqual([]);
  });

  it.each(["ort-fehlt", "ort-inaktiv"])(
    "lehnt den fehlenden oder inaktiven Lagerort %s mit festem Fehler vor dem Schreiben ab",
    async (lagerortId) => {
      const erg = await geraetSpeichern({
        typ: "objekt",
        name: "Zelt",
        lagerortId,
      }, t.db);

      expect(erg).toEqual(pruefFehler({ lagerortId: LAGERORT_FEHLER }));
      expect(geraeteZeilen()).toEqual([]);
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
      typ: "objekt",
      name: "Zelt",
      lagerortId: ENTNAHMEBOX_ID,
    }, t.db);

    expect(erg).toEqual(pruefFehler({ lagerortId: LAGERORT_FEHLER }));
    expect(geraeteZeilen()).toEqual([]);
    expect(revalidiert).toEqual([]);
  });

  it("meldet Barcode-Kollisionen aus geraete mit festem Feldfehler", async () => {
    await geraetSpeichern({
      typ: "objekt", name: "A", lagerortId: "ort-aktiv", barcode: "DOPPELT",
    }, t.db);
    revalidiert.length = 0;

    const erg = await geraetSpeichern({
      typ: "objekt", name: "B", lagerortId: "ort-aktiv", barcode: "DOPPELT",
    }, t.db);

    expect(erg).toEqual({
      ok: false,
      fehler: "Diesen Barcode hat schon ein anderes Gerät.",
      feldFehler: { barcode: "Diesen Barcode hat schon ein anderes Gerät." },
    });
    expect(geraeteZeilen()).toHaveLength(1);
    expect(revalidiert).toEqual([]);
  });

  it("meldet Barcode-Kollisionen aus bz_geraete genauso", async () => {
    t.db.insert(bzGeraete).values({
      id: "bz-1",
      name: "BZ",
      barcode: "DOPPELT",
      lagerortId: "ort-aktiv",
      aktiv: true,
      createdAt: JETZT,
    }).run();

    const erg = await geraetSpeichern({
      typ: "medizin", name: "Defi", lagerortId: "ort-aktiv", barcode: "DOPPELT",
    }, t.db);

    expect(erg).toEqual({
      ok: false,
      fehler: "Diesen Barcode hat schon ein anderes Gerät.",
      feldFehler: { barcode: "Diesen Barcode hat schon ein anderes Gerät." },
    });
    expect(geraeteZeilen()).toEqual([]);
    expect(revalidiert).toEqual([]);
  });

  it("erlaubt beim Bearbeiten den Barcode genau der eigenen Geraete-Zeile", async () => {
    const erstellt = await geraetSpeichern({
      typ: "objekt", name: "A", lagerortId: "ort-aktiv", barcode: "Eigen-1",
    }, t.db);
    const id = wertVon<{ id: string }>(erstellt).id;
    revalidiert.length = 0;

    const erg = await geraetSpeichern({
      id,
      typ: "objekt",
      name: "A neu",
      lagerortId: "ort-aktiv",
      barcode: "Eigen-1",
    }, t.db);

    expect(wertVon<{ id: string }>(erg).id).toBe(id);
    expect(geraeteZeilen()).toHaveLength(1);
    expect(geraeteZeilen()[0]).toMatchObject({ id, name: "A neu", barcode: "Eigen-1" });
    expect(revalidiert).toEqual(erwartetePfade(id));
  });

  it("gibt bei einem Infrastrukturfehler nur den festen Speicherfehler zurueck", async () => {
    t.sqlite.exec(`
      CREATE TRIGGER geraete_insert_defekt
      BEFORE INSERT ON geraete
      BEGIN
        SELECT RAISE(ABORT, 'SQL_GEHEIMNIS');
      END;
    `);

    const erg = await geraetSpeichern({
      typ: "objekt", name: "A", lagerortId: "ort-aktiv",
    }, t.db);

    expect(erg).toEqual({ ok: false, fehler: "Das Gerät konnte nicht gespeichert werden. Versuch es bitte noch einmal." });
    expect(fehlerVon(erg).fehler).not.toContain("SQL_GEHEIMNIS");
    expect(geraeteZeilen()).toEqual([]);
    expect(revalidiert).toEqual([]);
  });
});

describe("setGeraetAktiv", () => {
  it("lehnt eine ungueltige Eingabe ohne Schreiben oder Revalidierung ab", async () => {
    const erg = await setGeraetAktiv({ id: "", aktiv: "nein" }, t.db);

    expect(erg).toEqual({ ok: false, fehler: SEITE_VERALTET });
    expect(geraeteZeilen()).toEqual([]);
    expect(revalidiert).toEqual([]);
  });

  it("schaltet nur aktiv und revalidiert Liste vor Detail", async () => {
    const erstellt = await geraetSpeichern({
      typ: "objekt", name: "A", lagerortId: "ort-aktiv",
    }, t.db);
    const id = wertVon<{ id: string }>(erstellt).id;
    const vorher = t.db.select().from(geraete).where(eq(geraete.id, id)).get()!;
    revalidiert.length = 0;

    const erg = await setGeraetAktiv({ id, aktiv: false }, t.db);

    expect(erg).toEqual({ ok: true });
    expect(t.db.select().from(geraete).where(eq(geraete.id, id)).get()).toEqual({
      ...vorher,
      aktiv: false,
    });
    expect(revalidiert).toEqual(erwartetePfade(id));
  });

  it("gibt bei einem Infrastrukturfehler nur den festen Statusfehler zurueck", async () => {
    const erstellt = await geraetSpeichern({
      typ: "objekt", name: "A", lagerortId: "ort-aktiv",
    }, t.db);
    const id = wertVon<{ id: string }>(erstellt).id;
    revalidiert.length = 0;
    t.sqlite.exec(`
      CREATE TRIGGER geraete_update_defekt
      BEFORE UPDATE ON geraete
      BEGIN
        SELECT RAISE(ABORT, 'STATUS_GEHEIMNIS');
      END;
    `);

    const erg = await setGeraetAktiv({ id, aktiv: false }, t.db);

    expect(erg).toEqual({ ok: false, fehler: "Der Status des Geräts konnte nicht geändert werden. Versuch es bitte noch einmal." });
    expect(fehlerVon(erg).fehler).not.toContain("STATUS_GEHEIMNIS");
    expect(t.db.select().from(geraete).where(eq(geraete.id, id)).get()?.aktiv).toBe(true);
    expect(revalidiert).toEqual([]);
  });
});

describe("geraetZuBarcode", () => {
  it("findet raw und /g/-Deep-Links byte-exakt, wirft nie bei kaputtem Prozent und bleibt read-only", async () => {
    const klein = wertVon<{ id: string }>(await geraetSpeichern({
      typ: "objekt", name: "klein", lagerortId: "ort-aktiv", barcode: "sn-1",
    }, t.db)).id;
    const prozent = wertVon<{ id: string }>(await geraetSpeichern({
      typ: "objekt", name: "prozent", lagerortId: "ort-aktiv", barcode: "SN%ZZ",
    }, t.db)).id;
    revalidiert.length = 0;
    const aenderungenVorher = sqliteAenderungen();

    expect(wertVon<{ id: string } | null>(await geraetZuBarcode("  sn-1  ", t.db)))
      .toEqual({ id: klein });
    expect(wertVon<{ id: string } | null>(
      await geraetZuBarcode("https://lagerbuch.example/g/sn-1?quelle=qr", t.db),
    )).toEqual({ id: klein });
    expect(wertVon<{ id: string } | null>(await geraetZuBarcode("SN-1", t.db)))
      .toBeNull();
    await expect(geraetZuBarcode("https://lagerbuch.example/g/SN%ZZ", t.db))
      .resolves.toEqual({ ok: true, wert: { id: prozent } });
    expect(wertVon<{ id: string } | null>(await geraetZuBarcode("unbekannt", t.db)))
      .toBeNull();

    expect(sqliteAenderungen()).toBe(aenderungenVorher);
    expect(revalidiert).toEqual([]);
  });

  it("gibt bei einem Infrastrukturfehler nur den festen Suchfehler zurueck", async () => {
    t.sqlite.exec("DROP TABLE geraete");

    const erg = await geraetZuBarcode("SN-1", t.db);

    expect(erg).toEqual({ ok: false, fehler: "Das Gerät konnte nicht gesucht werden. Versuch es bitte noch einmal." });
    expect(fehlerVon(erg).fehler).not.toMatch(/no such table|sqlite/i);
    expect(revalidiert).toEqual([]);
  });
});

describe("geraetUmsetzen", () => {
  function geraetVorbelegen(feld: Partial<typeof geraete.$inferInsert> = {}) {
    t.db.insert(geraete).values({
      id: "g-1",
      typ: "objekt",
      name: "Spineboard",
      barcode: "SN-9",
      lagerortId: "ort-aktiv",
      anmerkung: "alt",
      beschreibung: "mit Gurten",
      ablaufdatum: "2029-01-01",
      selbsttest: true,
      aktiv: true,
      createdAt: new Date("2026-01-01T00:00:00Z"),
      ...feld,
    }).run();
  }

  const zeile = () => t.db.select().from(geraete).where(eq(geraete.id, "g-1")).get();

  it("ändert nur lagerortId und lässt jedes andere Feld stehen", async () => {
    t.db.insert(lagerorte).values({ id: "ort-neu", name: "Lager neu", typ: "lager", aktiv: true }).run();
    geraetVorbelegen();
    const vorher = zeile();

    const erg = await geraetUmsetzen({ geraetId: "g-1", lagerortId: "ort-neu" }, t.db);

    expect(wertVon<{ id: string }>(erg)).toEqual({ id: "g-1" });
    expect(zeile()).toEqual({ ...vorher, lagerortId: "ort-neu" });
    expect(revalidiert).toEqual(expect.arrayContaining([LISTENPFAD, `${LISTENPFAD}/g-1`]));
  });

  it("revalidiert beide Fahrzeugblätter, wenn alter und neuer Ort Fahrzeuge sind", async () => {
    t.db.insert(lagerorte).values([
      { id: "fz-alt", name: "RTW 1", typ: "fahrzeug", aktiv: true },
      { id: "fz-neu", name: "RTW 2", typ: "fahrzeug", aktiv: true },
    ]).run();
    geraetVorbelegen({ lagerortId: "fz-alt" });

    await geraetUmsetzen({ geraetId: "g-1", lagerortId: "fz-neu" }, t.db);

    expect(revalidiert).toEqual(expect.arrayContaining([
      "/m/lagerbuch/verwaltung/fahrzeuge/fz-alt",
      "/m/lagerbuch/verwaltung/fahrzeuge/fz-neu",
    ]));
  });

  it("revalidiert kein Fahrzeugblatt, wenn beide Orte Lager sind", async () => {
    t.db.insert(lagerorte).values({ id: "ort-neu", name: "Lager neu", typ: "lager", aktiv: true }).run();
    geraetVorbelegen();

    await geraetUmsetzen({ geraetId: "g-1", lagerortId: "ort-neu" }, t.db);

    expect(revalidiert.filter((p) => p.includes("/fahrzeuge"))).toEqual([]);
  });

  it("weist die Entnahmebox als Ziel ab", async () => {
    geraetVorbelegen();

    const erg = await geraetUmsetzen({ geraetId: "g-1", lagerortId: ENTNAHMEBOX_ID }, t.db);

    expect(fehlerVon(erg).fehler).toBe(LAGERORT_FEHLER);
    expect(zeile()?.lagerortId).toBe("ort-aktiv");
    expect(revalidiert).toEqual([]);
  });

  it("weist einen inaktiven oder unbekannten Ort ab", async () => {
    geraetVorbelegen();

    for (const ziel of ["ort-inaktiv", "gibt-es-nicht"]) {
      const erg = await geraetUmsetzen({ geraetId: "g-1", lagerortId: ziel }, t.db);
      expect(fehlerVon(erg).fehler).toBe(LAGERORT_FEHLER);
    }
    expect(zeile()?.lagerortId).toBe("ort-aktiv");
  });

  it("weist ein inaktives oder unbekanntes Gerät ab", async () => {
    t.db.insert(lagerorte).values({ id: "ort-neu", name: "Lager neu", typ: "lager", aktiv: true }).run();
    geraetVorbelegen({ aktiv: false });

    const inaktiv = await geraetUmsetzen({ geraetId: "g-1", lagerortId: "ort-neu" }, t.db);
    const fehlt = await geraetUmsetzen({ geraetId: "g-x", lagerortId: "ort-neu" }, t.db);

    expect(fehlerVon(inaktiv).fehler).toBe("Dieses Gerät gibt es nicht mehr, oder es ist deaktiviert. Lade die Seite neu.");
    expect(fehlerVon(fehlt).fehler).toBe("Dieses Gerät gibt es nicht mehr, oder es ist deaktiviert. Lade die Seite neu.");
    expect(zeile()?.lagerortId).toBe("ort-aktiv");
    expect(revalidiert).toEqual([]);
  });

  it("weist ungültige Eingabe ab", async () => {
    const erg = await geraetUmsetzen({ geraetId: "", lagerortId: "" }, t.db);
    expect(fehlerVon(erg).fehler).toContain("Wähl einen Standort.");
  });
});

describe("IDA-441 — das Fach eines Geräts auf seiner Einheit", () => {
  const RTW = "fz-fach";
  beforeEach(() => {
    t.db.insert(lagerorte).values([
      { id: RTW, name: "RTW 1", typ: "fahrzeug", aktiv: true },
      { id: "fz-zwei", name: "RTW 2", typ: "fahrzeug", aktiv: true },
    ]).run();
  });
  const neu = (extra: Record<string, unknown>) =>
    geraetSpeichern({ typ: "objekt", name: "Spineboard", lagerortId: RTW, ...extra }, t.db);

  it("verlangt ein Fach, wenn ein neues Gerät auf eine Einheit kommt", async () => {
    const erg = fehlerVon(await neu({}));
    expect(erg.feldFehler?.fachLabel).toMatch(/Gib das Fach an/);
    expect(geraeteZeilen()).toEqual([]);
    expect(fehlerVon(await neu({ fachLabel: "  " })).feldFehler?.fachLabel).toMatch(/Gib das Fach an/);
  });

  it("speichert das Fach getrimmt — und im Lager keins", async () => {
    const id = wertVon<{ id: string }>(await neu({ fachLabel: " Heck " })).id;
    expect(geraeteZeilen().find((g) => g.id === id)?.fachLabel).toBe("Heck");
    const lager = wertVon<{ id: string }>(await geraetSpeichern(
      { typ: "objekt", name: "Trage", lagerortId: "ort-aktiv", fachLabel: "Heck" }, t.db,
    )).id;
    expect(geraeteZeilen().find((g) => g.id === lager)?.fachLabel).toBeNull();
  });

  it("lässt beim Bearbeiten ohne Feld (altes Formular) das Fach, wie es ist — auch ein fehlendes", async () => {
    const id = wertVon<{ id: string }>(await neu({ fachLabel: "Heck" })).id;
    expect(await geraetSpeichern({ id, typ: "objekt", name: "Spineboard 2", lagerortId: RTW }, t.db))
      .toMatchObject({ ok: true });
    expect(geraeteZeilen()[0]?.fachLabel).toBe("Heck");
    expect(fehlerVon(await geraetSpeichern(
      { id, typ: "objekt", name: "Spineboard 2", lagerortId: RTW, fachLabel: "" }, t.db,
    )).feldFehler?.fachLabel).toMatch(/Gib das Fach an/);
  });

  it("Umsetzen auf eine andere Einheit nimmt das Fach nur mit, wenn es genannt ist", async () => {
    const id = wertVon<{ id: string }>(await neu({ fachLabel: "Heck" })).id;
    await geraetUmsetzen({ geraetId: id, lagerortId: "fz-zwei" }, t.db);
    expect(geraeteZeilen()[0]?.fachLabel).toBeNull();
    await geraetUmsetzen({ geraetId: id, lagerortId: RTW, fachLabel: "G1" }, t.db);
    expect(geraeteZeilen()[0]?.fachLabel).toBe("G1");
    await geraetUmsetzen({ geraetId: id, lagerortId: RTW }, t.db);
    expect(geraeteZeilen()[0]?.fachLabel).toBe("G1");
  });
});

describe("IDA-447 — Pflichtgerät im Kurzcheck", () => {
  const speichere = (extra: Record<string, unknown>) =>
    geraetSpeichern({ typ: "medizin", name: "AED", lagerortId: "ort-aktiv", ...extra }, t.db);

  it("ist ein neues Gerät nur, wenn der Schalter gesetzt ist", async () => {
    const ohne = wertVon<{ id: string }>(await speichere({})).id;
    const mit = wertVon<{ id: string }>(await speichere({ name: "C3", immerPruefen: true })).id;
    expect(geraeteZeilen().find((g) => g.id === ohne)?.immerPruefen).toBe(false);
    expect(geraeteZeilen().find((g) => g.id === mit)?.immerPruefen).toBe(true);
  });

  it("nimmt den Schalter beim Bearbeiten ohne Feld (altes Formular) nicht still zurück", async () => {
    const id = wertVon<{ id: string }>(await speichere({ immerPruefen: true })).id;
    expect(await speichere({ id, name: "AED 2" })).toMatchObject({ ok: true });
    expect(geraeteZeilen()[0]?.immerPruefen).toBe(true);
    expect(await speichere({ id, immerPruefen: false })).toMatchObject({ ok: true });
    expect(geraeteZeilen()[0]?.immerPruefen).toBe(false);
  });
});
