// @vitest-environment jsdom
import { App } from "antd";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clickElement, exists, mount, query, unmount } from "@/app/m/qr/_lib/test-dom";

const aktion = vi.hoisted(() => ({ fuhrparkTerminAction: vi.fn(), fuhrparkZusatzAction: vi.fn() }));
vi.mock("../../_actions/technik", () => aktion);

import { fuhrparkStand } from "../../_lib/technik/fuhrparkRegeln";
import { FuhrparkKarte } from "./FuhrparkKarte";

const punkt = (schluessel: string, titel: string) => ({ schluessel, titel, aktiv: true });
const ZUSATZ = [{ ...punkt("x_lbw", "Ladebordwand"), punkte: [punkt("x_a", "Plattform"), punkt("x_b", "Warnleuchten")] }];
const HEUTE = "2026-12-29";

beforeEach(() => { aktion.fuhrparkZusatzAction.mockReset().mockResolvedValue({ ok: true }); });
afterEach(async () => { await unmount(); });

const zeige = (stand = fuhrparkStand(null, "2026-12-01", HEUTE), darfVerwalten = true) =>
  mount(<App><FuhrparkKarte stammId="f1" stand={stand} zusatz={ZUSATZ} darfVerwalten={darfVerwalten} /></App>);
/** Auch in der Schublade: sie hängt als Portal am Dokument. */
const knopf = (text: string) => Array.from(document.body.querySelectorAll("button")).find((b) => b.textContent === text || b.getAttribute("aria-label") === text)!;

describe("FuhrparkKarte", () => {
  it("überfällig mit Termin; ohne Verwaltungsrecht keine Knöpfe", async () => {
    await zeige(undefined, false);
    expect(query("[data-karte='fuhrpark']").textContent).toContain("überfällig");
    expect(query("[data-rolle='fuhrpark-termin']").textContent).toBe("01.12.2026");
    expect(exists("[data-rolle='fuhrpark-starten']")).toBe(false);
  });

  it("nach dem ersten Abschluss gibt es keinen Termin von Hand mehr", async () => {
    await zeige(fuhrparkStand("2026-12-01", null, HEUTE));
    expect(knopf("Termin ändern")).toBeUndefined();
    expect(query("[data-rolle='fuhrpark-termin']").textContent).toBe("01.06.2027");
  });

  it("Punkte ordnen, ausschalten und speichern", async () => {
    await zeige();
    await clickElement(knopf("Eigene Prüfpunkte"));
    await clickElement(knopf("Warnleuchten nach oben"));
    await clickElement(knopf("Plattform: im Check"));
    await clickElement(knopf("Speichern"));
    await vi.waitFor(() => expect(aktion.fuhrparkZusatzAction).toHaveBeenCalledTimes(1));
    expect(aktion.fuhrparkZusatzAction).toHaveBeenCalledWith("f1", { kategorien: [{ ...ZUSATZ[0], punkte: [punkt("x_b", "Warnleuchten"), { ...punkt("x_a", "Plattform"), aktiv: false }] }] });
  });
});
