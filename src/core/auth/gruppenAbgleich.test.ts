import { describe, it, expect, vi } from "vitest";
import {
  aktuelleGruppen,
  gruppenVergessen,
  gleicheGruppen,
  gruppenNamenAus,
  FRISCHE_MS,
  FEHLERSPERRE_MS,
  type GruppenGedaechtnis,
  type GruppenTransport,
} from "@/core/auth/gruppenAbgleich";

const ENV = { POCKET_ID_ISSUER: "https://id.example.test/", POCKET_ID_API_KEY: "schluessel" };

function aufbau(antworten: Array<{ ok: boolean; status: number; koerper?: unknown } | Error>) {
  const aufrufe: Array<{ url: string; headers: Record<string, string> }> = [];
  let jetzt = 1_000_000;
  const transport: GruppenTransport = async (url, init) => {
    aufrufe.push({ url, headers: init.headers });
    const a = antworten.shift();
    if (!a) throw new Error("keine Antwort mehr");
    if (a instanceof Error) throw a;
    return { ok: a.ok, status: a.status, json: async () => a.koerper };
  };
  const gedaechtnis: GruppenGedaechtnis = new Map();
  const optionen = () => ({ env: ENV, transport, gedaechtnis, jetzt: () => jetzt });
  return { aufrufe, gedaechtnis, optionen, vorspulen: (ms: number) => (jetzt += ms) };
}

const gruppen = (...namen: string[]) => namen.map((name, i) => ({ id: `g${i}`, name, friendlyName: name }));

describe("aktuelleGruppen", () => {
  it("liest die Gruppennamen der Person über die Admin-API", async () => {
    const t = aufbau([{ ok: true, status: 200, koerper: gruppen("abstimmen-nutzer", "admin") }]);
    expect(await aktuelleGruppen("u-1", t.optionen())).toEqual(["abstimmen-nutzer", "admin"]);
    expect(t.aufrufe[0].url).toBe("https://id.example.test/api/admin/users/u-1/groups");
    expect(t.aufrufe[0].headers["X-API-KEY"]).toBe("schluessel");
  });

  it("fragt innerhalb der Frische nicht erneut, danach schon", async () => {
    const t = aufbau([
      { ok: true, status: 200, koerper: gruppen("a") },
      { ok: true, status: 200, koerper: gruppen("a", "b") },
    ]);
    expect(await aktuelleGruppen("u-1", t.optionen())).toEqual(["a"]);
    t.vorspulen(FRISCHE_MS - 1);
    expect(await aktuelleGruppen("u-1", t.optionen())).toEqual(["a"]);
    expect(t.aufrufe).toHaveLength(1);
    t.vorspulen(1);
    expect(await aktuelleGruppen("u-1", t.optionen())).toEqual(["a", "b"]);
    expect(t.aufrufe).toHaveLength(2);
  });

  it("gruppenVergessen erzwingt den nächsten Abruf sofort", async () => {
    const t = aufbau([
      { ok: true, status: 200, koerper: gruppen("a") },
      { ok: true, status: 200, koerper: [] },
    ]);
    await aktuelleGruppen("u-1", t.optionen());
    gruppenVergessen("u-1", t.gedaechtnis);
    expect(await aktuelleGruppen("u-1", t.optionen())).toEqual([]);
  });

  it("eine Antwort von VOR gruppenVergessen überschreibt den neueren Stand nicht (IDA-516)", async () => {
    const offen: Array<(namen: string[]) => void> = [];
    const transport: GruppenTransport = () =>
      new Promise((fertig) => offen.push((namen) => fertig({ ok: true, status: 200, json: async () => gruppen(...namen) })));
    const o = { ...aufbau([]).optionen(), transport };
    const a = aktuelleGruppen("u-1", o);
    gruppenVergessen("u-1", o.gedaechtnis);
    const b = aktuelleGruppen("u-1", o);
    offen[0](["admin"]);
    await a;
    // A ist durch, B noch offen: C wartet auf B, statt den alten Stand zu nehmen.
    const c = aktuelleGruppen("u-1", o);
    offen[1]([]);
    expect(await b).toEqual([]);
    expect(await c).toEqual([]);
    expect(await aktuelleGruppen("u-1", o)).toEqual([]);
    expect(offen).toHaveLength(2);
  });

  it("gleichzeitige Aufrufe teilen sich einen Abruf", async () => {
    const t = aufbau([{ ok: true, status: 200, koerper: gruppen("a") }]);
    const [x, y] = await Promise.all([aktuelleGruppen("u-1", t.optionen()), aktuelleGruppen("u-1", t.optionen())]);
    expect(x).toEqual(["a"]);
    expect(y).toEqual(["a"]);
    expect(t.aufrufe).toHaveLength(1);
  });

  it("ein Fehlschlag liefert null und sperrt den Abruf kurz", async () => {
    const t = aufbau([new Error("netz weg"), { ok: true, status: 200, koerper: gruppen("a") }]);
    expect(await aktuelleGruppen("u-1", t.optionen())).toBeNull();
    t.vorspulen(FEHLERSPERRE_MS - 1);
    expect(await aktuelleGruppen("u-1", t.optionen())).toBeNull();
    expect(t.aufrufe).toHaveLength(1);
    t.vorspulen(1);
    expect(await aktuelleGruppen("u-1", t.optionen())).toEqual(["a"]);
  });

  it("404 und kaputte Antworten nehmen keine Rechte weg", async () => {
    const t = aufbau([{ ok: false, status: 404 }]);
    expect(await aktuelleGruppen("u-1", t.optionen())).toBeNull();
    const k = aufbau([{ ok: true, status: 200, koerper: { data: [] } }]);
    expect(await aktuelleGruppen("u-1", k.optionen())).toBeNull();
  });

  it("fragt ohne API-Schlüssel und für den Dev-Login nie", async () => {
    const t = aufbau([]);
    expect(await aktuelleGruppen("u-1", { ...t.optionen(), env: { POCKET_ID_ISSUER: "https://id" } })).toBeNull();
    expect(await aktuelleGruppen("dev:a@b.de", t.optionen())).toBeNull();
    expect(await aktuelleGruppen(undefined, t.optionen())).toBeNull();
    expect(t.aufrufe).toHaveLength(0);
  });
});

describe("Hilfen", () => {
  it("gruppenNamenAus verlangt eine Liste mit Namen", () => {
    expect(gruppenNamenAus([{ name: " a " }])).toEqual(["a"]);
    expect(gruppenNamenAus([{ id: "x" }])).toBeNull();
    expect(gruppenNamenAus(null)).toBeNull();
  });

  it("gleicheGruppen vergleicht als Menge", () => {
    expect(gleicheGruppen(["a", "b"], ["b", "a"])).toBe(true);
    expect(gleicheGruppen(["a"], ["a", "b"])).toBe(false);
    expect(gleicheGruppen(undefined, [])).toBe(false);
  });
});

describe("getrennte Bündel", () => {
  it("Vergessen in einer Modulinstanz wirkt auch in der anderen", async () => {
    const t = aufbau([
      { ok: true, status: 200, koerper: gruppen("abstimmen-nutzer") },
      { ok: true, status: 200, koerper: gruppen("abstimmen-nutzer", "admin") },
    ]);
    const { env, transport, jetzt } = t.optionen();
    const ohneGedaechtnis = { env, transport, jetzt };

    vi.resetModules();
    const proxy = await import("@/core/auth/gruppenAbgleich");
    vi.resetModules();
    const rechteSeite = await import("@/core/auth/gruppenAbgleich");

    expect(await proxy.aktuelleGruppen("u-buendel", ohneGedaechtnis)).toEqual(["abstimmen-nutzer"]);
    rechteSeite.gruppenVergessen("u-buendel");
    expect(await proxy.aktuelleGruppen("u-buendel", ohneGedaechtnis)).toEqual(["abstimmen-nutzer", "admin"]);
  });
});
