// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clickElement, fill, mount, query, queryAll, unmount } from "@/app/m/qr/_lib/test-dom";
import { ChecksListe, type CheckAnzeigeZeile } from "./ChecksListe";

const ersetzen = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: ersetzen, refresh: vi.fn() }),
  usePathname: () => "/verwaltung/checks",
}));

const ZEILE: CheckAnzeigeZeile = {
  id: "c-1", href: "/verwaltung/checks/c-1", name: "RTW 1", wann: "07.08.2026, 12:00", art: "Kurzcheck", wer: "Beispiel",
  offen: ["1 fehlt weiter", "1 Plombe offen"], getan: ["2 korrigiert"], laeuft: false,
};
const GUT: CheckAnzeigeZeile = { ...ZEILE, id: "c-2", name: "KTW 1", offen: [] };
const LAEUFT: CheckAnzeigeZeile = { ...GUT, id: "c-3", laeuft: true };

const liste = (teil: Partial<Parameters<typeof ChecksListe>[0]> = {}) => (
  <ChecksListe
    fz="" von="" bis="" mitOffenen={false} einheiten={[{ wert: "rtw-1", text: "RTW 1" }]} hinweise={[]}
    zeilen={[ZEILE, GUT, LAEUFT]} mehr={false} {...teil}
  />
);
const ids = () => queryAll("[data-zeile]").map((z) => z.getAttribute("data-zeile"));
const pille = (name: string, text: string) =>
  Array.from(document.querySelectorAll<HTMLElement>(`[role='group'][aria-label='${name}'] button`)).find((b) => b.textContent === text)!;

beforeEach(() => ersetzen.mockReset());
afterEach(unmount);

describe("ChecksListe", () => {
  it("nennt zuerst, was offen blieb, und sonst, was erledigt wurde", async () => {
    await mount(liste());
    const text = (id: string) => query(`[data-zeile='${id}']`).textContent;
    expect(text("c-1")).toMatch(/1 fehlt weiter1 Plombe offen$/);
    expect(text("c-2")).toMatch(/alles gut2 korrigiert$/);
    expect(text("c-3")).toContain("läuft noch");
  });

  it("sucht über Name, Person und Befund", async () => {
    await mount(liste());
    await fill("input[type='search']", "plombe");
    expect(ids()).toEqual(["c-1"]);
    await fill("input[type='search']", "xyz");
    expect(document.body.textContent).toContain("Kein Treffer");
  });

  it("schreibt Filter in die Adresse und nimmt sie einzeln wieder weg", async () => {
    await mount(liste({ fz: "rtw-1", mitOffenen: true, von: "2026-08-01" }));
    expect(queryAll("button[aria-label^='Filter ']").map((b) => b.getAttribute("aria-label")))
      .toEqual(["Filter RTW 1 entfernen", "Filter mit laufenden entfernen", "Filter ab 01.08.2026 entfernen"]);
    await clickElement(query("button[aria-label='Filter RTW 1 entfernen']"));
    expect(ersetzen).toHaveBeenLastCalledWith("/verwaltung/checks?von=2026-08-01&offen=1", { scroll: false });

    await clickElement(queryAll("button").find((b) => b.textContent === "Filter")!);
    await clickElement(pille("Stand", "Nur fertige"));
    expect(ersetzen).toHaveBeenLastCalledWith("/verwaltung/checks?fz=rtw-1&von=2026-08-01", { scroll: false });
    await clickElement(pille("Einheit", "Alle"));
    expect(ersetzen).toHaveBeenLastCalledWith("/verwaltung/checks?von=2026-08-01&offen=1", { scroll: false });
  });

  it("sagt, wenn es mehr gibt oder noch gar nichts", async () => {
    await mount(liste({ mehr: true }));
    expect(document.body.textContent).toContain("Die neuesten 3 Checks");
    await unmount();
    await mount(liste({ zeilen: [] }));
    expect(document.body.textContent).toContain("Noch kein Check");
  });
});
