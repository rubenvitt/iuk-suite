// @vitest-environment jsdom

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { clickElement, fill, mount, query, queryAll, unmount } from "@/app/m/qr/_lib/test-dom";
import { vergissFluechtig } from "@/core/entwurf/ablage";
import { DingListe, type DingZeile } from "./DingListe";

const erfassen = vi.hoisted(() => vi.fn());
vi.mock("../../../_actions/sauerstoff", () => ({ messungErfassen: erfassen }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

const DING: DingZeile = {
  id: "d1", name: "Defi", nummer: "4711", wo: "RTW 1, Fach 2", imLager: false, ohneFach: false, aktiv: true,
  faellig: false, rot: false, rang: 100, termin: "MTK in 100 Tagen", hinweis: null, href: "/verwaltung/geraete/d1",
};
const ZEILEN: DingZeile[] = [
  DING,
  { ...DING, id: "d2", name: "Absauger", rang: 20, faellig: true, termin: "MTK in 20 Tagen" },
  { ...DING, id: "d3", name: "Sauger alt", rang: -3, faellig: true, rot: true, termin: "MTK seit 3 Tagen überfällig", wo: "RTW 2, ohne Fach", ohneFach: true },
  { ...DING, id: "d4", name: "Weg", aktiv: false },
];
const ids = () => queryAll("[data-zeile]").map((z) => z.dataset.zeile);
const pille = (text: string) => queryAll("button[aria-pressed]").find((b) => b.textContent!.startsWith(text))!;

const echt = window.getComputedStyle.bind(window);
beforeAll(() => { vi.spyOn(window, "getComputedStyle").mockImplementation((e) => echt(e)); });
beforeEach(() => { localStorage.clear(); vergissFluechtig(); erfassen.mockReset().mockResolvedValue({ ok: true, wert: { id: "m" } }); });
afterAll(() => vi.restoreAllMocks());
afterEach(async () => { await unmount(); });

describe("DingListe", () => {
  it("zeigt zuoberst, was am dringendsten ist, und Stillgelegtes nur auf Wunsch", async () => {
    await mount(<DingListe art="geraete" zeilen={ZEILEN} neu={null} />);
    expect(ids()).toEqual(["d3", "d2", "d1"]);
    expect(pille("Fällig").textContent).toBe("Fällig2");
    await clickElement(pille("Außer Dienst"));
    expect(ids()).toEqual(["d4"]);
  });

  it("„Ohne Fach“ zeigt genau, was im Check lose neben den Fächern steht", async () => {
    await mount(<DingListe art="geraete" zeilen={ZEILEN} neu={null} />);
    await clickElement(pille("Ohne Fach"));
    expect(ids()).toEqual(["d3"]);
  });

  it("sucht über Name, Nummer und Ort", async () => {
    await mount(<DingListe art="geraete" zeilen={ZEILEN} neu={null} />);
    await fill("input[type='search']", "rtw alt");
    expect(ids()).toEqual(["d3"]);
    await fill("input[type='search']", "nirgends");
    expect(document.body.textContent).toContain("Kein Treffer");
  });

  it("misst eine Flasche direkt aus der Zeile", async () => {
    const flasche = { ...DING, id: "f1", name: "O2 Nr. 7", druck: { bar: 20, prozent: 10, wechseln: true, abBar: 50 } };
    await mount(<DingListe art="sauerstoff" zeilen={[flasche]} neu={null} />);
    const knopf = query("[data-zeile='f1'] button");
    expect(knopf.getAttribute("aria-label")).toBe("O2 Nr. 7: 20 bar, wechseln. Messung eintragen");
    await clickElement(knopf);
    expect(document.body.querySelector(".ant-drawer input[aria-label='Druck (bar)']")).not.toBeNull();
  });

  it("bietet die Kontrolle nur bei einem Gerät im Dienst", async () => {
    const bz = { ...DING, kontrolle: "/verwaltung/bz/d1/kontrolle" };
    await mount(<DingListe art="bz" zeilen={[bz]} neu={null} />);
    expect(queryAll("[data-zeile] a").map((a) => a.getAttribute("href"))).toContain("/verwaltung/bz/d1/kontrolle");
    await unmount();
    await mount(<DingListe art="bz" zeilen={[{ ...bz, aktiv: false }]} neu={null} />);
    await clickElement(pille("Außer Dienst"));
    expect(queryAll("[data-zeile] a").map((a) => a.getAttribute("href"))).not.toContain("/verwaltung/bz/d1/kontrolle");
  });
});
