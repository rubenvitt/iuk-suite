// @vitest-environment jsdom

import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clickElement, mount, query, queryAll, unmount } from "@/app/m/qr/_lib/test-dom";
import { MaengelListe, type MangelKarte } from "./MaengelListe";

const mocks = vi.hoisted(() => ({ erledigen: vi.fn(), oeffnen: vi.fn() }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("../../../_actions/maengel", () => ({
  mangelErledigen: (...a: unknown[]) => mocks.erledigen(...a),
  mangelWiederOeffnen: (...a: unknown[]) => mocks.oeffnen(...a),
}));

const OFFEN: MangelKarte = {
  id: "m-1", ort: "RTW 1", ortAktiv: true, punkte: ["Licht defekt"], beschreibung: "hinten links", melderName: "Beispiel", fotos: 2,
  gemeldet: "07.08.2026", erledigt: null, erledigtVermerk: null, geraet: null, ausCheck: true,
};
const ERLEDIGT: MangelKarte = { ...OFFEN, id: "m-2", punkte: ["Tür klemmt"], erledigt: "06.08.2026", erledigtVermerk: "Scharnier geölt", fotos: 0 };

const blatt = () => document.querySelector<HTMLElement>(".ant-drawer-body");
const knopf = (text: string) => Array.from(document.querySelectorAll<HTMLElement>("button")).find((b) => b.textContent === text)!;
const ruhe = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

beforeEach(() => {
  mocks.erledigen.mockReset().mockResolvedValue({ ok: true });
  mocks.oeffnen.mockReset().mockResolvedValue({ ok: true });
});
afterEach(unmount);

describe("MaengelListe", () => {
  it("zeigt im Blatt alles, was gemeldet wurde", async () => {
    await mount(<MaengelListe offen={[OFFEN]} erledigt={[ERLEDIGT]} />);
    expect(query("[data-rolle='maengel-offen'] [data-zeile='m-1']").textContent).toContain("2 Fotos");
    await clickElement(query("[data-zeile='m-1'] button"));
    for (const text of ["hinten links", "RTW 1", "07.08.2026", "beim Check, Beispiel"]) expect(blatt()?.textContent, text).toContain(text);
    expect(blatt()?.querySelectorAll("img[alt*='Mangel an RTW 1']")).toHaveLength(2);
  });

  it("erledigt mit Vermerk und macht es rückgängig", async () => {
    await mount(<MaengelListe offen={[OFFEN]} erledigt={[]} />);
    await clickElement(query("[data-zeile='m-1'] button"));
    const feld = blatt()!.querySelector("textarea")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(feld, "Birne getauscht");
      feld.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { blatt()!.querySelector("form")!.requestSubmit(); });
    await ruhe();
    expect(mocks.erledigen).toHaveBeenCalledWith({ id: "m-1", vermerk: "Birne getauscht" });
    expect(query("[data-rolle='tat-meldung']").textContent).toContain("Mangel erledigt");
    await clickElement(knopf("Rückgängig"));
    await ruhe();
    expect(mocks.oeffnen).toHaveBeenCalledWith({ id: "m-1" });
  });

  it("öffnet einen erledigten wieder", async () => {
    await mount(<MaengelListe offen={[]} erledigt={[ERLEDIGT]} />);
    expect(document.body.textContent).toContain("Kein offener Mangel");
    expect(queryAll("[data-rolle='maengel-erledigt'] [data-zeile]")[0]!.textContent).toContain("Scharnier geölt");
    await clickElement(query("[data-zeile='m-2'] button"));
    await clickElement(knopf("Wieder öffnen"));
    await ruhe();
    expect(mocks.oeffnen).toHaveBeenCalledWith({ id: "m-2" });
  });
});
