import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { migrierteTestDb, type TestDb } from "../../../_db/testdb";
import { lagerorte, maengel } from "../../../_db/schema";
import { VOLLE_REICHWEITE } from "../../../_lib/helferBereich";

// Der Virenscan (IDA-494): sauber, solange ein Test nichts anderes sagt. Das Protokoll prüft `core/av/upload.test.ts`.
const av = vi.hoisted(() => ({ pruefeFoto: vi.fn<(b: unknown, modul: string) => Promise<{ grund: "fund" | "scanner"; status: 422 | 503; fehler: string } | null>>(async () => null) }));
vi.mock("@/core/av/upload", () => av);
const platz = vi.hoisted(() => ({ frei: true }));
vi.mock("@/core/speicherplatz", async (echt) => ({ ...(await echt<typeof import("@/core/speicherplatz")>()), platzFuerDateien: async () => platz.frei }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "lagerbuch.example" }) }));
vi.mock("../../../_lib/host", () => ({ lagerbuchHostOderNull: () => "lagerbuch" }));

let t: TestDb;
vi.mock("../../../_db/client", () => ({ getDb: () => t.db }));

type Zugang = Awaited<ReturnType<typeof import("../../../_lib/helferZugang").requireHelferSchreibend>>;
let zugang: Zugang;
vi.mock("../../../_lib/helferZugang", () => ({ requireHelferSchreibend: async () => zugang }));

import { POST } from "./route";

const KARTE: Zugang = {
  ok: true,
  zugang: {
    herkunft: "token", tokenId: "tok-1", code: "123-456", label: "RTW 1", laeuftAb: new Date(Date.now() + 3600_000),
    fahrzeugBindung: null, reichweite: VOLLE_REICHWEITE,
  },
};

let daten: string;
let vorher: string | undefined;
beforeEach(() => {
  t = migrierteTestDb();
  t.db.insert(lagerorte).values({ id: "rtw", name: "RTW 1", typ: "fahrzeug", einheitenart: "fahrzeug" }).run();
  zugang = KARTE;
  platz.frei = true;
  vorher = process.env.DATA_DIR;
  daten = mkdtempSync(join(tmpdir(), "lagerbuch-mangel-"));
  process.env.DATA_DIR = daten;
});
afterEach(() => {
  t.schliessen();
  if (vorher === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = vorher;
  rmSync(daten, { recursive: true, force: true });
});

function anfrage(felder: Record<string, string | string[]>, fotos: Blob[] = [], kopf: Record<string, string> = {}): Request {
  const fd = new FormData();
  for (const [k, v] of Object.entries(felder)) for (const w of [v].flat()) fd.append(k, w);
  for (const f of fotos) fd.append("foto", f, "bild.jpg");
  return new Request("https://lagerbuch.example/helfer/mangel/melden", {
    method: "POST", body: fd, headers: { host: "lagerbuch.example", ...kopf },
  });
}

async function jpeg(): Promise<Blob> {
  const b = await sharp({ create: { width: 2400, height: 1200, channels: 3, background: "#888" } }).jpeg().toBuffer();
  return new Blob([new Uint8Array(b)], { type: "image/jpeg" });
}

describe("POST /helfer/mangel/melden", () => {
  it("legt die Meldung mit bereinigten Punkten und neu gerechneten Fotos an", async () => {
    const r = await POST(anfrage(
      { ort: "rtw", punkt: ["Verschmutzt", "erfunden"], beschreibung: "  Sitz vorne links  ", name: "Kim" },
      [await jpeg(), await jpeg()],
    ));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true });
    const m = t.db.select().from(maengel).get()!;
    expect(m).toMatchObject({
      lagerortId: "rtw", punkte: ["Verschmutzt"], beschreibung: "Sitz vorne links", melderName: "Kim",
      quelleTyp: "token", quelleId: "123-456", fotos: 2, erledigtAt: null,
    });
    const dateien = readdirSync(join(daten, "lagerbuch", "maengel")).sort();
    expect(dateien).toEqual([`${m.id}-0.jpg`, `${m.id}-1.jpg`]);
    const meta = await sharp(join(daten, "lagerbuch", "maengel", dateien[0]!)).metadata();
    expect(meta.width).toBe(1600);
  });

  it("verlangt einen Punkt oder eine Beschreibung, bei „Etwas anderes“ die Beschreibung", async () => {
    let r = await POST(anfrage({ ort: "rtw" }));
    expect(r.status).toBe(400);
    expect(await r.json()).toMatchObject({ ok: false, feld: "punkte" });
    r = await POST(anfrage({ ort: "rtw", punkt: "Etwas anderes" }));
    expect(await r.json()).toMatchObject({ ok: false, feld: "beschreibung" });
    expect(t.db.select().from(maengel).all()).toHaveLength(0);
  });

  it("lehnt einen unbekannten Ort, ein Nicht-Bild und eine fremde Herkunft ab, ohne etwas zu schreiben", async () => {
    expect((await POST(anfrage({ ort: "gibtsnicht", punkt: "Verschmutzt" }))).status).toBe(400);
    const r = await POST(anfrage({ ort: "rtw", punkt: "Verschmutzt" }, [new Blob(["<svg onload=alert(1)>"], { type: "image/svg+xml" })]));
    expect(await r.json()).toMatchObject({ ok: false, feld: "fotos" });
    expect((await POST(anfrage({ ort: "rtw", punkt: "Verschmutzt" }, [], { origin: "https://boese.example" }))).status).toBe(403);
    expect(t.db.select().from(maengel).all()).toHaveLength(0);
  });

  it("IDA-358 — eine wiederholte Sendung legt keinen zweiten Mangel an, auch wenn der Ort inzwischen weg ist", async () => {
    const sendung = "0f8e2d3c-4b5a-4697-8877-665544332211";
    const r1 = await POST(anfrage({ ort: "rtw", punkt: "Verschmutzt", sendung }, [await jpeg()]));
    expect(await r1.json()).toEqual({ ok: true });
    const m = t.db.select().from(maengel).get()!;
    // Die ID hat die Form einer nanoid(21) — aus ihr werden Dateinamen (`fotos.ts`, `ID_MUSTER`).
    expect(m.id).toBe("0f8e2d3c4b5a469788776");
    expect(readdirSync(join(daten, "lagerbuch", "maengel"))).toEqual([`${m.id}-0.jpg`]);

    const r2 = await POST(anfrage({ ort: "gibtsnicht", punkt: "Verschmutzt", sendung }, [await jpeg()]));
    expect(r2.status).toBe(200);
    expect(await r2.json()).toEqual({ ok: true });
    expect(t.db.select().from(maengel).all()).toHaveLength(1);
  });

  it("IDA-358 — eine Sendung, die keine UUID ist, wird nicht zur ID", async () => {
    await POST(anfrage({ ort: "rtw", punkt: "Verschmutzt", sendung: "../../etc/passwd" }));
    await POST(anfrage({ ort: "rtw", punkt: "Verschmutzt", sendung: "../../etc/passwd" }));
    const alle = t.db.select().from(maengel).all();
    expect(alle).toHaveLength(2);
    for (const m of alle) expect(m.id).toMatch(/^[A-Za-z0-9_-]{21}$/);
  });

  it("lehnt ohne Sitzung ab", async () => {
    zugang = { ok: false, grund: "sitzung", nochAngemeldet: false };
    expect((await POST(anfrage({ ort: "rtw", punkt: "Verschmutzt" }))).status).toBe(401);
  });

  it("IDA-494 — ein Foto mit Fund oder ohne erreichbaren Scanner: nichts wird gespeichert", async () => {
    for (const [grund, status] of [["fund", 422], ["scanner", 503]] as const) {
      av.pruefeFoto.mockResolvedValueOnce(null).mockResolvedValueOnce({ grund, status, fehler: "Satz" });
      const r = await POST(anfrage({ ort: "rtw", punkt: "Verschmutzt" }, [await jpeg(), await jpeg()]));
      expect(r.status).toBe(status);
      expect(await r.json()).toEqual({ ok: false, fehler: "Satz", feld: "fotos" });
    }
    expect(t.db.select().from(maengel).all()).toHaveLength(0);
    expect(readdirSync(daten)).toEqual([]);
  });

  it("IDA-508 — zu viele Meldungen über eine Karte: 429, kein Scan, kein Foto; eine schon angekommene bleibt angekommen", async () => {
    const karte = (tokenId: string): Zugang => ({ ...KARTE, zugang: { ...KARTE.zugang, tokenId } }) as Zugang;
    zugang = karte("tok-flut");
    const sendung = "aaaaaaaa-4b5a-4697-8877-665544332211";
    const m = { ort: "rtw", punkt: "Verschmutzt" };
    expect((await POST(anfrage({ ...m, sendung }))).status).toBe(200);
    for (let i = 0; i < 9; i++) expect((await POST(anfrage(m))).status).toBe(200);
    av.pruefeFoto.mockClear();
    const r = await POST(anfrage(m, [await jpeg()]));
    expect(r.status).toBe(429);
    expect(await r.json()).toMatchObject({ ok: false, fehler: expect.stringContaining("zu viele Meldungen") });
    expect(av.pruefeFoto).not.toHaveBeenCalled();
    expect(readdirSync(daten)).toEqual([]);
    expect(t.db.select().from(maengel).all()).toHaveLength(10);
    expect((await POST(anfrage({ ...m, sendung }))).status).toBe(200);
    zugang = karte("tok-andere");
    expect((await POST(anfrage(m))).status).toBe(200);
  });

  it("IDA-508 — ohne freien Platz kein Foto, die Meldung ohne Foto geht", async () => {
    zugang = { ...KARTE, zugang: { ...KARTE.zugang, tokenId: "tok-platz" } } as Zugang;
    platz.frei = false;
    const r = await POST(anfrage({ ort: "rtw", punkt: "Verschmutzt" }, [await jpeg()]));
    expect(r.status).toBe(507);
    expect(await r.json()).toMatchObject({ ok: false, feld: "fotos" });
    expect(readdirSync(daten)).toEqual([]);
    expect(t.db.select().from(maengel).all()).toHaveLength(0);
    expect((await POST(anfrage({ ort: "rtw", punkt: "Verschmutzt" }))).status).toBe(200);
  });

  it("nimmt höchstens drei Fotos", async () => {
    const f = await jpeg();
    const r = await POST(anfrage({ ort: "rtw", punkt: "Verschmutzt" }, [f, f, f, f]));
    expect(await r.json()).toMatchObject({ ok: false, feld: "fotos" });
  });

  it("bricht einen übergroßen Körper beim Lesen ab, auch ohne content-length", async () => {
    const block = new Uint8Array(1024 * 1024);
    let n = 0;
    const strom = new ReadableStream<Uint8Array>({
      pull(c) { if (n++ < 60) c.enqueue(block); else c.close(); },
    });
    const req = new Request("https://lagerbuch.example/helfer/mangel/melden", {
      method: "POST", body: strom, duplex: "half",
      headers: { host: "lagerbuch.example", "content-type": "multipart/form-data; boundary=x" },
    } as RequestInit);
    expect((await POST(req)).status).toBe(413);
    expect(n).toBeLessThan(60);
    expect((await POST(anfrage({ ort: "rtw" }, [], { "content-length": "999999999" }))).status).toBe(413);
  });
});
