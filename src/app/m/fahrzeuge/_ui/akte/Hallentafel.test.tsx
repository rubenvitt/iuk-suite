// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mount, query, queryAll, unmount } from "@/app/m/qr/_lib/test-dom";

const refresh = vi.hoisted(() => vi.fn());
const router = vi.hoisted(() => ({ refresh }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import { HALLE_TAKT_MS, HALLE_VERALTET_MS } from "./HallenUhr";
import { Hallentafel } from "./Hallentafel";
import { leereAkte, ruhigeAkte, volleAkte } from "./fixtures";

afterEach(async () => {
  await unmount();
  vi.useRealTimers();
  vi.unstubAllGlobals();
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
    expect(zeilen[0]!.textContent).toContain("seit 7 Tagen fällig");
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
});
