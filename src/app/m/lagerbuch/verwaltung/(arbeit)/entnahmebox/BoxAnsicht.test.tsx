// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { clickElement, mount, query, queryAll, queryPortal, unmount } from "@/app/m/qr/_lib/test-dom";
import type { BoxPosten } from "../../../_lib/lesepfade/entnahmebox";
import { BoxAnsicht, type EinheitOption, type ZugangZeile } from "./BoxAnsicht";

const m = vi.hoisted(() => ({ buche: vi.fn(), refresh: vi.fn(), replace: vi.fn() }));
vi.mock("../../../_actions/entnahmebox", () => ({ bucheInEntnahmebox: m.buche }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: m.refresh, replace: m.replace }),
  usePathname: () => "/verwaltung/entnahmebox",
}));

const EINHEITEN: EinheitOption[] = [{ id: "fz-1", name: "RTW 1", aktiv: true }, { id: "fz-2", name: "RTW 2", aktiv: false }];
const CHARGE = { id: "ch-1", chargenNr: "L-100", verfall: "2030-01", rest: 2, ampel: "gruen" as const, text: "bis 01/30" };
const POSTEN: BoxPosten[] = [{
  artikelId: "art-1", artikelName: "Kühlkompresse", einheit: "Stk", menge: 6,
  chargen: [CHARGE, { ...CHARGE, id: "ch-2", chargenNr: "L-200", verfall: "2031-01", rest: 4 }], gemeldet: null,
}];
const ZUGAENGE: ZugangZeile[] = [{
  buchungId: "b-1", zeit: "16.09.2026, 08:47", artikelName: "Kühlkompresse", menge: 2, einheit: "Stk", herkunft: "RTW 1", wer: "A. Verwaltung",
}];
const ansicht = (teil: Partial<Parameters<typeof BoxAnsicht>[0]> = {}) => (
  <BoxAnsicht nimmtAuf einheiten={EINHEITEN} gewaehltId="" quellPosten={[]} inhalt={POSTEN} zugaenge={ZUGAENGE} {...teil} />
);
const text = () => document.body.textContent ?? "";
const knopf = (t: string) => Array.from(document.body.querySelectorAll<HTMLElement>("button")).find((b) => b.textContent === t);

const echt = window.getComputedStyle.bind(window);
beforeAll(() => { vi.spyOn(window, "getComputedStyle").mockImplementation((e) => echt(e)); });
beforeEach(() => { m.buche.mockReset().mockResolvedValue({ ok: true, wert: { gebucht: 2 } }); m.replace.mockReset(); });
afterAll(() => vi.restoreAllMocks());
afterEach(() => unmount());

describe("In die Box legen", () => {
  it("fehlt, wenn die Box stillgelegt ist; ihr Inhalt bleibt zu sehen", async () => {
    await mount(ansicht({ nimmtAuf: false }));
    expect(knopf("In die Box legen")).toBeUndefined();
    expect(text()).toContain("Kühlkompresse");
    expect(text()).toContain("aus RTW 1");
  });

  it("fragt zuerst, aus welcher Einheit, und merkt sie in der Adresse", async () => {
    await mount(ansicht());
    await clickElement(knopf("In die Box legen")!);
    await clickElement(knopf("RTW 2, außer Dienst")!);
    expect(m.replace).toHaveBeenCalledWith("/verwaltung/entnahmebox?von=fz-2", { scroll: false });
  });

  it("bucht Artikel, Charge und Menge, höchstens was in der Charge liegt", async () => {
    await mount(ansicht({ gewaehltId: "fz-1", quellPosten: POSTEN }));
    await clickElement(queryPortal("[role='checkbox']"));
    await clickElement(knopf("L-100, 01/30")!);
    const mehr = () => queryPortal<HTMLButtonElement>("button[aria-label='Menge mehr']");
    await clickElement(mehr());
    expect(mehr().disabled).toBe(true);
    await clickElement(queryPortal("[data-rolle='box-buchen']"));
    expect(m.buche).toHaveBeenCalledWith({ fahrzeugId: "fz-1", artikelId: "art-1", menge: 2, chargeId: "ch-1" });
    expect(query("[data-rolle='tat-meldung']").textContent).toContain("2 Kühlkompresse aus RTW 1 in der Box");
  });

  it("nimmt ohne Wahl der Charge die zuerst ablaufende", async () => {
    await mount(ansicht({ gewaehltId: "fz-1", quellPosten: POSTEN }));
    await clickElement(queryPortal("[role='checkbox']"));
    await clickElement(queryPortal("[data-rolle='box-buchen']"));
    expect(m.buche).toHaveBeenCalledWith({ fahrzeugId: "fz-1", artikelId: "art-1", menge: 1, chargeId: null });
  });
});

describe("Was in der Box liegt", () => {
  it("nennt je Charge Menge, Nummer und Verfall", async () => {
    await mount(ansicht());
    expect(query("[data-zeile='art-1']").textContent).toContain("2 L-100, 01/30; 4 L-200, 01/31");
  });

  it("schreibt „abgelaufen“ als Wort hin, statt es nur zu färben", async () => {
    await mount(ansicht({ inhalt: [{ ...POSTEN[0]!, chargen: [{ ...CHARGE, verfall: "2026-01", ampel: "rot", text: "abgelaufen 01/26" }] }] }));
    expect(query("[data-zeile='art-1']").textContent).toContain("abgelaufen 01/26");
  });

  it("zeigt die gemeldete Angabe auch bei einer Charge ohne Verfall (DRK-377)", async () => {
    await mount(ansicht({ inhalt: [{
      ...POSTEN[0]!, chargen: [{ ...CHARGE, chargenNr: "Korrektur", verfall: "2099-12", text: "ohne Verfall" }],
      gemeldet: { verfall: "2026-05", ampel: "rot", abgelaufen: true, text: "abgelaufen 05/26" },
    }] }));
    expect(query("[data-zeile='art-1']").textContent).toContain("abgelaufen 05/26");
  });

  it("lässt eine unbekannte Herkunft weg, statt eine rohe Id zu zeigen", async () => {
    await mount(ansicht({ zugaenge: [{ ...ZUGAENGE[0]!, herkunft: null }] }));
    expect(query("[data-zeile='b-1']").textContent).not.toContain("aus");
    expect(queryAll("[data-zeile='b-1']")).toHaveLength(1);
  });
});
