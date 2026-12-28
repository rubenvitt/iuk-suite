import { describe, expect, it } from "vitest";
import { bereiche, revisionen, seiten } from "../_db/schema";
import { SEED_BEREICHE, seedLokalWiki } from "./seedLokal";
import { testDb } from "./testDb";

describe("lokale Demodaten", () => {
  it("legen Bereiche, Seiten und einen Freigabelink an — und beim zweiten Lauf nichts doppelt", async () => {
    const db = testDb();
    await seedLokalWiki(db);
    const anzahl = () => [db.select().from(bereiche).all().length, db.select().from(seiten).all().length, db.select().from(revisionen).all().length];
    const nachEinem = anzahl();
    expect(nachEinem[0]).toBe(SEED_BEREICHE.length);
    expect(nachEinem[1]).toBe(SEED_BEREICHE.flatMap((b) => b.seiten).length);
    expect(db.select().from(bereiche).all().filter((b) => b.freigabeAn).map((b) => b.slug)).toEqual(["funk"]);
    expect(await seedLokalWiki(db)).toEqual(["wiki: alles vorhanden, nichts geändert"]);
    expect(anzahl()).toEqual(nachEinem);
  });

  it("ohne echte Namen: geändert von steht eine Rolle", async () => {
    const db = testDb();
    await seedLokalWiki(db);
    const namen = new Set(db.select().from(seiten).all().map((s) => s.geaendertVonName));
    expect([...namen].sort()).toEqual(["Ausbildung", "Gruppe I&K", "Gruppe UAV", "Zugführung"]);
  });
});
