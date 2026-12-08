import { describe, expect, it } from "vitest";
import { pruefeStimmzettel, type Stimmzettel } from "../stimmzettel";
import {
  erzeugeAuszaehlschluessel,
  istOeffentlicherSchluessel,
  istUrnenChiffre,
  oeffneMitZettelSchluessel,
  passtInUrne,
  passtSchluessel,
  pruefeUrnenChiffre,
  verschluesseleStimmzettel,
  zettelSchluessel,
} from "./krypto";

async function zettelSchluesselSicher(chiffre: string, privat: string, wahlId: string): Promise<string> {
  const k = await zettelSchluessel(chiffre, privat, wahlId);
  if (k === null) throw new Error("Zettelschlüssel fehlt");
  return k;
}

const b64u = (b: Uint8Array) => Buffer.from(b).toString("base64url");
const ausB64u = (s: string) => new Uint8Array(Buffer.from(s, "base64url"));

const zettel: Stimmzettel = { art: "auswahl", gewaehlt: ["k1", "k2"] };

describe("Urnen-Krypto", () => {
  it("Schlüsselformat: öffentlich raw base64url, privat mit Präfix ABST1.", async () => {
    const s = await erzeugeAuszaehlschluessel();
    expect(s.oeffentlich).toMatch(/^[A-Za-z0-9_-]{87}$/); // 65 Byte
    expect(s.privat.startsWith("ABST1.")).toBe(true);
  });

  it("Rundlauf: verschlüsseln → Zettelschlüssel → öffnen", async () => {
    const s = await erzeugeAuszaehlschluessel();
    const chiffre = await verschluesseleStimmzettel(zettel, s.oeffentlich, "wahl-1");
    expect(chiffre.split(".")).toHaveLength(4);
    expect(chiffre.startsWith("v1.")).toBe(true);
    expect(istUrnenChiffre(chiffre)).toBe(true);
    expect(istUrnenChiffre(chiffre.slice(0, -1))).toBe(false);
    const k = await zettelSchluesselSicher(chiffre, s.privat, "wahl-1");
    expect(await oeffneMitZettelSchluessel(chiffre, k)).toEqual(zettel);
  });

  it("alle Chiffren gleich lang, egal wie viele Namen", async () => {
    const s = await erzeugeAuszaehlschluessel();
    const zettelListe: Stimmzettel[] = [
      { art: "auswahl", enthaltung: true },
      { art: "auswahl", gewaehlt: ["a"] },
      { art: "auswahl", gewaehlt: Array.from({ length: 12 }, (_, i) => `kandidat-mit-langer-id-${i}`) },
      { art: "einzeln", je: { a: "ja", b: "enthaltung", c: "nein" } },
    ];
    const laengen = new Set(await Promise.all(zettelListe.map(async (z) => (await verschluesseleStimmzettel(z, s.oeffentlich, "w")).length)));
    expect(laengen.size).toBe(1);
  });

  it("zu großer Zettel → wirft statt die Länge zu verraten", async () => {
    const s = await erzeugeAuszaehlschluessel();
    const riesig: Stimmzettel = { art: "auswahl", gewaehlt: Array.from({ length: 100 }, (_, i) => `id-${i}-xxxxxxxxxxxx`) };
    await expect(verschluesseleStimmzettel(riesig, s.oeffentlich, "w")).rejects.toThrow();
  });

  it("anderer privater Schlüssel → null", async () => {
    const [s, fremd] = await Promise.all([erzeugeAuszaehlschluessel(), erzeugeAuszaehlschluessel()]);
    const chiffre = await verschluesseleStimmzettel(zettel, s.oeffentlich, "wahl-1");
    const k = await zettelSchluesselSicher(chiffre, fremd.privat, "wahl-1");
    expect(await oeffneMitZettelSchluessel(chiffre, k)).toBeNull();
  });

  it("andere wahlId → null", async () => {
    const s = await erzeugeAuszaehlschluessel();
    const chiffre = await verschluesseleStimmzettel(zettel, s.oeffentlich, "wahl-1");
    const k = await zettelSchluesselSicher(chiffre, s.privat, "wahl-2");
    expect(await oeffneMitZettelSchluessel(chiffre, k)).toBeNull();
  });

  it("manipulierte oder kaputte Eingaben → null, wirft nie", async () => {
    const s = await erzeugeAuszaehlschluessel();
    const chiffre = await verschluesseleStimmzettel(zettel, s.oeffentlich, "wahl-1");
    const k = await zettelSchluesselSicher(chiffre, s.privat, "wahl-1");
    const teile = chiffre.split(".");
    const ct = teile[3];
    const gekippt = [...teile.slice(0, 3), (ct[0] === "A" ? "B" : "A") + ct.slice(1)].join(".");
    for (const [c, sch] of [
      [gekippt, k],
      ["", k],
      ["v2." + teile.slice(1).join("."), k],
      [chiffre + ".x", k],
      [chiffre, ""],
      [chiffre, "kurz"],
      [chiffre, "!!!!"],
      ["v1.a.b.c", k],
    ] as const) {
      expect(await oeffneMitZettelSchluessel(c, sch)).toBeNull();
    }
  });

  it("pruefeUrnenChiffre: gültige Chiffre ja, Punkt nicht auf der Kurve nein", async () => {
    const s = await erzeugeAuszaehlschluessel();
    const chiffre = await verschluesseleStimmzettel(zettel, s.oeffentlich, "wahl-1");
    expect(await pruefeUrnenChiffre(chiffre)).toBe(true);
    const teile = chiffre.split(".");
    const punkt = new Uint8Array(65);
    punkt[0] = 4; // unkomprimiert, (0, 0) liegt nicht auf P-256
    const falsch = [teile[0], b64u(punkt), teile[2], teile[3]].join(".");
    expect(istUrnenChiffre(falsch)).toBe(true); // Länge stimmt
    expect(await pruefeUrnenChiffre(falsch)).toBe(false);
    expect(await pruefeUrnenChiffre("v1.a.b.c")).toBe(false);
    expect(await zettelSchluessel(falsch, s.privat, "wahl-1")).toBeNull();
  });

  it("zettelSchluessel: Unsinn → null, wirft nie", async () => {
    const s = await erzeugeAuszaehlschluessel();
    const chiffre = await verschluesseleStimmzettel(zettel, s.oeffentlich, "wahl-1");
    for (const [c, p] of [
      ["", s.privat],
      ["v1.a.b.c", s.privat],
      [chiffre, ""],
      [chiffre, "ABST1.kaputt"],
      [chiffre, "ABST1." + "A".repeat(2000)],
      [chiffre, s.privat.slice(6)],
    ] as const) {
      expect(await zettelSchluessel(c, p, "wahl-1")).toBeNull();
    }
  });

  it("formal richtiger, für die Wahl ungültiger Zettel lässt sich öffnen (→ ungültig zählbar)", async () => {
    const s = await erzeugeAuszaehlschluessel();
    const fremd: Stimmzettel = { art: "auswahl", gewaehlt: ["unbekannt"] };
    const chiffre = await verschluesseleStimmzettel(fremd, s.oeffentlich, "wahl-1");
    const offen = await oeffneMitZettelSchluessel(chiffre, await zettelSchluesselSicher(chiffre, s.privat, "wahl-1"));
    expect(offen).toEqual(fremd);
    expect(pruefeStimmzettel(offen, { art: "auswahl", kandidatenIds: ["k1", "k2"], plaetze: 1 })).toBeNull();
  });

  it("Auffüllung mit Nicht-Null-Bytes → null", async () => {
    const s = await erzeugeAuszaehlschluessel();
    const chiffre = await verschluesseleStimmzettel(zettel, s.oeffentlich, "wahl-1");
    const k = await zettelSchluesselSicher(chiffre, s.privat, "wahl-1");
    const [v, epk, ivS] = chiffre.split(".");
    const json = new TextEncoder().encode(JSON.stringify(zettel));
    const klar = new Uint8Array(1024);
    klar[0] = json.length >> 8;
    klar[1] = json.length & 0xff;
    klar.set(json, 2);
    klar[1023] = 1;
    const key = await crypto.subtle.importKey("raw", ausB64u(k), "AES-GCM", false, ["encrypt"]);
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: ausB64u(ivS) }, key, klar));
    const manipuliert = [v, epk, ivS, b64u(ct)].join(".");
    expect(await oeffneMitZettelSchluessel(manipuliert, k)).toBeNull();
    klar[1023] = 0;
    const ct0 = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: ausB64u(ivS) }, key, klar));
    expect(await oeffneMitZettelSchluessel([v, epk, ivS, b64u(ct0)].join("."), k)).toEqual(zettel);
  });

  it("passtInUrne: 20 Personen mit 21-Zeichen-IDs passen, 40 bei einzeln nicht", () => {
    const ids = (n: number) => Array.from({ length: n }, (_, i) => `k${String(i).padStart(20, "x")}`);
    expect(ids(1)[0]).toHaveLength(21);
    expect(passtInUrne({ art: "einzeln", kandidatenIds: ids(20), plaetze: 20 })).toBe(true);
    expect(passtInUrne({ art: "auswahl", kandidatenIds: ids(20), plaetze: 19 })).toBe(true);
    expect(passtInUrne({ art: "einzeln", kandidatenIds: ids(40), plaetze: 40 })).toBe(false);
  });

  it("passtInUrne deckt sich mit der Verschlüsselung (Grenzfall)", async () => {
    const s = await erzeugeAuszaehlschluessel();
    const ids = Array.from({ length: 40 }, (_, i) => `k${String(i).padStart(20, "x")}`);
    const groesste = Object.fromEntries(ids.map((id) => [id, "enthaltung" as const]));
    expect(passtInUrne({ art: "einzeln", kandidatenIds: ids, plaetze: 40 })).toBe(false);
    await expect(verschluesseleStimmzettel({ art: "einzeln", je: groesste }, s.oeffentlich, "w")).rejects.toThrow();
  });

  it("istOeffentlicherSchluessel: echter Punkt ja, privater Schlüssel oder Unsinn nein", async () => {
    const s = await erzeugeAuszaehlschluessel();
    expect(await istOeffentlicherSchluessel(s.oeffentlich)).toBe(true);
    expect(await istOeffentlicherSchluessel(s.privat)).toBe(false);
    expect(await istOeffentlicherSchluessel("kaputt")).toBe(false);
    expect(await istOeffentlicherSchluessel(b64u(new Uint8Array(65).fill(4)))).toBe(false);
  });

  it("passtSchluessel", async () => {
    const [s, fremd] = await Promise.all([erzeugeAuszaehlschluessel(), erzeugeAuszaehlschluessel()]);
    expect(await passtSchluessel(s.privat, s.oeffentlich)).toBe(true);
    expect(await passtSchluessel(fremd.privat, s.oeffentlich)).toBe(false);
    expect(await passtSchluessel("ABST1.kaputt", s.oeffentlich)).toBe(false);
    expect(await passtSchluessel(s.privat.slice(6), s.oeffentlich)).toBe(false);
    expect(await passtSchluessel(s.privat, "kaputt")).toBe(false);
  });
});
