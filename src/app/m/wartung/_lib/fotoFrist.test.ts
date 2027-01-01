import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mangel } from "../_db/schema";
import { loescheAbgelaufeneFotos } from "./fotoFrist";
import { legeFotoAb, leseFoto } from "./fotos";
import { geraetAnlegen, neueId } from "./schreiben";
import { START } from "./startbestand";
import { testDb, type TestDb } from "./testDb";

const GRENZE = "2026-12-30";
let ordner: string;
let db: TestDb;
let geraetId: string;
beforeEach(() => {
  ordner = mkdtempSync(join(tmpdir(), "wartung-frist-"));
  vi.stubEnv("DATA_DIR", ordner);
  db = testDb();
  geraetId = geraetAnlegen(db, {
    hersteller: "", typ: "", seriennr: "", hiorgId: "", ortArt: "lager", ort: "Regal 1", fahrzeugId: null, fach: "", stunden: null, hinweise: "", pruefanleitung: "",
    vorlage: null, gruppeId: START.gruppe.iuk, artId: START.art.kiste, name: "Kiste 1",
  }, { jetzt: Date.UTC(2026, 0, 1), heute: "2026-01-01" });
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(ordner, { recursive: true, force: true });
});

async function melde(behoben: string | null): Promise<string> {
  const id = neueId();
  await legeFotoAb(id, Buffer.from("jpeg"));
  db.insert(mangel).values({
    id, geraetId, text: "Kabel gebrochen", foto: true, einsatzbereit: true, gemeldetAm: Date.UTC(2026, 0, 2), gemeldetVon: "Helfer A",
    behobenAm: behoben ? Date.parse(behoben) : null, behobenVon: behoben ? "Helfer B" : null,
  }).run();
  return id;
}
const zeile = (id: string) => db.select().from(mangel).where(eq(mangel.id, id)).get();

describe("Fotos behobener Mängel nach Ablauf", () => {
  it("löscht nur, was am Grenztag oder davor behoben wurde, und lässt den Mangel stehen", async () => {
    const alt = await melde("2026-12-30T12:00:00Z");
    // 23:30 UTC am Grenztag ist in Berlin schon der Tag danach.
    const knapp = await melde("2026-12-30T23:30:00Z");
    const offen = await melde(null);
    expect(loescheAbgelaufeneFotos(db, GRENZE)).toBe(1);
    expect(zeile(alt)).toMatchObject({ foto: false, text: "Kabel gebrochen", behobenVon: "Helfer B" });
    expect(await leseFoto(alt)).toBeNull();
    for (const id of [knapp, offen]) {
      expect(zeile(id)?.foto).toBe(true);
      expect(await leseFoto(id)).not.toBeNull();
    }
    expect(loescheAbgelaufeneFotos(db, GRENZE)).toBe(0);
  });
});
