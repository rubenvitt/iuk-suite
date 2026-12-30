import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { revisionen } from "../_db/schema";
import { DATEI_MAX_BYTES } from "./dateiGrenzen";
import { dateinameAus, dateiWurzel, erkenneTyp } from "./dateien";
import { ADMIN, IUK, NUTZER, person, GRUPPE } from "./testAkteure";
import { testDb } from "./testDb";
import {
  bereichAnlegen, bereichLoeschen, dateiErsetzen, dateiLesen, dateiLoeschen, dateienDerSeite, dateiSpeichern, freigabeEinschalten, freigabeOeffnen, papierkorb, seiteAnlegen, seiteEndgueltigLoeschen, seiteLesen, seiteLoeschen,
} from "./vorgaenge";
// Der Virenscan (IDA-494): sauber, solange ein Test nichts anderes sagt. Das Protokoll prüft `core/av/upload.test.ts`.
const av = vi.hoisted(() => ({ pruefeUpload: vi.fn<(b: unknown, modul: string) => Promise<{ grund: "fund" | "scanner"; status: 422 | 503; fehler: string } | null>>(async () => null) }));
vi.mock("@/core/av/upload", () => av);

let ordner: string;
let altesDataDir: string | undefined;
beforeAll(() => { altesDataDir = process.env.DATA_DIR; ordner = mkdtempSync(join(tmpdir(), "wiki-dateien-")); process.env.DATA_DIR = ordner; });
afterAll(() => { if (altesDataDir === undefined) delete process.env.DATA_DIR; else process.env.DATA_DIR = altesDataDir; rmSync(ordner, { recursive: true, force: true }); });

const png = () => sharp({ create: { width: 4, height: 3, channels: 3, background: "#c00" } }).png().toBuffer();
const pdf = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF");

function aufbau() {
  const db = testDb();
  const funk = bereichAnlegen(db, ADMIN, { name: "Funk", lesenAlle: true, schreiben: [GRUPPE.iuk] });
  const drohnen = bereichAnlegen(db, ADMIN, { name: "Drohnen", lesen: [GRUPPE.uav], schreiben: [GRUPPE.uav] });
  const seite = seiteAnlegen(db, IUK, { bereichId: funk.id, titel: "Kanäle" });
  return { db, funk, drohnen, seite };
}

describe("Dateien an Seiten", () => {
  it("Typ an den ersten Bytes, nie am Namen", () => {
    expect(erkenneTyp(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe("png");
    expect(erkenneTyp(pdf)).toBe("pdf");
    expect(erkenneTyp(Buffer.from("<svg onload=alert(1)>"))).toBeNull();
    expect(dateinameAus("../../etc/plan.exe", "image/png")).toBe("plan.png");
    expect(dateinameAus('C:\\x\\Funk"plan.pdf', "application/pdf")).toBe("Funkplan.pdf");
  });

  it("Bild: neu geschrieben, abgelegt, mit Pfad für das Markdown; lesen mit Rechteprüfung", async () => {
    const { db, seite } = aufbau();
    const d = await dateiSpeichern(db, IUK, seite.id, { name: "plan.png", bytes: await png() });
    expect(d).toMatchObject({ art: "bild", mime: "image/png", name: "plan.png", pfad: `/dateien/${d.id}` });
    const { ablage } = dateiLesen(db, NUTZER, d.id);
    expect(erkenneTyp(readFileSync(ablage))).toBe("png");
    expect(dateienDerSeite(db, NUTZER, seite.id).map((x) => x.id)).toEqual([d.id]);
    expect(() => dateiLesen(db, person(["helfer"]), d.id)).toThrow(expect.objectContaining({ code: "nicht_gefunden" }));
  });

  it("PDF als Anhang; SVG, Text und zu Großes nicht", async () => {
    const { db, seite } = aufbau();
    expect(await dateiSpeichern(db, IUK, seite.id, { name: "a.pdf", bytes: pdf })).toMatchObject({ art: "anhang", mime: "application/pdf" });
    await expect(dateiSpeichern(db, IUK, seite.id, { name: "x.svg", bytes: Buffer.from("<svg/>") })).rejects.toMatchObject({ code: "dateityp" });
    await expect(dateiSpeichern(db, IUK, seite.id, { name: "x.png", bytes: Buffer.from("kein bild") })).rejects.toMatchObject({ code: "dateityp" });
    await expect(dateiSpeichern(db, IUK, seite.id, { name: "x.pdf", bytes: Buffer.alloc(DATEI_MAX_BYTES + 1) })).rejects.toMatchObject({ code: "zu_gross" });
  });

  it("nur mit Schreibrecht; über den Freigabelink lesbar, aber nur im eigenen Bereich", async () => {
    const { db, funk, drohnen, seite } = aufbau();
    await expect(dateiSpeichern(db, NUTZER, seite.id, { name: "a.pdf", bytes: pdf })).rejects.toMatchObject({ code: "verboten" });
    const d = await dateiSpeichern(db, IUK, seite.id, { name: "a.pdf", bytes: pdf });
    const fremd = await dateiSpeichern(db, ADMIN, seiteAnlegen(db, ADMIN, { bereichId: drohnen.id, titel: "X" }).id, { name: "b.pdf", bytes: pdf });
    const { akteur } = freigabeOeffnen(db, freigabeEinschalten(db, ADMIN, funk.id, null).freigabe.token!)!;
    expect(dateiLesen(db, akteur, d.id).datei.id).toBe(d.id);
    expect(() => dateiLesen(db, akteur, fremd.id)).toThrow(expect.objectContaining({ code: "nicht_gefunden" }));
    seiteLoeschen(db, IUK, seite.id);
    expect(() => dateiLesen(db, akteur, d.id)).toThrow(expect.objectContaining({ code: "nicht_gefunden" }));
  });

  it("IDA-494 — nichts liegt ohne sauberen Scan: Fund und fehlender Scanner lehnen ab", async () => {
    const { db, seite } = aufbau();
    for (const [grund, code] of [["fund", "schadsoftware"], ["scanner", "pruefung_nicht_moeglich"]] as const) {
      for (const bytes of [pdf, await png()]) {
        av.pruefeUpload.mockResolvedValueOnce({ grund, status: 422, fehler: "Satz" });
        await expect(dateiSpeichern(db, IUK, seite.id, { name: "a", bytes })).rejects.toMatchObject({ code, message: "Satz" });
      }
    }
    expect(av.pruefeUpload).toHaveBeenCalledWith(pdf, "wiki");
    expect(dateienDerSeite(db, IUK, seite.id)).toEqual([]);
  });

  it("IDA-494 — ersetzen ohne sauberen Scan: die alte Version bleibt, nichts liegt herum", async () => {
    const { db, seite } = aufbau();
    const d = await dateiSpeichern(db, IUK, seite.id, { name: "a.pdf", bytes: pdf });
    const vorher = readdirSync(dateiWurzel()).length;
    const neu = Buffer.concat([pdf, pdf]);
    for (const [grund, code] of [["fund", "schadsoftware"], ["scanner", "pruefung_nicht_moeglich"]] as const) {
      av.pruefeUpload.mockResolvedValueOnce({ grund, status: 422, fehler: "Satz" });
      await expect(dateiErsetzen(db, IUK, d.id, { name: "b.pdf", bytes: neu })).rejects.toMatchObject({ code });
      expect(av.pruefeUpload).toHaveBeenLastCalledWith(neu, "wiki");
    }
    expect(readFileSync(join(dateiWurzel(), d.id))).toEqual(pdf);
    expect(dateienDerSeite(db, IUK, seite.id)).toMatchObject([{ name: "a.pdf" }]);
    expect(readdirSync(dateiWurzel())).toHaveLength(vorher);
  });

  it("ersetzen: gleiche Kennung und Adresse, neuer Inhalt, auch über den Freigabelink", async () => {
    const { db, funk, seite } = aufbau();
    const d = await dateiSpeichern(db, IUK, seite.id, { name: "ordnung.pdf", bytes: pdf });
    const { akteur } = freigabeOeffnen(db, freigabeEinschalten(db, ADMIN, funk.id, null).freigabe.token!)!;
    const neu = Buffer.concat([pdf, Buffer.from("\n% Fassung 2")]);
    const n = await dateiErsetzen(db, IUK, d.id, { name: "ordnung-2027.pdf", bytes: neu });
    expect(n).toMatchObject({ id: d.id, pfad: d.pfad, name: "ordnung-2027.pdf", groesse: neu.byteLength });
    expect(readFileSync(dateiLesen(db, akteur, d.id).ablage)).toEqual(neu);
    expect(dateienDerSeite(db, IUK, seite.id)).toHaveLength(1);
  });

  it("ersetzen: abgelehnt lässt die alte Version stehen und nichts liegen", async () => {
    const { db, seite } = aufbau();
    const d = await dateiSpeichern(db, IUK, seite.id, { name: "a.pdf", bytes: pdf });
    const vorher = readdirSync(dateiWurzel()).length;
    await expect(dateiErsetzen(db, NUTZER, d.id, { name: "b.pdf", bytes: pdf })).rejects.toMatchObject({ code: "verboten" });
    await expect(dateiErsetzen(db, person(["helfer"]), d.id, { name: "b.pdf", bytes: pdf })).rejects.toMatchObject({ code: "nicht_gefunden" });
    await expect(dateiErsetzen(db, IUK, d.id, { name: "b.png", bytes: await png() })).rejects.toMatchObject({ code: "dateityp" });
    await expect(dateiErsetzen(db, IUK, d.id, { name: "b.svg", bytes: Buffer.from("<svg/>") })).rejects.toMatchObject({ code: "dateityp" });
    const laeuft = dateiErsetzen(db, IUK, d.id, { name: "b.pdf", bytes: Buffer.concat([pdf, pdf]) });
    seiteLoeschen(db, IUK, seite.id);
    await expect(laeuft).rejects.toBeInstanceOf(Error);
    expect(readFileSync(join(dateiWurzel(), d.id))).toEqual(pdf);
    expect(readdirSync(dateiWurzel())).toHaveLength(vorher);
  });

  it("endgültig aus dem Papierkorb: nur Admins, mit Unterseiten desselben Vorgangs, Fassungen und Ablage", async () => {
    const { db, funk, seite } = aufbau();
    const kind = seiteAnlegen(db, IUK, { bereichId: funk.id, titel: "Kind", elternId: seite.id });
    const frueher = seiteAnlegen(db, IUK, { bereichId: funk.id, titel: "Früher weg", elternId: seite.id });
    const d = await dateiSpeichern(db, IUK, kind.id, { name: "a.pdf", bytes: pdf });
    const { ablage } = dateiLesen(db, IUK, d.id);
    seiteLoeschen(db, IUK, frueher.id);
    await new Promise((r) => setTimeout(r, 3)); // ein eigener Löschvorgang: anderer Zeitpunkt
    await expect(seiteEndgueltigLoeschen(db, ADMIN, seite.id)).rejects.toMatchObject({ code: "ungueltig" });
    seiteLoeschen(db, IUK, seite.id);
    await expect(seiteEndgueltigLoeschen(db, IUK, seite.id)).rejects.toMatchObject({ code: "verboten" });
    expect(await seiteEndgueltigLoeschen(db, ADMIN, seite.id)).toBe(2);
    expect(existsSync(ablage)).toBe(false);
    expect(() => seiteLesen(db, ADMIN, kind.id, { auchGeloescht: true })).toThrow(expect.objectContaining({ code: "nicht_gefunden" }));
    expect(papierkorb(db, ADMIN, funk.id).map((s) => s.id)).toEqual([frueher.id]);
    expect(db.select().from(revisionen).all().map((r) => r.seiteId)).toEqual([frueher.id]);
    await seiteEndgueltigLoeschen(db, ADMIN, frueher.id);
    expect(() => bereichLoeschen(db, ADMIN, funk.id)).not.toThrow();
  });

  it("löschen entfernt Zeile und Ablage", async () => {
    const { db, seite } = aufbau();
    const d = await dateiSpeichern(db, IUK, seite.id, { name: "a.pdf", bytes: pdf });
    const { ablage } = dateiLesen(db, IUK, d.id);
    await dateiLoeschen(db, IUK, d.id);
    expect(existsSync(ablage)).toBe(false);
    expect(() => dateiLesen(db, IUK, d.id)).toThrow(expect.objectContaining({ code: "nicht_gefunden" }));
  });
});
