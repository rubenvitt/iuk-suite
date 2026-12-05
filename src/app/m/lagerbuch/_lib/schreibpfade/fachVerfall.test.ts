import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { eq, sql } from "drizzle-orm";
import { safeAuditReference } from "@/core/audit/context";
import { migrierteTestDb, type TestDb } from "../../_db/testdb";
import {
  artikel, fachVerfall, lagerorte, lagerortVerfall, sollPositionen,
} from "../../_db/schema";
import { setzeFachVerfaelle } from "./fachVerfall";
import { loescheVerfallEintrag, setzeVerfall, uebernimmVerfall } from "./lagerortVerfall";
import {
  fachVerfallFuerLagerort, fachVerfallJeArtikel, fachSchluessel, lagerortVerfallListe,
} from "../lesepfade/verfall";
import type { Quelle } from "./abbuchung";

/**
 * IDA-412 — der Verfall je Fach und die Einheitszeile darüber. Kompressen liegen im RTW in der
 * Schublade UND im Rucksack (der Fall aus der Rückmeldung zum ersten echten Vollcheck).
 */
const NOW = new Date("2026-06-15T10:00:00Z");
const QUELLE: Quelle = { quelleTyp: "token", quelleId: "111-111" };
let t: TestDb;

beforeEach(() => {
  t = migrierteTestDb("lagerbuch-sp-fachverfall-");
  t.db.insert(lagerorte).values([
    { id: "rtw", name: "RTW", typ: "fahrzeug", kennung: null, aktiv: true },
    { id: "ktw", name: "KTW", typ: "fahrzeug", kennung: null, aktiv: true },
  ]).run();
  t.db.insert(artikel).values([
    { id: "kompresse", name: "Kompresse", einheit: "Stk.", fach: "A1", mindestbestand: 0, aktiv: true, createdAt: NOW },
    { id: "binde", name: "Binde", einheit: "Stk.", fach: "A2", mindestbestand: 0, aktiv: true, createdAt: NOW },
  ]).run();
  t.db.insert(sollPositionen).values([
    { id: "schublade", fahrzeugId: "rtw", fachLabel: "Schublade 1", sort: 1, artikelId: "kompresse", soll: 10 },
    { id: "rucksack", fahrzeugId: "rtw", fachLabel: "Rucksack", sort: 2, artikelId: "kompresse", soll: 10 },
    { id: "binde-rtw", fahrzeugId: "rtw", fachLabel: "Fach 3", sort: 3, artikelId: "binde", soll: 5 },
    { id: "ktw-kompresse", fahrzeugId: "ktw", fachLabel: "Fach 1", sort: 1, artikelId: "kompresse", soll: 5 },
  ]).run();
});
afterEach(() => t.schliessen());

const einheit = (ort: string, art: string) => t.db.select().from(lagerortVerfall)
  .all().find((z) => z.lagerortId === ort && z.artikelId === art)?.verfall ?? null;
const fach = () => Object.fromEntries(
  t.db.select().from(fachVerfall).all().map((z) => [z.sollPositionId, z.verfall]),
);

describe("setzeFachVerfaelle — je Fach, die Einheit als frühestes Datum", () => {
  it("Schublade 03/27, Rucksack 06/27 → beide Fächer getrennt, die Einheit warnt mit 03/27", () => {
    setzeFachVerfaelle(t.db, {
      lagerortId: "rtw", quelle: QUELLE, jetzt: NOW,
      werte: [{ sollPositionId: "schublade", verfall: "2027-03" }, { sollPositionId: "rucksack", verfall: "2027-06" }],
    });
    expect(fach()).toEqual({ schublade: "2027-03", rucksack: "2027-06" });
    expect(einheit("rtw", "kompresse")).toBe("2027-03");
  });

  it("ist die Schublade aufgefüllt (neues Datum), springt die Einheit auf den Rucksack", () => {
    setzeFachVerfaelle(t.db, {
      lagerortId: "rtw", quelle: QUELLE, jetzt: NOW,
      werte: [{ sollPositionId: "schublade", verfall: "2027-03" }, { sollPositionId: "rucksack", verfall: "2027-06" }],
    });
    setzeFachVerfaelle(t.db, {
      lagerortId: "rtw", quelle: QUELLE, jetzt: NOW,
      werte: [{ sollPositionId: "schublade", verfall: "2029-01" }, { sollPositionId: "rucksack", verfall: "2027-06" }],
    });
    expect(einheit("rtw", "kompresse")).toBe("2027-06");
  });

  it("alle Fächer geleert → keine Angabe mehr an der Einheit", () => {
    setzeVerfall(t.db, { lagerortId: "rtw", artikelId: "kompresse", verfall: "2027-01", quelle: QUELLE });
    setzeFachVerfaelle(t.db, {
      lagerortId: "rtw", quelle: QUELLE,
      werte: [{ sollPositionId: "schublade", verfall: null }, { sollPositionId: "rucksack", verfall: null }],
    });
    expect(fach()).toEqual({});
    expect(einheit("rtw", "kompresse")).toBeNull();
  });

  it("ein NICHT gemeldetes Fach ohne eigene Zeile behält das bisherige Datum der Einheit", () => {
    // Das Datum kam von woanders (z. B. mitgewandert). Eine Meldung über EIN Fach verwirft es nicht.
    setzeVerfall(t.db, { lagerortId: "rtw", artikelId: "kompresse", verfall: "2026-11", quelle: QUELLE });
    setzeFachVerfaelle(t.db, {
      lagerortId: "rtw", quelle: QUELLE, werte: [{ sollPositionId: "schublade", verfall: "2028-01" }],
    });
    expect(einheit("rtw", "kompresse")).toBe("2026-11");
  });

  it("fasst nur den gemeldeten Artikel an — die Binde und der KTW bleiben", () => {
    setzeVerfall(t.db, { lagerortId: "rtw", artikelId: "binde", verfall: "2026-08", quelle: QUELLE });
    setzeVerfall(t.db, { lagerortId: "ktw", artikelId: "kompresse", verfall: "2026-09", quelle: QUELLE });
    setzeFachVerfaelle(t.db, {
      lagerortId: "rtw", quelle: QUELLE, werte: [{ sollPositionId: "schublade", verfall: "2028-01" }],
    });
    expect(einheit("rtw", "binde")).toBe("2026-08");
    expect(einheit("ktw", "kompresse")).toBe("2026-09");
  });

  it("wirft bei einem Fach einer anderen Einheit und bei einem Grabstein", () => {
    expect(() => setzeFachVerfaelle(t.db, {
      lagerortId: "rtw", quelle: QUELLE, werte: [{ sollPositionId: "ktw-kompresse", verfall: "2027-01" }],
    })).toThrow(/Fach gehört nicht/);
    t.db.update(sollPositionen).set({ entfernt: true }).where(eq(sollPositionen.id, "rucksack")).run();
    expect(() => setzeFachVerfaelle(t.db, {
      lagerortId: "rtw", quelle: QUELLE, werte: [{ sollPositionId: "rucksack", verfall: "2027-01" }],
    })).toThrow(/Fach gehört nicht/);
  });

  it("wirft bei einem formal falschen Monat", () => {
    expect(() => setzeFachVerfaelle(t.db, {
      lagerortId: "rtw", quelle: QUELLE, werte: [{ sollPositionId: "schublade", verfall: "2027-13" }],
    })).toThrow(/YYYY-MM/);
  });
});

describe("artikelweite Schreibwege verwerfen das Fachdetail", () => {
  const beideFaecher = () => setzeFachVerfaelle(t.db, {
    lagerortId: "rtw", quelle: QUELLE,
    werte: [{ sollPositionId: "schublade", verfall: "2027-03" }, { sollPositionId: "rucksack", verfall: "2027-06" }],
  });

  it("setzeVerfall (Verwaltung, Aussondern): ein Datum für den Artikel, kein Fachdetail mehr", () => {
    beideFaecher();
    setzeVerfall(t.db, { lagerortId: "rtw", artikelId: "kompresse", verfall: "2027-09", quelle: QUELLE });
    expect(fach()).toEqual({});
    expect(einheit("rtw", "kompresse")).toBe("2027-09");
  });

  it("loescheVerfallEintrag: ohne Einheitszeile kein Fachdetail", () => {
    beideFaecher();
    loescheVerfallEintrag(t.db, "rtw", "kompresse");
    expect(fach()).toEqual({});
  });

  it("uebernimmVerfall: ein früheres Datum kommt am Zielort an → dort fällt das Detail", () => {
    beideFaecher();
    setzeVerfall(t.db, { lagerortId: "ktw", artikelId: "kompresse", verfall: "2026-10", quelle: QUELLE });
    uebernimmVerfall(t.db, { vonLagerortId: "ktw", nachLagerortId: "rtw", artikelId: "kompresse" });
    expect(fach()).toEqual({});
    expect(einheit("rtw", "kompresse")).toBe("2026-10");
  });

  it("uebernimmVerfall: ein SPÄTERES Datum ändert am Zielort nichts — das Detail bleibt", () => {
    beideFaecher();
    setzeVerfall(t.db, { lagerortId: "ktw", artikelId: "kompresse", verfall: "2030-01", quelle: QUELLE });
    uebernimmVerfall(t.db, { vonLagerortId: "ktw", nachLagerortId: "rtw", artikelId: "kompresse" });
    expect(fach()).toEqual({ schublade: "2027-03", rucksack: "2027-06" });
  });
});

describe("die Lesewege je Fach", () => {
  it("fachVerfallFuerLagerort: nur aktive Fächer dieser Einheit", () => {
    setzeFachVerfaelle(t.db, {
      lagerortId: "rtw", quelle: QUELLE,
      werte: [{ sollPositionId: "schublade", verfall: "2027-03" }, { sollPositionId: "rucksack", verfall: "2027-06" }],
    });
    t.db.update(sollPositionen).set({ entfernt: true }).where(eq(sollPositionen.id, "rucksack")).run();
    expect(Object.fromEntries(fachVerfallFuerLagerort(t.db, "rtw"))).toEqual({ schublade: "2027-03" });
    expect(fachVerfallFuerLagerort(t.db, "ktw").size).toBe(0);
  });

  it("lagerortVerfallListe trägt die Fächer an der Zeile des Artikels — die Übersicht zeigt sie", () => {
    setzeFachVerfaelle(t.db, {
      lagerortId: "rtw", quelle: QUELLE, jetzt: NOW,
      werte: [{ sollPositionId: "schublade", verfall: "2027-03" }, { sollPositionId: "rucksack", verfall: "2027-06" }],
    });
    const zeile = lagerortVerfallListe(t.db, { lagerortId: "rtw" }, NOW)
      .find((z) => z.artikelId === "kompresse")!;
    expect(zeile.verfall).toBe("2027-03");
    // IDA-435: in der Fachfolge des Checks, nicht nach `sort` — „Rucksack" vor „Schublade 1".
    expect(zeile.faecher.map((f) => [f.fachLabel, f.verfall])).toEqual([
      ["Rucksack", "2027-06"], ["Schublade 1", "2027-03"],
    ]);
  });

  it("fachVerfallJeArtikel: nur Artikel mit mehreren Fächern, in Fach-Reihenfolge, ohne Datum als —", () => {
    setzeFachVerfaelle(t.db, {
      lagerortId: "rtw", quelle: QUELLE, jetzt: NOW, werte: [{ sollPositionId: "rucksack", verfall: "2027-06" }],
    });
    const m = fachVerfallJeArtikel(t.db, "rtw", NOW);
    expect([...m.keys()]).toEqual([fachSchluessel("rtw", "kompresse")]);
    expect(m.get(fachSchluessel("rtw", "kompresse"))!.map((f) => [f.fachLabel, f.verfall, f.text])).toEqual([
      ["Rucksack", "2027-06", expect.any(String)],
      ["Schublade 1", null, "—"],
    ]);
  });

  it("fachVerfallJeArtikel: Fächer natürlich sortiert wie im Check — „Fach 2“ vor „Fach 10“ (IDA-435)", () => {
    t.db.insert(sollPositionen).values([
      // `sort` bewusst gegen die Fachfolge: es entscheidet erst innerhalb eines Fachs.
      { id: "fach-10", fahrzeugId: "ktw", fachLabel: "Fach 10", sort: 0, artikelId: "binde", soll: 1 },
      { id: "fach-2", fahrzeugId: "ktw", fachLabel: "Fach 2", sort: 9, artikelId: "binde", soll: 1 },
    ]).run();
    const m = fachVerfallJeArtikel(t.db, "ktw", NOW);
    expect(m.get(fachSchluessel("ktw", "binde"))!.map((f) => f.fachLabel)).toEqual(["Fach 2", "Fach 10"]);
  });
});

describe("das Audit je Fach ist gebündelt — ein Eintrag je Vorgang, Aktion und Einheit", () => {
  const protokoll = () => t.db.all<{ action: string; object_type: string; object_ref: string }>(
    sql`select action, object_type, object_ref from audit_outbox
        where object_type in ('fach_verfall', 'fach_verfaelle') order by rowid`,
  );
  const ref = (id: string) => safeAuditReference(id);

  it("viele Fächer in einem Check → EIN Eintrag „angelegt“ an der Einheit, keiner je Fach", () => {
    const vorher = protokoll().length;
    setzeFachVerfaelle(t.db, {
      lagerortId: "rtw", quelle: QUELLE, jetzt: NOW,
      werte: [
        { sollPositionId: "schublade", verfall: "2027-03" },
        { sollPositionId: "rucksack", verfall: "2027-06" },
        { sollPositionId: "binde-rtw", verfall: "2028-01" },
      ],
    });
    expect(protokoll().slice(vorher)).toEqual([
      { action: "create", object_type: "fach_verfaelle", object_ref: ref("rtw") },
    ]);
  });

  it("gemischt: je Aktion ein Eintrag, und ohne Änderung keiner", () => {
    setzeFachVerfaelle(t.db, {
      lagerortId: "rtw", quelle: QUELLE, jetzt: NOW,
      werte: [{ sollPositionId: "schublade", verfall: "2027-03" }, { sollPositionId: "rucksack", verfall: "2027-06" }],
    });
    const vorher = protokoll().length;
    setzeFachVerfaelle(t.db, {
      lagerortId: "rtw", quelle: QUELLE, jetzt: NOW,
      werte: [
        { sollPositionId: "schublade", verfall: "2027-04" },
        { sollPositionId: "rucksack", verfall: null },
        { sollPositionId: "binde-rtw", verfall: "2028-01" },
      ],
    });
    expect(protokoll().slice(vorher).map((z) => z.action).sort()).toEqual(["create", "delete", "update"]);

    const danach = protokoll().length;
    // Ein leerer Wert auf einem Fach ohne Datum ändert nichts — und protokolliert nichts.
    setzeFachVerfaelle(t.db, {
      lagerortId: "rtw", quelle: QUELLE, jetzt: NOW, werte: [{ sollPositionId: "rucksack", verfall: null }],
    });
    expect(protokoll().length).toBe(danach);
  });

  it("ein artikelweites Datum verwirft die Fächer mit EINEM Eintrag „gelöscht“", () => {
    setzeFachVerfaelle(t.db, {
      lagerortId: "rtw", quelle: QUELLE, jetzt: NOW,
      werte: [{ sollPositionId: "schublade", verfall: "2027-03" }, { sollPositionId: "rucksack", verfall: "2027-06" }],
    });
    const vorher = protokoll().length;
    setzeVerfall(t.db, { lagerortId: "rtw", artikelId: "kompresse", verfall: "2027-01", quelle: QUELLE });
    expect(protokoll().slice(vorher)).toEqual([
      { action: "delete", object_type: "fach_verfaelle", object_ref: ref("rtw") },
    ]);
    // Noch einmal: nichts mehr zu verwerfen, kein Eintrag.
    setzeVerfall(t.db, { lagerortId: "rtw", artikelId: "kompresse", verfall: "2027-02", quelle: QUELLE });
    expect(protokoll().length).toBe(vorher + 1);
  });

  it("eine zurückgerollte Meldung hinterlässt keinen Eintrag", () => {
    const vorher = protokoll().length;
    expect(() => t.db.transaction((tx) => {
      setzeFachVerfaelle(tx, {
        lagerortId: "rtw", quelle: QUELLE, jetzt: NOW, werte: [{ sollPositionId: "schublade", verfall: "2027-03" }],
      });
      throw new Error("Abbruch");
    })).toThrow("Abbruch");
    expect(protokoll().length).toBe(vorher);
  });
});
