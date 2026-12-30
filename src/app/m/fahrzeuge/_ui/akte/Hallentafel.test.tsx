// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mount, query, queryAll, unmount } from "@/app/m/qr/_lib/test-dom";

const refresh = vi.hoisted(() => vi.fn());
const seiteNeuLaden = vi.hoisted(() => vi.fn());
const router = vi.hoisted(() => ({ refresh }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("./seiteNeuLaden", () => ({ seiteNeuLaden }));

import type { AkteMitStand } from "../../_lib/akte/typen";
import { HALLE_TAKT_MS, HALLE_VERALTET_MS, HallenSchirm, WECHSEL_MS } from "./HallenSchirm";
import { SEITE_MS, ZAEHLER_PX, seitenAufteilen } from "./HallenSeiten";
import { Hallentafel } from "./Hallentafel";
import { leereAkte, ruhigeAkte, volleAkte } from "./fixtures";

afterEach(async () => {
  await unmount();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  refresh.mockReset();
  seiteNeuLaden.mockReset();
});

interface Server { gesund?: number; revision?: string; seite?: number; text?: string; umgeleitet?: boolean }
/** Der Server, wie ihn der Takt vorfindet; `null` heißt: das Netz ist weg. */
const server = (x: Server | null) => vi.stubGlobal("fetch", vi.fn(async (adresse: string) => {
  if (x === null) throw new TypeError("Failed to fetch");
  const { gesund = 200, revision = "a", seite = 200, text = '<main data-rolle="hallentafel">', umgeleitet = false } = x;
  if (adresse.startsWith("/api/health/")) return { ok: gesund === 200, status: gesund, json: async () => ({ revision }) };
  return { ok: seite === 200 && !umgeleitet, status: umgeleitet ? 0 : seite, type: umgeleitet ? "opaqueredirect" : "basic", text: async () => text };
}));
const takt = (ms = HALLE_TAKT_MS) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const schirm = (liste: AkteMitStand[]) => <HallenSchirm revision="a" ansichten={[{ id: "termine", titel: "Fahrzeuge · Termine", inhalt: <Hallentafel liste={liste} /> }]} />;

describe("Hallentafel", () => {
  it("stellt das schlimmste Fahrzeug nach oben und zeigt Termine, Reifen und was als Nächstes kommt", async () => {
    await mount(<Hallentafel liste={[ruhigeAkte(), volleAkte()]} />);
    const zeilen = queryAll("tbody tr");
    expect(zeilen.map((z) => z.getAttribute("data-stufe"))).toEqual(["ueberfaellig", "ok"]);
    expect(zeilen[0]!.textContent).toContain("RTW 11-83-1");
    expect(zeilen[0]!.textContent).toContain("seit 7 Tagen");
    expect(zeilen[0]!.textContent).toContain("Winter drauf");
    expect(zeilen[0]!.textContent).toContain("HU (TÜV)05.11.2026");
    expect(zeilen[1]!.textContent).toContain("nicht erfasst");
    expect(queryAll("th").map((th) => th.textContent)).toEqual(["Fahrzeug", "HU", "UVV", "Service", "Reifen", "Als Nächstes"]);
  });

  it("ohne Fahrzeuge steht ein Satz da, keine leere Tabelle", async () => {
    await mount(<Hallentafel liste={[]} />);
    expect(queryAll("table")).toEqual([]);
    expect(document.body.textContent).toContain("Noch keine Fahrzeuge.");
  });

  it("holt sich etwa jede Minute frisch und zeigt die Uhr", async () => {
    vi.useFakeTimers();
    server({});
    await mount(schirm([leereAkte()]));
    expect(query('[data-rolle="hallen-uhr"]').textContent).toMatch(/\d{2}:\d{2}/);
    expect(refresh).not.toHaveBeenCalled();
    await takt();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(seiteNeuLaden).not.toHaveBeenCalled();
  });

  it("hat nichts zu bedienen (IDA-502)", async () => {
    await mount(schirm([leereAkte()]));
    expect(queryAll("a, button")).toEqual([]);
  });

  it.each<[string, Server | null]>([
    ["Netz weg", null], ["Server meldet einen Fehler", { gesund: 503 }], ["Seite scheitert", { seite: 500 }], ["Fehlerseite mit Status 200", { text: "Etwas ist schiefgegangen" }],
    ["neue Fassung, deren Seite scheitert", { revision: "b", seite: 502 }],
  ])("%s: das letzte Bild bleibt stehen (IDA-409, IDA-502)", async (_, x) => {
    vi.useFakeTimers();
    server(x);
    await mount(schirm([leereAkte()]));
    await takt(5 * HALLE_TAKT_MS);
    expect(refresh).not.toHaveBeenCalled();
    expect(seiteNeuLaden).not.toHaveBeenCalled();
    expect(queryAll("tbody tr")).toHaveLength(1);
    expect(query('[role="status"]').textContent).toMatch(/^Keine Verbindung seit \d{2}:\d{2} Uhr\./);
  });

  it("eine neue Fassung der App: lädt ganz neu, sobald sie in zwei Takten nacheinander antwortet", async () => {
    vi.useFakeTimers();
    await mount(schirm([leereAkte()]));
    server({ revision: "b" });
    await takt();
    server({ revision: "a" });
    await takt();
    server({ revision: "b" });
    await takt();
    expect(seiteNeuLaden).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalledTimes(1);
    await takt();
    expect(seiteNeuLaden).toHaveBeenCalledTimes(1);
  });

  it.each<[string, Server]>([["Link widerrufen", { seite: 404 }], ["Sitzung abgelaufen", { umgeleitet: true }]])("%s: erst nach zwei Takten zeigt die Tafel es", async (_, x) => {
    vi.useFakeTimers();
    server(x);
    await mount(schirm([leereAkte()]));
    await takt();
    expect(refresh).not.toHaveBeenCalled();
    await takt();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("antwortet der Server drei Takte lang nicht, sagt die Tafel es; antwortet er wieder, ist der Hinweis weg", async () => {
    vi.useFakeTimers();
    server({});
    await mount(schirm([leereAkte()]));
    server(null);
    await takt(HALLE_VERALTET_MS - HALLE_TAKT_MS);
    expect(queryAll('[role="status"]')).toEqual([]);
    await takt(HALLE_TAKT_MS + 15_000);
    expect(query('[role="status"]').textContent).toMatch(/Die Angaben können veraltet sein/);
    server({});
    await takt();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(queryAll('[role="status"]')).toEqual([]);
  });

  it.each([["vom selben Tag", 2 * 3_600_000, /^Keine Verbindung seit 10:00 Uhr/], ["von gestern", 24 * 3_600_000, /^Keine Verbindung seit 29\.12\.?, 12:00 Uhr/]])(
    "startet ohne App mit der gespeicherten Tafel %s: der Hinweis steht sofort da, mit ihrem Stand (IDA-503)", async (_, alter, hinweis) => {
      vi.useFakeTimers({ now: new Date("2026-12-30T11:00:00Z") });
      vi.stubGlobal("caches", { match: async () => new Response("", { headers: { "x-gespeichert": String(Date.now() - alter) } }) });
      server(null);
      await mount(schirm([leereAkte()]));
      await takt(0);
      expect(query('[role="status"]').textContent).toMatch(hinweis);
      server({});
      await takt();
      expect(queryAll('[role="status"]')).toEqual([]);
      expect(refresh).toHaveBeenCalledTimes(1);
    });

  it("mehrere Ansichten wechseln sich ab, eine blätternde zeigt vorher alle Seiten", async () => {
    vi.useFakeTimers();
    server({});
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return { height: this.tagName === "TR" ? 100 : 0, top: 0, bottom: 0 } as DOMRect;
    });
    vi.stubGlobal("innerHeight", 120 + ZAEHLER_PX);
    const liste = [1, 2, 3].map((n) => leereAkte({ id: `f${n}` }));
    await mount(<HallenSchirm revision="a" ansichten={[{ id: "plan", titel: "Halle 1", inhalt: <p>Plan</p> }, { id: "termine", titel: "Termine", inhalt: <Hallentafel liste={liste} /> }]} />);
    const titel = () => query("h1").textContent;
    expect(titel()).toBe("Halle 1");
    await takt(WECHSEL_MS);
    expect(titel()).toBe("Termine");
    await takt(2 * SEITE_MS + 1_000);
    expect(query('[data-rolle="hallen-seite"]').textContent).toBe("Seite 3 von 3");
    expect(titel()).toBe("Termine");
    await takt(SEITE_MS);
    expect(titel()).toBe("Halle 1");
  });

  it("kennzeichnet ein Fahrzeug außer Dienst und stellt es ans Ende", async () => {
    const aus = leereAkte({ aktiv: false });
    await mount(<Hallentafel liste={[aus, ruhigeAkte()]} />);
    const zeilen = queryAll("tbody tr");
    expect(zeilen.map((z) => z.getAttribute("data-dienst"))).toEqual(["im", "aus"]);
    expect(zeilen[1]!.textContent).toContain("außer Dienst");
    expect(zeilen[0]!.textContent).not.toContain("außer Dienst");
  });

  it("zeigt die Einsatzbereitschaft mit Text und die offenen Meldungen als Stichpunkte ohne Verweis (IDA-490)", async () => {
    const gesperrt = volleAkte();
    gesperrt.akte.fahrzeug.einsatz = { status: "nicht_einsatzbereit", text: "Bremse defekt", seit: "2026-12-29T08:00:00.000Z" };
    gesperrt.meldungen = [{ id: "m1", kurz: "Bremse defekt", status: "offen" }, { id: "m2", kurz: "Blinker hinten", status: "in_bearbeitung" }];
    await mount(<Hallentafel liste={[gesperrt, ruhigeAkte()]} />);
    const [erste, zweite] = queryAll("tbody tr");
    expect(erste!.getAttribute("data-einsatz")).toBe("nicht_einsatzbereit");
    expect(erste!.textContent).toContain("nicht einsatzbereit: Bremse defekt");
    expect(Array.from(erste!.querySelectorAll('[data-rolle="meldungen"] li')).map((li) => li.textContent)).toEqual(["Bremse defekt · offen", "Blinker hinten · in Bearbeitung"]);
    expect(erste!.querySelectorAll('[data-rolle="meldungen"] a')).toHaveLength(0);
    expect(zweite!.textContent).toContain("einsatzbereit");
    expect(zweite!.querySelector('[data-rolle="meldungen"]')).toBeNull();
  });

  it("teilt die Zeilen nach ihrer echten Höhe auf Seiten, mindestens eine je Seite", () => {
    expect(seitenAufteilen([100, 100], 200)).toEqual([0]);
    expect(seitenAufteilen([100, 100, 100], 200 + ZAEHLER_PX)).toEqual([0, 2]);
    expect(seitenAufteilen([100, 160, 100, 100], 200 + ZAEHLER_PX)).toEqual([0, 1, 2]);
    expect(seitenAufteilen([500, 100], 200)).toEqual([0, 1]);
  });

  it("blättert im Takt, wenn nicht alle Fahrzeuge auf den Schirm passen", async () => {
    vi.useFakeTimers();
    // jsdom misst nichts: jede Zeile 100 px hoch, Körper oben bei 0, nichts darunter — zwei Zeilen je Seite.
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return { height: this.tagName === "TR" ? 100 : 0, top: 0, bottom: 0 } as DOMRect;
    });
    vi.stubGlobal("innerHeight", 220 + ZAEHLER_PX); // Luft für den Zeilenabstand, den jsdom meldet
    const liste = [1, 2, 3].map((n) => leereAkte({ id: `f${n}`, funkrufname: `Florian ${n}`, typ: "", funkkenner: "" }));
    await mount(<Hallentafel liste={liste} />);
    expect(queryAll("tbody tr")).toHaveLength(2);
    expect(query('[data-rolle="hallen-seite"]').textContent).toBe("Seite 1 von 2");
    await act(async () => { vi.advanceTimersByTime(SEITE_MS); });
    expect(queryAll("tbody tr")).toHaveLength(1);
    expect(query('[data-rolle="hallen-seite"]').textContent).toBe("Seite 2 von 2");
    await act(async () => { vi.advanceTimersByTime(SEITE_MS); });
    expect(query('[data-rolle="hallen-seite"]').textContent).toBe("Seite 1 von 2");
  });

  it("zeigt ohne Überlauf alle Fahrzeuge auf einer Seite und keinen Seitenzähler", async () => {
    vi.stubGlobal("innerHeight", 5000);
    await mount(<Hallentafel liste={[ruhigeAkte(), volleAkte()]} />);
    expect(queryAll("tbody tr")).toHaveLength(2);
    expect(queryAll('[data-rolle="hallen-seite"]')).toEqual([]);
  });
});
