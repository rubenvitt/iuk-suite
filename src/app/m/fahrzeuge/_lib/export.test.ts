import { describe, expect, it } from "vitest";
import { blatt } from "@/core/export";
import { setzeAktiv, speichereFahrzeug } from "./daten";
import { fahrzeugEingabe } from "./eingabe";
import { ladeAkten, speicherePruefung, speichereTechnik } from "./akte/daten";
import { alsPs, EXPORT_BLATT, EXPORT_SPALTEN, exportDateiname, exportZeilen, naechsterTermin } from "./export";
import { testDb, type TestDb } from "./testDb";

const HEUTE = "2026-12-28";

function fahrzeug(db: TestDb, abweichung: Record<string, unknown> = {}) {
  return speichereFahrzeug(db, null, fahrzeugEingabe.parse({
    art: "fahrzeug", typ: "KdoW", funkrufname: "Rotkreuz Uelzen 40-10-1", funkkenner: "40-10-1", kennzeichen: "UE-RK 131", standort: "Uelzen", bemerkung: "", aktiv: true, ...abweichung,
  }));
}

/** Kopf → Wert einer Zeile, damit die Prüfung nicht an der Spaltenreihenfolge hängt. */
function zeile(db: TestDb, index = 0): Record<string, string | number | null> {
  const z = exportZeilen(ladeAkten(db, { mitInaktiven: true }), HEUTE)[index];
  return Object.fromEntries(EXPORT_SPALTEN.map((s) => [s.kopf, s.wert(z)]));
}

describe("Fahrzeugliste als Excel", () => {
  it("trägt Stammdaten, Technik und den nächsten Termin", () => {
    const db = testDb();
    const f = fahrzeug(db);
    speichereTechnik(db, f.id, {
      modell: "Audi Q5 40 TDI", baujahr: 2021, laengeCm: 468, breiteCm: 189, hoeheCm: 166, zggKg: 2475, leerKg: 1890,
      staerke: [1, 1, 1], sitze: 3, tragen: 0, motorArt: "diesel", tueren: 5, leistungKw: 140, reifenJeAchse: [2, 2], fuehrerschein: "B",
      besonderheiten: ["Sondersignal", "Allrad"],
    });
    speicherePruefung(db, f.id, null, { art: "HU", name: "HU (TÜV)", monate: 24, kmAbstand: null, zuletzt: "2025-03-10", vonHand: null }, HEUTE);
    expect(zeile(db)).toMatchObject({
      Funkrufname: "Rotkreuz Uelzen 40-10-1", Funkkenner: "40-10-1", Kennzeichen: "UE-RK 131", Typ: "KdoW", Art: "Fahrzeug",
      Status: "im Dienst", Modell: "Audi Q5 40 TDI", Sitze: 3, "Stärke": "1/1/1", Antrieb: "Diesel", "Leistung kW": 140, "Leistung PS": 190,
      "zGG kg": 2475, "Länge m": 4.68, Besonderheiten: "Sondersignal, Allrad", "HU fällig": "2027-03-10", "UVV fällig": null,
    });
  });

  it("nimmt Fahrzeuge außer Dienst mit und lässt Unbekanntes leer", () => {
    const db = testDb();
    const f = fahrzeug(db, { art: "anhaenger", typ: "Anhänger", funkrufname: "Anhänger Betreuung", funkkenner: "", kennzeichen: "" });
    setzeAktiv(db, f.id, false);
    expect(zeile(db)).toMatchObject({ Art: "Anhänger", Status: "außer Dienst", Kennzeichen: null, Modell: null, "Leistung PS": null, Besonderheiten: "" });
  });

  it("der früheste Termin einer Art gewinnt", () => {
    const db = testDb();
    const f = fahrzeug(db);
    speicherePruefung(db, f.id, null, { art: "Weitere", name: "Feuerlöscher", monate: 24, kmAbstand: null, zuletzt: "2026-01-01", vonHand: null }, HEUTE);
    speicherePruefung(db, f.id, null, { art: "Weitere", name: "Verbandkasten", monate: 12, kmAbstand: null, zuletzt: "2026-01-01", vonHand: null }, HEUTE);
    const [z] = exportZeilen(ladeAkten(db), HEUTE);
    expect(naechsterTermin(z.stand, "Weitere")).toBe("2027-01-01");
    expect(naechsterTermin(z.stand, "HU")).toBeNull();
  });

  it("Köpfe stehen in Zeile 1, Blatt und Dateiname sind fest", () => {
    const b = blatt(EXPORT_BLATT, EXPORT_SPALTEN, []);
    expect(b.name).toBe("Fahrzeuge");
    expect(b.daten[0].map((c) => c?.value)).toContain("Kennzeichen");
    expect(new Set(EXPORT_SPALTEN.map((s) => s.kopf)).size).toBe(EXPORT_SPALTEN.length);
    expect(exportDateiname(new Date("2026-12-28T10:00:00Z"))).toBe("fahrzeuge-2026-12-28.xlsx");
    expect(alsPs(150)).toBe(204);
  });
});
