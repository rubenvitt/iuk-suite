import { describe, expect, it } from "vitest";
import { geraet, gruppe, art } from "../_db/schema";
import { aktenZuLagerbuch, wartungsgeraeteAufFahrzeug, wartungsakteZuLagerbuch } from "./bereitstellung";
import { testDb } from "./testDb";

function seed() {
  const db = testDb();
  db.insert(gruppe).values({ id: "g", name: "G", angelegtAm: 1, aktualisiertAm: 1 }).run();
  db.insert(art).values({ id: "a", name: "A", einzahl: "A", angelegtAm: 1, aktualisiertAm: 1 }).run();
  const basis = { gruppeId: "g", artId: "a", ortArt: "fahrzeug" as const, ort: "RTW 1", angelegtAm: 1, aktualisiertAm: 1 };
  db.insert(geraet).values([
    { ...basis, id: "1", name: "Kochplatte", fahrzeugId: "fz", fach: "G2" },
    { ...basis, id: "2", name: "Aus Lagerbuch", fahrzeugId: "fz", fach: "G1", lagerbuchId: "lb" },
    { ...basis, id: "3", name: "Ausgemustert", fahrzeugId: "fz", aktiv: false },
    { ...basis, id: "4", name: "Anderes Fahrzeug", fahrzeugId: "andere" },
  ]).run();
  return db;
}

describe("wartungsgeraeteAufFahrzeug", () => {
  it("gibt nur aktive Geräte ohne Lagerbuch-Herkunft des Fahrzeugs heraus", () => {
    expect(wartungsgeraeteAufFahrzeug("fz", seed())).toEqual([{ id: "1", name: "Kochplatte", fach: "G2" }]);
  });
  it("lässt die Lagerbuch-Akte unberührt", () => expect(wartungsakteZuLagerbuch("lb", seed())).toBe("2"));
  it("nennt alle Akten aus dem Lagerbuch (IDA-559)", () => expect(aktenZuLagerbuch(seed())).toEqual(new Map([["lb", "2"]])));
});
