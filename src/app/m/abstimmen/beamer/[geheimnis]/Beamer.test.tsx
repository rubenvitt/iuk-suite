// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mount, unmount } from "@/app/m/qr/_lib/test-dom";
import { zaehle } from "../../_lib/wahl/auszaehlung";
import type { BeamerStand } from "../../_lib/wahl/beamer";
import { Beamer, type BeamerWahl } from "./Beamer";

const WAHL: BeamerWahl = {
  titel: "Jugendsprecher:in",
  art: "auswahl",
  plaetze: 1,
  kandidaten: [{ id: "a", name: "Ärne", zusatz: null }, { id: "b", name: "Zoë", zusatz: "Gruppe 2" }],
};
const OFFEN: BeamerStand = { status: "offen", abgegeben: 12, ausgegeben: 20 };
const ERGEBNIS = zaehle(
  [{ art: "auswahl", gewaehlt: ["a"] }, { art: "auswahl", gewaehlt: ["a"] }, { art: "auswahl", gewaehlt: ["b"] }],
  { art: "auswahl", kandidatenIds: ["a", "b"], plaetze: 1 },
  1,
);

const abruf = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
let sichtbarkeit: DocumentVisibilityState = "visible";

function antwort(status: number, body: unknown): Response {
  return { ok: status === 200, status, json: async () => body } as Response;
}

beforeEach(() => {
  vi.useFakeTimers();
  sichtbarkeit = "visible";
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => sichtbarkeit });
  abruf.mockReset();
  vi.stubGlobal("fetch", abruf);
  window.history.replaceState(null, "", "/beamer/abcdefghijklmnopqrstuvwx");
});
afterEach(async () => {
  await unmount();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const text = () => document.body.textContent ?? "";
const takt = async (ms = 3_000) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };

describe("Beamer", () => {
  it("offen: Ring „12 von 20“, kein Ergebnis", async () => {
    await mount(<Beamer wahl={WAHL} anfang={OFFEN} codeAdresse="abstimmen.example/w" />);
    expect(text()).toContain("12");
    expect(text()).toContain("von 20");
    expect(text()).toContain("Stimmen abgegeben");
    expect(text()).toContain("abstimmen.example/w");
    expect(text()).not.toContain("Ärne");
  });

  it("fragt alle 3 s den Stand neben der Seite ab und zeigt nach der Auszählung die Balken", async () => {
    abruf.mockResolvedValueOnce(antwort(200, { status: "offen", abgegeben: 13, ausgegeben: 20 }));
    await mount(<Beamer wahl={WAHL} anfang={OFFEN} codeAdresse="x/w" />);
    await takt();
    expect(abruf).toHaveBeenCalledWith("/beamer/abcdefghijklmnopqrstuvwx/stand", { cache: "no-store" });
    expect(text()).toContain("13");

    abruf.mockResolvedValueOnce(antwort(200, { status: "ausgezaehlt", abgegeben: 4, ausgegeben: 20, ergebnis: ERGEBNIS }));
    await takt();
    expect(text()).toContain("Ergebnis der Wahl");
    expect(text()).toContain("Ärne");
    expect(text()).toContain("gewählt");
    expect(text()).toContain("Ungültig");

    // Ausgezählt ist endgültig: die Abfrage ruht.
    const bisher = abruf.mock.calls.length;
    await takt(10_000);
    expect(abruf.mock.calls.length).toBe(bisher);
  });

  it("ruht bei verstecktem Dokument und fragt beim Zurückkommen sofort", async () => {
    sichtbarkeit = "hidden";
    abruf.mockResolvedValue(antwort(200, OFFEN));
    await mount(<Beamer wahl={WAHL} anfang={OFFEN} codeAdresse="x/w" />);
    await takt(10_000);
    expect(abruf).not.toHaveBeenCalled();
    sichtbarkeit = "visible";
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(abruf).toHaveBeenCalledTimes(1);
  });

  it("404 → Adresse gilt nicht mehr, keine weiteren Abfragen", async () => {
    abruf.mockResolvedValue(antwort(404, { fehler: "unbekannt" }));
    await mount(<Beamer wahl={WAHL} anfang={OFFEN} codeAdresse="x/w" />);
    await takt();
    expect(text()).toContain("Diese Beamer-Adresse gilt nicht mehr.");
    await takt(10_000);
    expect(abruf).toHaveBeenCalledTimes(1);
  });
});
