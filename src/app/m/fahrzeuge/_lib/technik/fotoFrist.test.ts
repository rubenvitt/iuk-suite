import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fahrzeugmeldung, meldungsergaenzung } from "../../_db/schema";
import { speichereFahrzeug } from "../daten";
import { fahrzeugEingabe } from "../eingabe";
import { testDb, type TestDb } from "../testDb";
import { bearbeiteMeldung, speichereMeldungen } from "./daten";
import { loescheAbgelaufeneFotos } from "./fotoFrist";
import { legeFotoAb, leseFoto } from "./fotos";

const GRENZE = "2026-12-30";
const id = (n: number) => `meldung-${String(n).padStart(13, "0")}`;
const ergaenzungId = (n: number) => `ergaenz-${String(n).padStart(13, "0")}`;

let ordner: string;
let db: TestDb;
let stammId: string;
beforeEach(() => {
  ordner = mkdtempSync(join(tmpdir(), "fahrzeuge-frist-"));
  vi.stubEnv("DATA_DIR", ordner);
  db = testDb();
  stammId = speichereFahrzeug(db, null, fahrzeugEingabe.parse({
    art: "fahrzeug", typ: "RTW", funkrufname: "Rotkreuz Uelzen 11-83-1", funkkenner: "11-83-1", kennzeichen: "", standort: "Uelzen", bemerkung: "", aktiv: true,
  })).id;
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(ordner, { recursive: true, force: true });
});

/** `erledigt`: das eingetragene Datum und der Tag, an dem es eingetragen wurde. */
async function melde(n: number, erledigt: { am: string; eingetragen: string } | null, fotos = 1): Promise<void> {
  if (fotos > 0) await legeFotoAb("meldungen", id(n), 0, Buffer.from("jpeg"));
  await legeFotoAb("ergaenzungen", ergaenzungId(n), 0, Buffer.from("jpeg"));
  const gemeldet = new Date("2026-01-01T09:00:00Z");
  speichereMeldungen(db, {
    stammId, vorgangId: `vorgang-${n}`, herkunft: "direkt", name: "Alex Beispiel",
    meldungen: [{ position: 0, id: id(n), kategorie: null, punkt: null, beschreibung: "Delle", schadensstelle: null, einschaetzung: "einsatzbereit", fotos }],
  }, gemeldet);
  db.insert(meldungsergaenzung).values({
    id: ergaenzungId(n), meldungId: id(n), name: "Alex Beispiel", am: gemeldet, beobachtung: "größer", fotos: 1, checkId: null, vorgangId: `erg-${n}`,
  }).run();
  if (erledigt) {
    bearbeiteMeldung(db, id(n), { status: "erledigt", zustaendig: "", notizen: "", massnahme: "ausgebeult", erledigtAm: erledigt.am },
      "Fuhrpark", erledigt.eingetragen, new Date(`${erledigt.eingetragen}T09:00:00Z`));
  }
}
const fotos = (n: number) => ({
  meldung: db.select({ n: fahrzeugmeldung.fotos }).from(fahrzeugmeldung).where(eq(fahrzeugmeldung.id, id(n))).get()?.n,
  ergaenzung: db.select({ n: meldungsergaenzung.fotos }).from(meldungsergaenzung).where(eq(meldungsergaenzung.id, ergaenzungId(n))).get()?.n,
});

describe("Fotos erledigter Meldungen nach Ablauf", () => {
  it("löscht Fotos von Meldung und Ergänzung, lässt offene und jüngere stehen", async () => {
    await melde(1, { am: GRENZE, eingetragen: GRENZE });
    await melde(2, { am: "2026-12-31", eingetragen: "2026-12-31" });
    await melde(3, null);
    expect(loescheAbgelaufeneFotos(db, GRENZE)).toBe(1);
    expect(fotos(1)).toEqual({ meldung: 0, ergaenzung: 0 });
    expect(await leseFoto("meldungen", id(1), 0)).toBeNull();
    expect(await leseFoto("ergaenzungen", ergaenzungId(1), 0)).toBeNull();
    for (const n of [2, 3]) {
      expect(fotos(n)).toEqual({ meldung: 1, ergaenzung: 1 });
      expect(await leseFoto("meldungen", id(n), 0)).not.toBeNull();
      expect(await leseFoto("ergaenzungen", ergaenzungId(n), 0)).not.toBeNull();
    }
    expect(loescheAbgelaufeneFotos(db, GRENZE)).toBe(0);
  });

  it("zählt ab dem Eintragen, wenn das Erledigt-Datum weit zurückliegt", async () => {
    await melde(1, { am: "2026-02-01", eingetragen: "2027-12-30" });
    expect(loescheAbgelaufeneFotos(db, GRENZE)).toBe(0);
    expect(await leseFoto("meldungen", id(1), 0)).not.toBeNull();
  });

  it("findet auch eine Meldung, bei der nur die Ergänzung ein Foto hat", async () => {
    await melde(1, { am: GRENZE, eingetragen: GRENZE }, 0);
    expect(loescheAbgelaufeneFotos(db, GRENZE)).toBe(1);
    expect(fotos(1)).toEqual({ meldung: 0, ergaenzung: 0 });
  });
});
