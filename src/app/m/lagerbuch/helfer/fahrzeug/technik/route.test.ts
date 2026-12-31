import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { migrierteTestDb, type TestDb } from "../../../_db/testdb";
import { lagerorte } from "../../../_db/schema";
import { VOLLE_REICHWEITE } from "../../../_lib/helferBereich";

/**
 * IDA-490 — „Fahrzeug technisch prüfen“: der Übergang aus dem Lagerbuch in den Technischen Check der
 * Fahrzeugverwaltung. Die Fahrzeugverwaltung ist hier eine Attrappe; `_lib/host.ts` nicht (echte Registry).
 */
const { riegel, uebergang, basis, db } = vi.hoisted(() => ({
  riegel: vi.fn<() => Promise<unknown>>(),
  uebergang: vi.fn<(stammId: string, quelle: string, mehr: unknown) => Promise<string | null>>(),
  basis: { url: "https://fahrzeuge.example.org" as string | null },
  db: { t: null as unknown },
}));

vi.mock("../../../_lib/helferZugang", () => ({ requireHelferSchreibend: () => riegel() }));
vi.mock("../../../_db/client", () => ({ getDb: () => db.t }));
vi.mock("@/core/audit/server", () => ({ auditDenied: vi.fn(), auditAccessActor: (s: string) => s }));
vi.mock("@/core/shell/moduleUrl", () => ({ moduleUrl: (k: string) => (k === "fahrzeuge" ? basis.url : null) }));
vi.mock("@/app/m/fahrzeuge/_lib/bereitstellung", () => ({
  kurzname: (s: { typ: string; funkkenner: string }) => `${s.typ} ${s.funkkenner}`,
  bereitgestellteFahrzeuge: () => ({ fahrzeuge: [{ id: "stamm-kdow", typ: "KDOW", funkkenner: "99-10-3", kennzeichen: "UE-RK 9115", aktiv: true }] }),
  technikUebergang: (s: string, q: string, _db: unknown, mehr: unknown) => uebergang(s, q, mehr),
  technikUebergangPfad: (t: string, ziel: string) => `/technik/uebergang?u=${t}${ziel === "melden" ? "&ziel=melden" : ""}`,
}));

import { GET } from "./route";

let t: TestDb;
const ENDE = new Date(Date.now() + 3_600_000);
const BIS = Math.floor(ENDE.getTime() / 1000);
const TOKEN = (bindung: string | null, reichweite: readonly string[] = VOLLE_REICHWEITE) => ({
  ok: true,
  zugang: {
    herkunft: "token", tokenId: "tk1", code: "482-137", label: "Karte RTW", laeuftAb: ENDE,
    fahrzeugBindung: bindung, reichweite,
  },
});
const anfrage = (fz: string, host = "lagerbuch.localtest.me", mehr = "") =>
  new Request(`http://${host}/helfer/fahrzeug/technik?fz=${encodeURIComponent(fz)}${mehr}`, { headers: { host } });

beforeEach(() => {
  t = migrierteTestDb();
  db.t = t.db;
  basis.url = "https://fahrzeuge.example.org";
  riegel.mockResolvedValue(TOKEN(null));
  uebergang.mockResolvedValue("tok");
  t.db.insert(lagerorte).values([
    { id: "rtw", name: "RTW", typ: "fahrzeug", aktiv: true, einheitenart: "fahrzeug", stammId: "stamm-rtw" },
    { id: "lose", name: "MTW", typ: "fahrzeug", aktiv: true, einheitenart: "fahrzeug" },
    { id: "tasche", name: "Rucksack", typ: "fahrzeug", aktiv: true, einheitenart: "tasche", stammId: "stamm-x" },
    { id: "kdow-tasche", name: "99-10-3", typ: "fahrzeug", aktiv: true, einheitenart: "tasche", kennung: "UE-RK-9115" },
  ]).run();
});
afterEach(() => { t.schliessen(); vi.clearAllMocks(); });

describe("GET /helfer/fahrzeug/technik", () => {
  it("leitet mit 303 auf den Übergang der Fahrzeugverwaltung, mit Fahrzeug und Herkunft", async () => {
    const r = await GET(anfrage("rtw"));
    expect(r.status).toBe(303);
    expect(r.headers.get("Location")).toBe("https://fahrzeuge.example.org/technik/uebergang?u=tok");
    expect(uebergang).toHaveBeenCalledWith("stamm-rtw", "Lagerbuch: Karte RTW", { umfang: "check", einheit: "rtw", karte: "tk1", bis: BIS });
  });

  it("eine Tasche mit dem Kennzeichen eines Fahrzeugs führt zu diesem Fahrzeug (IDA-493)", async () => {
    await GET(anfrage("kdow-tasche"));
    expect(uebergang).toHaveBeenCalledWith("stamm-kdow", "Lagerbuch: Karte RTW", { umfang: "check", einheit: "kdow-tasche", karte: "tk1", bis: BIS });
  });

  it("eine Anmeldung darf jede verknüpfte Einheit", async () => {
    riegel.mockResolvedValue({ ok: true, zugang: { herkunft: "konto", sub: "s1", name: null, laeuftAb: null, fahrzeugBindung: null, reichweite: VOLLE_REICHWEITE } });
    const r = await GET(anfrage("rtw"));
    expect(r.headers.get("Location")).toContain("/technik/uebergang");
    expect(uebergang).toHaveBeenCalledWith("stamm-rtw", "Lagerbuch", { umfang: "check", einheit: "rtw" });
  });

  it.each([
    ["ohne Verknüpfung", "lose"],
    ["eine Tasche", "tasche"],
    ["eine unbekannte Einheit", "gibt-es-nicht"],
  ])("%s: zurück auf die Auswahl, ohne Token", async (_, fz) => {
    const r = await GET(anfrage(fz));
    expect(r.status).toBe(303);
    expect(r.headers.get("Location")).toBe(`/helfer/fahrzeug?fz=${fz}`);
    expect(uebergang).not.toHaveBeenCalled();
  });

  it("eine Karte an einer anderen Einheit oder ohne Reichweite „check“ bekommt kein Token", async () => {
    riegel.mockResolvedValue(TOKEN("lose"));
    expect((await GET(anfrage("rtw"))).headers.get("Location")).toBe("/helfer/fahrzeug?fz=rtw");
    riegel.mockResolvedValue(TOKEN(null, ["box"]));
    expect((await GET(anfrage("rtw"))).headers.get("Location")).toBe("/helfer/fahrzeug?fz=rtw");
    expect(uebergang).not.toHaveBeenCalled();
  });

  it("„Mangel melden“ darf auch eine Karte ohne Reichweite „check“, die Sitzung drüben gilt dann nur zum Melden", async () => {
    const melden = () => GET(anfrage("rtw", undefined, "&ziel=melden"));
    riegel.mockResolvedValue(TOKEN(null, ["box"]));
    expect((await melden()).headers.get("Location")).toBe("https://fahrzeuge.example.org/technik/uebergang?u=tok&ziel=melden");
    expect(uebergang).toHaveBeenLastCalledWith("stamm-rtw", "Lagerbuch: Karte RTW", { umfang: "melden", einheit: "rtw", karte: "tk1", bis: BIS });
    uebergang.mockClear();
    riegel.mockResolvedValue(TOKEN("lose"));
    expect((await melden()).headers.get("Location")).toBe("/helfer/mangel?ort=rtw");
    expect(uebergang).not.toHaveBeenCalled();
  });

  it("ohne Adresse der Fahrzeugverwaltung, ohne Sitzung oder auf fremdem Host geht es nicht hinüber", async () => {
    basis.url = null;
    expect((await GET(anfrage("rtw"))).headers.get("Location")).toBe("/helfer/fahrzeug?fz=rtw");
    basis.url = "https://fahrzeuge.example.org";
    riegel.mockResolvedValue({ ok: false, grund: "sitzung" });
    expect((await GET(anfrage("rtw"))).headers.get("Location")).toBe("/");
    expect((await GET(anfrage("rtw", "feedback.localtest.me"))).status).toBe(404);
    expect(uebergang).not.toHaveBeenCalled();
  });

  it("ein Fehler der Fahrzeugverwaltung führt zurück, statt zu werfen", async () => {
    uebergang.mockRejectedValue(new Error("weg"));
    expect((await GET(anfrage("rtw"))).headers.get("Location")).toBe("/helfer/fahrzeug?fz=rtw");
  });
});
