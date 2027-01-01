import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { ladeGeraet, ladeUnterlage, ladeUnterlagen } from "./daten";
import { Abgelehnt, geraetAktiv, geraetAendern, geraetAnlegen, neueId, unterlageAnlegen, unterlageLoeschen, unterlageVerschieben } from "./schreiben";
import { START } from "./startbestand";
import { testDb } from "./testDb";
import { UNTERLAGEN_MAX } from "./eingabe";
import { anzeigeKopf, dateiname, istPdf, legeUnterlageAb, legeUnterlageAusDateiAb, leseUnterlage, pruefeUnterlage, entferneUnterlage, entferneUnterlagen, unterlageStrom } from "./unterlagen";
import { beginneEingang, EINGANG_VERFALL_MS, eingangAusBytes, haengeAn, raeumeEingangAuf, schliesseEingang, verwirfEingang } from "./eingang";
import { UNTERLAGE_MAX_BYTES, UNTERLAGE_STUECK_BYTES } from "./unterlagenGrenzen";
import { readdir, stat, utimes } from "node:fs/promises";

const K = { jetzt: Date.UTC(2026, 10, 4, 8), heute: "2026-11-04", wer: "Verwalter Technik" };
const BASIS = {
  gruppeId: START.gruppe.technik, artId: START.art.stromerzeuger, name: "Stromerzeuger 8 kVA", hersteller: "", typ: "",
  seriennr: "", hiorgId: "", ortArt: "lager" as const, ort: "Lager", fahrzeugId: null, fach: "", stunden: null, hinweise: "", pruefanleitung: "",
};

function mitGeraet() {
  const db = testDb();
  return { db, id: geraetAnlegen(db, { ...BASIS, vorlage: null }, K) };
}

describe("Hinweise am Gerät", () => {
  it("stehen am Gerät und lassen sich ändern", () => {
    const { db, id } = mitGeraet();
    expect(ladeGeraet(db, id, "2026-11-04")!.hinweise).toBe("");
    geraetAendern(db, id, { ...BASIS, hinweise: "Nur im Freien betreiben." }, K);
    expect(ladeGeraet(db, id, "2026-11-04")!.hinweise).toBe("Nur im Freien betreiben.");
  });
});

describe("Unterlagen am Gerät", () => {
  it("hängen hinten an, lassen sich ordnen und entfernen", () => {
    const { db, id } = mitGeraet();
    const a = neueId();
    const b = neueId();
    unterlageAnlegen(db, id, { id: a, titel: "Kurzanleitung", typ: "pdf", bytes: 1000 }, K);
    unterlageAnlegen(db, id, { id: b, titel: "Handbuch", typ: "pdf", bytes: 2000 }, K);
    expect(ladeUnterlagen(db, id).map((u) => u.titel)).toEqual(["Kurzanleitung", "Handbuch"]);
    unterlageVerschieben(db, b, -1);
    expect(ladeUnterlagen(db, id).map((u) => u.titel)).toEqual(["Handbuch", "Kurzanleitung"]);
    unterlageVerschieben(db, b, -1);
    expect(ladeUnterlagen(db, id).map((u) => u.titel)).toEqual(["Handbuch", "Kurzanleitung"]);
    expect(ladeUnterlage(db, a)).toMatchObject({ geraetId: id, gruppeId: START.gruppe.technik, aktiv: true, typ: "pdf" });
    unterlageLoeschen(db, a);
    expect(ladeUnterlagen(db, id).map((u) => u.id)).toEqual([b]);
  });

  it("nimmt an einem ausgemusterten Gerät nichts an und deckelt die Zahl", () => {
    const { db, id } = mitGeraet();
    for (let i = 0; i < UNTERLAGEN_MAX; i++) unterlageAnlegen(db, id, { id: neueId(), titel: `Blatt ${i}`, typ: "bild", bytes: 1 }, K);
    expect(() => unterlageAnlegen(db, id, { id: neueId(), titel: "zu viel", typ: "bild", bytes: 1 }, K)).toThrow(Abgelehnt);
    geraetAktiv(db, id, false, K);
    const { db: db2, id: id2 } = mitGeraet();
    geraetAktiv(db2, id2, false, K);
    expect(() => unterlageAnlegen(db2, id2, { id: neueId(), titel: "Handbuch", typ: "pdf", bytes: 1 }, K)).toThrow(Abgelehnt);
  });
});

describe("Dateien der Unterlagen", () => {
  let dir: string;
  const vorher = process.env.DATA_DIR;
  beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), "wartung-unterlagen-")); process.env.DATA_DIR = dir; });
  afterEach(async () => { process.env.DATA_DIR = vorher; await rm(dir, { recursive: true, force: true }); });

  it("erkennt ein PDF an den ersten Bytes, nicht am Namen", async () => {
    const pdf = new TextEncoder().encode("%PDF-1.7\n%…\n");
    expect(istPdf(pdf)).toBe(true);
    expect(await pruefeUnterlage(pdf)).toMatchObject({ typ: "pdf" });
    expect(await pruefeUnterlage(new TextEncoder().encode("<html><script>alert(1)</script>"))).toBeNull();
    expect(await pruefeUnterlage(new Uint8Array(0))).toBeNull();
  });

  it("rechnet ein Bild neu und legt es ab", async () => {
    const { default: sharp } = await import("sharp");
    const png = await sharp({ create: { width: 40, height: 20, channels: 3, background: "#c8000f" } }).png().toBuffer();
    const r = await pruefeUnterlage(new Uint8Array(png));
    expect(r?.typ).toBe("bild");
    expect(r!.inhalt.subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
    const id = neueId();
    await legeUnterlageAb(id, "bild", r!.inhalt);
    expect(await leseUnterlage(id, "bild")).toEqual(r!.inhalt);
    await entferneUnterlage(id, "bild");
    expect(await leseUnterlage(id, "bild")).toBeNull();
  });

  it("legt ein PDF von der Platte ab, ohne es neu zu schreiben, und liefert es als Strom", async () => {
    const pdf = new TextEncoder().encode("%PDF-1.7\n" + "x".repeat(5000));
    const quelle = await eingangAusBytes(pdf);
    const id = neueId();
    expect(await legeUnterlageAusDateiAb(id, quelle)).toEqual({ typ: "pdf", bytes: pdf.byteLength });
    await expect(stat(quelle)).rejects.toThrow();
    const s = await unterlageStrom(id, "pdf");
    expect(s?.bytes).toBe(pdf.byteLength);
    expect(new Uint8Array(await new Response(s!.strom).arrayBuffer())).toEqual(pdf);
    expect(await unterlageStrom(neueId(), "pdf")).toBeNull();
  });

  it("rechnet ein Bild von der Platte neu und räumt Abgelehntes weg", async () => {
    const { default: sharp } = await import("sharp");
    const png = await sharp({ create: { width: 40, height: 20, channels: 3, background: "#c8000f" } }).png().toBuffer();
    const id = neueId();
    expect(await legeUnterlageAusDateiAb(id, await eingangAusBytes(new Uint8Array(png)))).toMatchObject({ typ: "bild" });
    expect((await leseUnterlage(id, "bild"))!.subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
    const html = await eingangAusBytes(new TextEncoder().encode("<html><script>alert(1)</script>"));
    expect(await legeUnterlageAusDateiAb(neueId(), html)).toBeNull();
    await expect(stat(html)).rejects.toThrow();
  });

  it("baut aus keiner fremden ID einen Pfad", async () => {
    await expect(leseUnterlage("../../etc/passwd", "pdf")).rejects.toThrow();
  });

  it("gibt dem Browser einen sauberen Dateinamen", () => {
    expect(dateiname('Betriebsanleitung: "SEA" 8/kVA', "pdf")).toBe("Betriebsanleitung SEA 8 kVA.pdf");
    expect(anzeigeKopf("Kurzanleitung Zeltheizung", "bild")).toBe(
      `inline; filename="Kurzanleitung Zeltheizung.jpg"; filename*=UTF-8''Kurzanleitung%20Zeltheizung.jpg`,
    );
    expect(anzeigeKopf("Größe", "pdf")).toContain(`filename="Groe.pdf"`);
  });
});

describe("entferneUnterlagen", () => {
  it("ein Fehler bei einer Datei wirft nicht und die übrigen werden trotzdem entfernt", async () => {
    const weg: string[] = [];
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const entferne = async (id: string) => { if (id === "u-1") throw new Error("EACCES"); weg.push(id); };
    await expect(entferneUnterlagen([{ id: "u-1", typ: "pdf" }, { id: "u-2", typ: "bild" }], entferne)).resolves.toBeUndefined();
    expect(weg).toEqual(["u-2"]);
    expect(log).toHaveBeenCalledTimes(1);
    log.mockRestore();
  });
});

describe("Unterlagen in Stücken", () => {
  let dir: string;
  const vorher = process.env.DATA_DIR;
  const wer = { geraetId: neueId(), sub: "verwalter-1" };
  beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), "wartung-eingang-")); process.env.DATA_DIR = dir; });
  afterEach(async () => { process.env.DATA_DIR = vorher; await rm(dir, { recursive: true, force: true }); });

  it("setzt Stücke in der Reihenfolge zusammen und schließt erst, wenn alles da ist", async () => {
    const id = (await beginneEingang(wer, 10))!;
    expect(await haengeAn(id, wer, 0, new TextEncoder().encode("%PDF-"))).toEqual({ ok: true, bytes: 5 });
    expect(await schliesseEingang(id, wer)).toBeNull();
    // Ein Stück an der falschen Stelle nennt die richtige.
    expect(await haengeAn(id, wer, 0, new TextEncoder().encode("12345"))).toEqual({ ok: false, grund: "versatz", erwartet: 5 });
    expect(await haengeAn(id, wer, 5, new TextEncoder().encode("123456"))).toEqual({ ok: false, grund: "zu_gross" });
    expect(await haengeAn(id, wer, 5, new TextEncoder().encode("1.7\n0"))).toEqual({ ok: true, bytes: 10 });
    const pfad = (await schliesseEingang(id, wer))!;
    expect(await legeUnterlageAusDateiAb(neueId(), pfad)).toEqual({ typ: "pdf", bytes: 10 });
    expect(await readdir(join(dir, "wartung", "unterlagen", "eingang"))).toEqual([]);
  });

  it("IDA-517 — zwei gleiche Stücke zugleich: genau eins wird angehängt", async () => {
    const id = (await beginneEingang(wer, 20))!;
    const stueck = new TextEncoder().encode("%PDF-");
    const r = await Promise.all([haengeAn(id, wer, 0, stueck), haengeAn(id, wer, 0, stueck)]);
    expect(r).toEqual([{ ok: true, bytes: 5 }, { ok: false, grund: "versatz", erwartet: 5 }]);
    expect((await stat(join(dir, "wartung", "unterlagen", "eingang", `${id}.teil`))).size).toBe(5);
  });

  it("IDA-517 — schließen gibt eine eigene Datei zurück, und nur einmal", async () => {
    const id = (await beginneEingang(wer, 5))!;
    // Das letzte Stück ist noch unterwegs, und der Abschluss kommt zweimal.
    const [, a, b] = await Promise.all([haengeAn(id, wer, 0, new TextEncoder().encode("%PDF-")), schliesseEingang(id, wer), schliesseEingang(id, wer)]);
    expect(a).not.toContain(id);
    expect(b).toBeNull();
    expect(await readdir(join(dir, "wartung", "unterlagen", "eingang"))).toEqual([basename(a!)]);
    expect(await haengeAn(id, wer, 5, new Uint8Array(1))).toEqual({ ok: false, grund: "unbekannt" });
  });

  it("gehört einer Person an einem Gerät", async () => {
    const id = (await beginneEingang(wer, 5))!;
    const fremd = { ...wer, sub: "jemand-anders" };
    expect(await haengeAn(id, fremd, 0, new Uint8Array(5))).toEqual({ ok: false, grund: "unbekannt" });
    expect(await haengeAn(id, { ...wer, geraetId: neueId() }, 0, new Uint8Array(5))).toEqual({ ok: false, grund: "unbekannt" });
    await haengeAn(id, wer, 0, new Uint8Array(5));
    expect(await schliesseEingang(id, fremd)).toBeNull();
    await verwirfEingang(id, fremd);
    expect(await schliesseEingang(id, wer)).not.toBeNull();
  });

  it("nimmt bis 200 MB an, aber kein Stück über die Stückgröße", async () => {
    expect(UNTERLAGE_MAX_BYTES).toBe(200 * 1024 * 1024);
    expect(await beginneEingang(wer, UNTERLAGE_MAX_BYTES + 1)).toBeNull();
    expect(await beginneEingang(wer, 0)).toBeNull();
    const id = (await beginneEingang(wer, UNTERLAGE_MAX_BYTES))!;
    expect(id).toBeTruthy();
    expect(await haengeAn(id, wer, 0, new Uint8Array(UNTERLAGE_STUECK_BYTES + 1))).toEqual({ ok: false, grund: "zu_gross" });
    expect(await haengeAn(id, wer, 0, new Uint8Array(UNTERLAGE_STUECK_BYTES))).toEqual({ ok: true, bytes: UNTERLAGE_STUECK_BYTES });
    await verwirfEingang(id, wer);
    expect(await readdir(join(dir, "wartung", "unterlagen", "eingang"))).toEqual([]);
  });

  it("räumt liegengebliebene Eingänge weg", async () => {
    const alt = (await beginneEingang(wer, 5))!;
    const ordner = join(dir, "wartung", "unterlagen", "eingang");
    const damals = new Date(Date.now() - EINGANG_VERFALL_MS - 60_000);
    for (const n of await readdir(ordner)) await utimes(join(ordner, n), damals, damals);
    const neu = (await beginneEingang(wer, 5))!;
    expect((await readdir(ordner)).sort()).toEqual([`${neu}.json`, `${neu}.teil`].sort());
    expect(await haengeAn(alt, wer, 0, new Uint8Array(5))).toEqual({ ok: false, grund: "unbekannt" });
    await raeumeEingangAuf(Date.now() + 2 * EINGANG_VERFALL_MS);
    expect(await readdir(ordner)).toEqual([]);
  });
});
