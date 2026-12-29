// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mount, query, queryAll, unmount } from "@/app/m/qr/_lib/test-dom";

const refresh = vi.hoisted(() => vi.fn());
const router = vi.hoisted(() => ({ refresh }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import { SEITE_MS, ZAEHLER_PX, seitenAufteilen } from "./HallenSeiten";
import { HALLE_TAKT_MS, HALLE_VERALTET_MS } from "./HallenUhr";
import { Hallentafel } from "./Hallentafel";
import { leereAkte, ruhigeAkte, volleAkte } from "./fixtures";

afterEach(async () => {
  await unmount();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  refresh.mockReset();
});

/** Der Server antwortet (`ok`) oder nicht; `null` heißt: das Netz ist weg. */
const erreichbar = (ok: boolean | null) => vi.stubGlobal("fetch", vi.fn(() => (ok === null ? Promise.reject(new TypeError("Failed to fetch")) : Promise.resolve({ ok }))));
const takt = () => act(async () => { vi.advanceTimersByTime(HALLE_TAKT_MS); });

describe("Hallentafel", () => {
  it("stellt das schlimmste Fahrzeug nach oben und zeigt Termine, Reifen und was als Nächstes kommt", async () => {
    await mount(<Hallentafel liste={[ruhigeAkte(), volleAkte()]} zurueck />);
    const zeilen = queryAll("tbody tr");
    expect(zeilen.map((z) => z.getAttribute("data-stufe"))).toEqual(["ueberfaellig", "ok"]);
    expect(zeilen[0]!.textContent).toContain("RTW 11-83-1");
    expect(zeilen[0]!.textContent).toContain("seit 7 Tagen");
    expect(zeilen[0]!.textContent).toContain("Winter drauf");
    expect(zeilen[0]!.textContent).toContain("HU (TÜV)05.11.2026");
    expect(zeilen[1]!.textContent).toContain("nicht erfasst");
    expect(queryAll("th").map((th) => th.textContent)).toEqual(["Fahrzeug", "HU", "UVV", "Service", "Reifen", "Als Nächstes"]);
    expect(query("a").getAttribute("href")).toBe("/tafel");
  });

  it("ohne Fahrzeuge steht ein Satz da, keine leere Tabelle", async () => {
    await mount(<Hallentafel liste={[]} />);
    expect(queryAll("table")).toEqual([]);
    expect(document.body.textContent).toContain("Noch keine Fahrzeuge.");
  });

  it("holt sich etwa jede Minute frisch und zeigt die Uhr", async () => {
    vi.useFakeTimers();
    erreichbar(true);
    await mount(<Hallentafel liste={[leereAkte()]} />);
    expect(query('[data-rolle="hallen-uhr"]').textContent).toMatch(/\d{2}:\d{2}/);
    expect(refresh).not.toHaveBeenCalled();
    await takt();
    expect(fetch).toHaveBeenCalledWith("/api/health/fahrzeuge", { cache: "no-store" });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("ohne Hallenlink-Rückweg: auf dem Bildschirm ohne Anmeldung steht kein Link zur Fahrzeugtafel", async () => {
    await mount(<Hallentafel liste={[leereAkte()]} />);
    expect(queryAll("a")).toEqual([]);
  });

  it.each([["Server antwortet mit Fehler", false], ["Netz weg", null]] as const)("%s: kein Neuladen, damit die Tafel nicht auf der Fehlerseite des Browsers landet (IDA-409)", async (_, ok) => {
    vi.useFakeTimers();
    erreichbar(ok);
    await mount(<Hallentafel liste={[leereAkte()]} />);
    await takt();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("antwortet der Server drei Takte lang nicht, sagt die Tafel es; antwortet er wieder, ist der Hinweis weg", async () => {
    vi.useFakeTimers();
    erreichbar(null);
    await mount(<Hallentafel liste={[leereAkte()]} />);
    await act(async () => { vi.advanceTimersByTime(HALLE_VERALTET_MS - HALLE_TAKT_MS); });
    expect(queryAll('[role="status"]')).toEqual([]);
    await act(async () => { vi.advanceTimersByTime(HALLE_TAKT_MS + 15_000); });
    expect(query('[role="status"]').textContent).toMatch(/^Keine Verbindung seit \d{2}:\d{2} Uhr\. Die Termine können veraltet sein/);
    erreichbar(true);
    await act(async () => { vi.advanceTimersByTime(HALLE_TAKT_MS); });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(queryAll('[role="status"]')).toEqual([]);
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
    erreichbar(true);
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
