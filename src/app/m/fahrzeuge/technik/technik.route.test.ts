import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TestDb } from "../_lib/testDb";

/*
 * IDA-490, Etappe 2 — die Routen des technischen Checks gegen eine echte Datenbank: Übergang (303, relatives
 * Location, Cookie), Senden (Riegel, Bindung an EIN Fahrzeug, Idempotenz), Fotos (Sitzung sieht nur ihr Fahrzeug).
 */
const h = vi.hoisted(() => ({ viewer: null as null | { id: string; name?: string; groups: string[] }, db: null as unknown, karten: new Set<string>() }));
vi.mock("@/core/auth", () => ({ auth: async () => (h.viewer ? { user: h.viewer } : null) }));
vi.mock("../_db/client", () => ({ getDb: () => h.db }));
vi.mock("@/app/m/lagerbuch/_lib/bereitstellung", async (original) => ({
  ...(await original<typeof import("@/app/m/lagerbuch/_lib/bereitstellung")>()),
  karteAktiv: (id: string) => h.karten.has(id),
}));

process.env.AUTH_SECRET = "test-geheimnis-technik";
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "fz-technik-"));

const { testDb } = await import("../_lib/testDb");
const { speichereFahrzeug } = await import("../_lib/daten");
const { fahrzeugEingabe } = await import("../_lib/eingabe");
const { ladeCheckKontext, sperreMitMeldung } = await import("../_lib/technik/check");
const { technikUebergang } = await import("../_lib/bereitstellung");
const { leseSitzung, stelleSitzungAus, TECHNIK_COOKIE } = await import("../_lib/technik/sitzung");
const uebergang = await import("./uebergang/route");
const senden = await import("./senden/route");
const foto = await import("./foto/route");
const abmelden = await import("./abmelden/route");

const HOST = "fahrzeuge.localtest.me:3000";

function fahrzeug(db: TestDb, kenner: string) {
  return speichereFahrzeug(db, null, fahrzeugEingabe.parse({
    art: "fahrzeug", typ: "RTW", funkrufname: `Rotkreuz Uelzen ${kenner}`, funkkenner: kenner, kennzeichen: "", standort: "Uelzen", bemerkung: "", aktiv: true,
  }));
}

async function sitzungFuer(stammId: string, karte?: string): Promise<string> {
  const token = await technikUebergang(stammId, "Karte RTW", h.db as TestDb, { karte });
  const r = await uebergang.GET(new Request(`http://${HOST}/m/fahrzeuge/technik/uebergang?u=${encodeURIComponent(token!)}`, { headers: { host: HOST } }));
  expect(r.status).toBe(303);
  expect(r.headers.get("location")).toBe("/technik");
  const keks = r.headers.get("set-cookie") ?? "";
  expect(keks).toContain(`${TECHNIK_COOKIE}=`);
  return keks.split(";")[0];
}

function sendung(db: TestDb, stammId: string, vorgangId = "vorgang-1") {
  const k = ladeCheckKontext(db, stammId)!;
  return {
    stammId, vorgangId, name: "Alex Beispiel", km: 1200, kmNiedrigerBestaetigt: false, bemerkung: "",
    punkte: k.vorlage.flatMap((x) => x.punkte.map((p) => ({
      punkt: p.schluessel, ergebnis: p.schluessel === "bremslicht" ? "mangel" : "ok", ...(p.stufe ? { stufe: "halb" } : {}),
      maengel: p.schluessel === "bremslicht"
        ? [{ art: "neu", schluessel: "m1", beschreibung: "Bremslicht links defekt", schadensstelle: "", einschaetzung: "nicht_einsatzbereit", fotos: 0 }] : [],
    }))),
    frei: [],
  };
}

function post(daten: unknown, keks?: string, kopf: Record<string, string> = {}): Promise<Response> {
  const fd = new FormData();
  fd.set("daten", JSON.stringify(daten));
  return senden.POST(new Request(`http://${HOST}/m/fahrzeuge/technik/senden`, { method: "POST", body: fd, headers: { host: HOST, ...(keks ? { cookie: keks } : {}), ...kopf } }));
}

const anzahl = (db: TestDb, t: string) => (db.$client.prepare(`SELECT count(*) AS n FROM ${t}`).get() as { n: number }).n;

beforeEach(() => {
  h.viewer = null;
  h.db = testDb();
});

describe("Übergang aus dem Lagerbuch", () => {
  it("ein falsches Token setzt kein Cookie und führt trotzdem relativ auf /technik", async () => {
    const r = await uebergang.GET(new Request(`http://${HOST}/m/fahrzeuge/technik/uebergang?u=falsch`, { headers: { host: HOST } }));
    expect(r.status).toBe(303);
    expect(r.headers.get("location")).toBe("/technik");
    expect(r.headers.get("set-cookie")).toBeNull();
  });
  it("auf einem fremden Host 404", async () => {
    const r = await uebergang.GET(new Request("http://portal.localtest.me:3000/m/fahrzeuge/technik/uebergang?u=x", { headers: { host: "portal.localtest.me:3000" } }));
    expect(r.status).toBe(404);
  });
});

describe("Senden", () => {
  it("ohne Zugriff 401, fremde Herkunft 403", async () => {
    const db = h.db as TestDb;
    const f = fahrzeug(db, "11-83-1");
    expect((await post(sendung(db, f.id))).status).toBe(401);
    const keks = await sitzungFuer(f.id);
    expect((await post(sendung(db, f.id), keks, { origin: "https://boese.example" })).status).toBe(403);
  });

  it("eine im Lagerbuch gesperrte Karte beendet die Sitzung beim nächsten Zugriff (IDA-516)", async () => {
    const db = h.db as TestDb;
    const f = fahrzeug(db, "11-83-1");
    h.karten.add("tk1");
    const keks = await sitzungFuer(f.id, "tk1");
    expect((await post(sendung(db, f.id), keks)).status).toBe(200);
    h.karten.delete("tk1");
    expect((await post(sendung(db, f.id, "vorgang-2"), keks)).status).toBe(401);
    expect(anzahl(db, "technikcheck")).toBe(1);
  });

  it("die Sitzung gilt nur für ihr Fahrzeug", async () => {
    const db = h.db as TestDb;
    const f = fahrzeug(db, "11-83-1");
    const g = fahrzeug(db, "11-83-2");
    const keks = await sitzungFuer(f.id);
    expect((await post(sendung(db, g.id), keks)).status).toBe(403);
    expect(anzahl(db, "technikcheck")).toBe(0);
  });

  it("schreibt einmal, eine Wiederholung derselben Sendung schreibt nichts Neues", async () => {
    const db = h.db as TestDb;
    const f = fahrzeug(db, "11-83-1");
    const keks = await sitzungFuer(f.id);
    const r1 = await post(sendung(db, f.id), keks);
    expect(r1.status).toBe(200);
    const a1 = await r1.json();
    const r2 = await post(sendung(db, f.id), keks);
    expect(await r2.json()).toEqual(a1);
    expect(anzahl(db, "technikcheck")).toBe(1);
    expect(anzahl(db, "fahrzeugmeldung")).toBe(1);
    const q = db.$client.prepare("SELECT quelle_typ AS typ, quelle_id AS id FROM technikcheck").get();
    expect(q).toEqual({ typ: "uebergang", id: "Karte RTW" });
  });

  it("angemeldet mit Zugang: jedes Fahrzeug, Quelle oidc", async () => {
    const db = h.db as TestDb;
    const f = fahrzeug(db, "11-83-1");
    h.viewer = { id: "sub-1", name: "Kim Muster", groups: ["fahrzeuge-nutzer"] };
    expect((await post(sendung(db, f.id))).status).toBe(200);
    expect(db.$client.prepare("SELECT quelle_typ AS typ FROM technikcheck").get()).toEqual({ typ: "oidc" });
  });

  it("eine unvollständige Sendung lehnt der Server ab wie das Telefon", async () => {
    const db = h.db as TestDb;
    const f = fahrzeug(db, "11-83-1");
    const keks = await sitzungFuer(f.id);
    const e = sendung(db, f.id);
    const r = await post({ ...e, punkte: e.punkte.slice(1) }, keks);
    expect(r.status).toBe(400);
    expect((await r.json()).feld).toMatch(/^punkt\./);
  });
});

describe("Fuhrparkcheck", () => {
  it("nur mit Konto und Verwaltungsrecht, nicht mit Zugang allein und nicht mit der Sitzung aus dem Lagerbuch", async () => {
    const db = h.db as TestDb;
    const f = fahrzeug(db, "11-83-1");
    const e = { ...sendung(db, f.id), art: "fuhrpark" };
    expect((await post(e, await sitzungFuer(f.id))).status).toBe(403);
    h.viewer = { id: "sub-1", name: "Kim Muster", groups: ["fahrzeuge-nutzer"] };
    expect((await post(e)).status).toBe(403);
    expect(anzahl(db, "technikcheck")).toBe(0);
    h.viewer = { id: "sub-2", name: "Kim Muster", groups: ["fahrzeuge-nutzer", "fahrzeuge-admin"] };
    expect((await post(e)).status).toBe(200);
    expect(db.$client.prepare("SELECT art FROM technikcheck").get()).toEqual({ art: "fuhrpark" });
    expect(db.$client.prepare("SELECT herkunft FROM fahrzeugmeldung").get()).toEqual({ herkunft: "fuhrparkcheck" });
  });
});

describe("Fotos", () => {
  it("die Sitzung sieht kein Foto eines anderen Fahrzeugs, ohne Zugriff 404", async () => {
    const db = h.db as TestDb;
    const f = fahrzeug(db, "11-83-1");
    const g = fahrzeug(db, "11-83-2");
    const id = sperreMitMeldung(db, {
      art: "technisch", stammId: g.id, vorgangId: "s", name: "Kim Muster", punkt: null, beschreibung: "Delle", schadensstelle: "", fotos: 1,
    }).meldungId;
    const keks = await sitzungFuer(f.id);
    const r = await foto.GET(new Request(`http://${HOST}/m/fahrzeuge/technik/foto?m=${id}&n=0`, { headers: { host: HOST, cookie: keks } }));
    expect(r.status).toBe(404);
    const ohne = await foto.GET(new Request(`http://${HOST}/m/fahrzeuge/technik/foto?m=${id}&n=0`, { headers: { host: HOST } }));
    expect(ohne.status).toBe(404);
  });
});

describe("Der Rahmen des Lagerbuchs um den Check (IDA-534)", () => {
  it("die Sitzung trägt das Ende des Lagerbuch-Zugangs; eine ältere ohne diesen Teil bleibt gültig", async () => {
    const mit = await stelleSitzungAus({ stammId: "fz1", quelle: "Karte: RTW", karte: "tk:1", bis: 1_798_708_539 });
    expect(await leseSitzung(mit)).toMatchObject({ stammId: "fz1", quelle: "Karte: RTW", karte: "tk:1", bis: 1_798_708_539 });
    expect(await leseSitzung(await stelleSitzungAus({ stammId: "fz1", quelle: "Karte" }))).toMatchObject({ stammId: "fz1", bis: null });
  });

  it("„Abmelden“ räumt die Sitzung und führt zum Abmelden des Lagerbuchs, nicht von fremden Seiten aus", () => {
    const post = (origin: string, von?: string) => abmelden.POST(new Request(`http://${HOST}/m/fahrzeuge/technik/abmelden`, { method: "POST", headers: { host: HOST, origin, ...(von ? { "sec-fetch-site": von } : {}) } }));
    const r = post(`http://${HOST}`);
    expect(r.status).toBe(303);
    expect(r.headers.get("location")).toMatch(/\/abmelden$/);
    expect(r.headers.get("set-cookie")).toMatch(new RegExp(`${TECHNIK_COOKIE}=;.*Max-Age=0`));
    expect(post("null", "same-origin").status, "das Formular einer Seite mit no-referrer").toBe(303);
    expect(post("null", "cross-site").status).toBe(403);
    expect(post("https://fremd.example.org").status).toBe(403);
  });
});
