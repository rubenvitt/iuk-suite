import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TestDb } from "../_lib/testDb";

/*
 * IDA-490, Etappe 3 — einen Mangel direkt melden, gegen eine echte Datenbank: drei Zugänge (Konto, Sitzung aus dem
 * Lagerbuch, Meldelink), Bindung ans Fahrzeug, Ergänzung, Idempotenz, Turnstile und Notbremse nur für den Link.
 */
const h = vi.hoisted(() => ({ viewer: null as null | { id: string; name?: string; groups: string[] }, db: null as unknown, turnstile: true }));
vi.mock("@/core/auth", () => ({ auth: async () => (h.viewer ? { user: h.viewer } : null) }));
vi.mock("../_db/client", () => ({ getDb: () => h.db }));
vi.mock("@/core/turnstile/server", () => ({ pruefeTurnstile: vi.fn(async () => h.turnstile) }));

process.env.AUTH_SECRET = "test-geheimnis-melden";
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "fz-melden-"));

const { testDb } = await import("../_lib/testDb");
const { speichereFahrzeug } = await import("../_lib/daten");
const { fahrzeugEingabe } = await import("../_lib/eingabe");
const { legeMeldelinkAn, widerrufeMeldelink } = await import("../_lib/meldelink");
const { bearbeiteMeldung, ladeMeldung } = await import("../_lib/technik/daten");
const { ladeMeldeKontext } = await import("../_lib/technik/direkt");
const { technikUebergang, technikUebergangPfad } = await import("../_lib/bereitstellung");
const { pruefeTurnstile } = await import("@/core/turnstile/server");
const uebergang = await import("../technik/uebergang/route");
const checkSenden = await import("../technik/senden/route");
const senden = await import("./senden/route");
const sperren = await import("../technik/sperren/route");

const HOST = "fahrzeuge.localtest.me:3000";
let db: TestDb;

const fahrzeug = (kenner: string, aktiv = true) => speichereFahrzeug(db, null, fahrzeugEingabe.parse({
  art: "fahrzeug", typ: "RTW", funkrufname: `Rotkreuz Uelzen ${kenner}`, funkkenner: kenner, kennzeichen: "", standort: "Uelzen", bemerkung: "", aktiv,
})).id;

async function sitzungFuer(stammId: string, umfang: "check" | "melden" = "check"): Promise<string> {
  const token = await technikUebergang(stammId, "Lagerbuch: Karte", db, { umfang, einheit: "rtw" });
  const r = await uebergang.GET(new Request(`http://${HOST}/m/fahrzeuge${technikUebergangPfad(token!, "melden")}`, { headers: { host: HOST } }));
  expect(r.headers.get("location")).toBe("/melden");
  return r.headers.get("set-cookie")!.split(";")[0];
}

const neu = (mehr: object = {}) => ({ punkt: "bremslicht", mangel: { art: "neu", schluessel: "m1", beschreibung: "Bremslicht links defekt", einschaetzung: "nicht_einsatzbereit", ...mehr } });
const meldung = (stammId: string, eintraege: unknown[] = [neu()], vorgangId = "v1") => ({ stammId, vorgangId, name: "Alex Beispiel", eintraege });

function post(daten: unknown, { keks, k, kopf = {} }: { keks?: string; k?: string; kopf?: Record<string, string> } = {}): Promise<Response> {
  const fd = new FormData();
  fd.set("daten", JSON.stringify(daten));
  return senden.POST(new Request(`http://${HOST}/m/fahrzeuge/melden/senden${k ? `?k=${k}` : ""}`, { method: "POST", body: fd, headers: { host: HOST, ...(keks ? { cookie: keks } : {}), ...kopf } }));
}
const anzahl = (t: string) => (db.$client.prepare(`SELECT count(*) AS n FROM ${t}`).get() as { n: number }).n;
const einsatz = (id: string) => (db.$client.prepare("SELECT einsatz_status AS s FROM stammfahrzeug WHERE id = ?").get(id) as { s: string }).s;
const meldungId = () => (db.$client.prepare("SELECT id FROM fahrzeugmeldung").get() as { id: string }).id;

beforeEach(() => {
  h.viewer = null;
  h.turnstile = true;
  delete (globalThis as Record<symbol, unknown>)[Symbol.for("iuk.fahrzeuge.technik.bremse")];
  vi.mocked(pruefeTurnstile).mockClear();
  db = testDb();
  h.db = db;
});

describe("Zugang", () => {
  it("ohne Zugang 401, mit falschem Schlüssel 401, fremde Herkunft 403", async () => {
    const f = fahrzeug("11-83-1");
    expect((await post(meldung(f))).status).toBe(401);
    expect((await post(meldung(f), { k: "x".repeat(43) })).status).toBe(401);
    const { schluessel } = legeMeldelinkAn(db, "Halle", "Admin");
    expect((await post(meldung(f), { k: schluessel, kopf: { origin: "https://boese.example" } })).status).toBe(403);
    expect(anzahl("fahrzeugmeldung")).toBe(0);
  });

  it("die Sitzung aus dem Lagerbuch meldet nur an ihrem Fahrzeug, ohne Turnstile", async () => {
    const f = fahrzeug("11-83-1");
    const g = fahrzeug("11-83-2");
    const keks = await sitzungFuer(f, "melden");
    expect((await post(meldung(g), { keks })).status).toBe(403);
    expect((await post(meldung(f), { keks })).status).toBe(200);
    expect(pruefeTurnstile).not.toHaveBeenCalled();
    expect(db.$client.prepare("SELECT herkunft, punkt, kategorie, name FROM fahrzeugmeldung").get())
      .toEqual({ herkunft: "direkt", punkt: "bremslicht", kategorie: "licht", name: "Alex Beispiel" });
    expect(einsatz(f)).toBe("nicht_einsatzbereit");
  });

  it("eine Sitzung nur zum Melden darf keinen Check senden", async () => {
    const keks = await sitzungFuer(fahrzeug("11-83-1"), "melden");
    const r = await checkSenden.POST(new Request(`http://${HOST}/m/fahrzeuge/technik/senden`, { method: "POST", body: new FormData(), headers: { host: HOST, cookie: keks } }));
    expect(r.status).toBe(401);
  });

  it("der Meldelink meldet an jedem Fahrzeug im Dienst, bis er widerrufen ist", async () => {
    const f = fahrzeug("11-83-1");
    const alt = fahrzeug("11-83-9", false);
    const { id, schluessel } = legeMeldelinkAn(db, "Halle", "Admin");
    expect((await post(meldung(alt), { k: schluessel })).status).toBe(404);
    expect((await post(meldung(f), { k: schluessel })).status).toBe(200);
    expect(pruefeTurnstile).toHaveBeenCalledTimes(1);
    widerrufeMeldelink(db, id);
    expect((await post(meldung(f, [neu()], "v2"), { k: schluessel })).status).toBe(401);
    expect(anzahl("fahrzeugmeldung")).toBe(1);
  });

  it("Meldelink ohne bestandenes Turnstile 400, nichts geschrieben; die schon angekommene Sendung braucht keins", async () => {
    const f = fahrzeug("11-83-1");
    const { schluessel } = legeMeldelinkAn(db, "Halle", "Admin");
    h.turnstile = false;
    expect((await post(meldung(f), { k: schluessel })).status).toBe(400);
    expect(anzahl("fahrzeugmeldung")).toBe(0);
    h.turnstile = true;
    expect((await post(meldung(f), { k: schluessel })).status).toBe(200);
    h.turnstile = false;
    expect((await post(meldung(f), { k: schluessel })).status).toBe(200);
    expect(anzahl("fahrzeugmeldung")).toBe(1);
  });

  it("die Notbremse hält viele Meldungen über den Link an, ein Konto nicht", async () => {
    const f = fahrzeug("11-83-1");
    const { schluessel } = legeMeldelinkAn(db, "Halle", "Admin");
    const stand: number[] = [];
    for (let i = 0; i < 6; i++) stand.push((await post(meldung(f, [neu()], `b${i}`), { k: schluessel })).status);
    expect(stand).toEqual([200, 200, 200, 200, 200, 429]);
    h.viewer = { id: "sub-1", name: "Kim Muster", groups: ["fahrzeuge-nutzer"] };
    expect((await post(meldung(f, [neu()], "b9"))).status).toBe(200);
  });
});

describe("Notbremse des Meldelinks (IDA-514)", () => {
  it("abgelehnte Meldungen verbrauchen nichts", async () => {
    const f = fahrzeug("11-83-1");
    const { schluessel } = legeMeldelinkAn(db, "Halle", "Admin");
    for (let i = 0; i < 10; i++) expect((await post(meldung(f, [{ ...neu(), punkt: "ladebordwand" }], `x${i}`), { k: schluessel })).status).toBe(400);
    for (let i = 0; i < 5; i++) expect((await post(meldung(f, [neu()], `v${i}`), { k: schluessel })).status).toBe(200);
    expect((await post(meldung(f, [neu()], "v5"), { k: schluessel })).status).toBe(429);
  });

  it("ein gefluteter Link sperrt einen anderen nicht, auch nicht am selben Fahrzeug", async () => {
    const autos = Array.from({ length: 8 }, (_, i) => fahrzeug(`11-83-${i + 1}`));
    const a = legeMeldelinkAn(db, "Halle", "Admin").schluessel;
    const b = legeMeldelinkAn(db, "Tor", "Admin").schluessel;
    const flut: number[] = [];
    for (const [n, f] of autos.entries()) for (let i = 0; i < 6; i++) flut.push((await post(meldung(f, [neu()], `a${n}-${i}`), { k: a })).status);
    expect(flut.filter((s) => s === 429).length).toBeGreaterThan(8);
    expect((await post(meldung(autos[0], [neu()], "b1"), { k: b })).status).toBe(200);
  });
});

describe("Notbremse der Kartensitzung (IDA-508)", () => {
  it("nach zehn Meldungen 429, auch beim Check; eine schon angekommene Sendung und ein Konto gehen weiter", async () => {
    const f = fahrzeug("11-83-1");
    const keks = await sitzungFuer(f);
    for (let i = 0; i < 10; i++) expect((await post(meldung(f, [neu()], `s${i}`), { keks })).status).toBe(200);
    expect((await post(meldung(f, [neu()], "s10"), { keks })).status).toBe(429);
    expect(anzahl("fahrzeugmeldung")).toBe(10);
    expect((await post(meldung(f, [neu()], "s0"), { keks })).status).toBe(200);
    const fd = new FormData();
    fd.set("daten", JSON.stringify({ stammId: f, vorgangId: "sp1", art: "technisch", name: "Alex Beispiel", punkt: "bremslicht", beschreibung: "Bremslicht aus", schadensstelle: "", fotos: 0 }));
    const r = await sperren.POST(new Request(`http://${HOST}/m/fahrzeuge/technik/sperren`, { method: "POST", body: fd, headers: { host: HOST, cookie: keks } }));
    expect(r.status).toBe(429);
    h.viewer = { id: "sub-1", name: "Kim Muster", groups: ["fahrzeuge-nutzer"] };
    expect((await post(meldung(f, [neu()], "s11"))).status).toBe(200);
  });
});

describe("Schreiben", () => {
  beforeEach(() => { h.viewer = { id: "sub-1", name: "Kim Muster", groups: ["fahrzeuge-nutzer"] }; });

  it("mehrere Punkte in einer Sendung; dieselbe Sendung zweimal schreibt nichts Neues", async () => {
    const f = fahrzeug("11-83-1");
    const s = meldung(f, [neu(), { punkt: null, mangel: { art: "neu", schluessel: "m2", beschreibung: "Riss im Sitz", einschaetzung: "einsatzbereit" } }]);
    expect((await post(s)).status).toBe(200);
    expect((await post(s)).status).toBe(200);
    expect(anzahl("fahrzeugmeldung")).toBe(2);
    expect(db.$client.prepare("SELECT kategorie, punkt FROM fahrzeugmeldung WHERE position = 1").get()).toEqual({ kategorie: null, punkt: null });
  });

  it("eine Ergänzung hängt an der offenen Meldung, auch zweimal gesendet nur einmal", async () => {
    const f = fahrzeug("11-83-1");
    await post(meldung(f));
    const dazu = meldung(f, [{ punkt: "bremslicht", mangel: { art: "bekannt", schluessel: "m1", meldungId: meldungId(), beobachtung: "Jetzt auch rechts" } }], "v2");
    expect((await post(dazu)).status).toBe(200);
    expect((await post(dazu)).status).toBe(200);
    expect(anzahl("fahrzeugmeldung")).toBe(1);
    const d = ladeMeldung(db, meldungId())!;
    expect(d.ergaenzungen.map((e) => e.beobachtung)).toEqual(["Jetzt auch rechts"]);
    expect(d.verlauf.map((v) => v.was)).toContain("Ergänzt");
  });

  it("eine Meldung eines anderen Fahrzeugs oder eine erledigte lässt sich nicht ergänzen", async () => {
    const f = fahrzeug("11-83-1");
    const g = fahrzeug("11-83-2");
    await post(meldung(f));
    const eintrag = [{ punkt: null, mangel: { art: "bekannt", schluessel: "m1", meldungId: meldungId(), beobachtung: "x" } }];
    expect((await post(meldung(g, eintrag, "v2"))).status).toBe(400);
    bearbeiteMeldung(db, meldungId(), { status: "erledigt", zustaendig: "", notizen: "", massnahme: "Lampe getauscht", erledigtAm: "2026-12-29" }, "Admin", "2026-12-29");
    const r = await post(meldung(f, eintrag, "v3"));
    expect(r.status).toBe(400);
    expect((await r.json()).fehler).toContain("erledigt");
    expect(anzahl("meldungsergaenzung")).toBe(0);
  });

  it("ohne Namen geht die Meldung durch, neu und als Ergänzung (IDA-534)", async () => {
    const f = fahrzeug("11-83-1");
    expect((await post({ ...meldung(f), name: " " })).status).toBe(200);
    expect(db.$client.prepare("SELECT name FROM fahrzeugmeldung").all()).toEqual([{ name: "" }]);
    const dazu = { punkt: "bremslicht", mangel: { art: "bekannt", schluessel: "b", meldungId: meldungId(), beobachtung: "Flackert auch", fotos: 0 } };
    expect((await post({ ...meldung(f, [dazu], "v2"), name: "" })).status).toBe(200);
    expect(db.$client.prepare("SELECT name FROM meldungsergaenzung").all()).toEqual([{ name: "" }]);
  });

  it("ohne Punkt, mit fremdem Punkt oder ohne Text: abgelehnt", async () => {
    const f = fahrzeug("11-83-1");
    for (const s of [
      meldung(f, []), meldung(f, [{ ...neu(), punkt: "ladebordwand" }]), meldung(f, [neu({ beschreibung: "  " })]),
    ]) expect((await post(s)).status).toBe(400);
    expect(anzahl("fahrzeugmeldung")).toBe(0);
  });
});

it("über den Meldelink stehen bekannte Mängel nur mit Kurzfassung und der Status ohne Begründung", async () => {
  h.viewer = { id: "sub-1", name: "Kim Muster", groups: ["fahrzeuge-nutzer"] };
  const f = fahrzeug("11-83-1");
  await post(meldung(f, [neu({ beschreibung: "Bremslicht aus\nGesehen von einer Person mit Telefon 0123", schadensstelle: "hinten" })]));
  const voll = ladeMeldeKontext(db, f, false)!;
  expect(voll.bekannt[0].beschreibung).toContain("Telefon");
  expect(voll.einsatz.text).not.toBeNull();
  const knapp = ladeMeldeKontext(db, f, true)!;
  expect(JSON.stringify(knapp)).not.toContain("Telefon");
  expect(knapp.bekannt[0]).toMatchObject({ kurz: "Bremslicht aus", schadensstelle: null, fotos: 0 });
  expect(knapp.einsatz).toMatchObject({ status: "nicht_einsatzbereit", text: null });
});
