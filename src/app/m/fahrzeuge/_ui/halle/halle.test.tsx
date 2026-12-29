// @vitest-environment jsdom
import { act } from "react";
import { App } from "antd";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clickElement, exists, fill, mount, query, queryAll, unmount } from "@/app/m/qr/_lib/test-dom";

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
const aktion = vi.hoisted(() => ({ hallenplanSpeichernAction: vi.fn() }));
vi.mock("../../_actions/technik", () => aktion);

import type { Hallenplan, HallenFahrzeug, PlanTeil } from "../../_lib/halle/regeln";
import { HallenplanSeite } from "./HallenplanSeite";
import { HallenplanTafel } from "./HallenplanTafel";

const teil = (id: string, art: PlanTeil["art"], name: string, rest: Partial<PlanTeil> = {}): PlanTeil =>
  ({ id, art, name, x: 100, y: 100, breite: 400, laenge: 700, hoehe: null, fahrzeugId: null, ...rest });
const PLAN: Hallenplan = {
  standort: "Uelzen", stand: 3, breite: 2700, laenge: 1800,
  teile: [
    teil("p1", "platz", "Platz 1", { fahrzeugId: "gw" }), teil("h1", "halle", "Haupthalle", { breite: 1800, laenge: 900 }), teil("p2", "platz", "Platz 2", { x: 600 }),
  ],
};
const fz = (id: string, titel: string, rest: Partial<HallenFahrzeug> = {}): HallenFahrzeug =>
  ({ id, titel, aktiv: true, masse: { laengeCm: 740, breiteCm: 245, hoeheCm: 330 }, einsatz: { status: "einsatzbereit", text: null, seit: null }, meldungen: [], ...rest });
const FAHRZEUGE = [
  fz("gw", "GW-San", { einsatz: { status: "nicht_einsatzbereit", text: "Springt nicht an", seit: null }, meldungen: [{ id: "m1", kurz: "Springt nicht an", status: "offen" }] }),
  fz("elw", "ELW 1", { aktiv: false }),
];

beforeEach(() => { aktion.hallenplanSpeichernAction.mockReset().mockResolvedValue({ ok: true }); });
afterEach(async () => { await unmount(); });

const seite = (plan = PLAN, darfVerwalten = true) => mount(<App><HallenplanSeite plan={plan} fahrzeuge={FAHRZEUGE} standorte={["Uelzen"]} darfVerwalten={darfVerwalten} /></App>);
const knopf = (text: string) => queryAll("button").find((b) => b.textContent === text)!;
const gesendet = () => (aktion.hallenplanSpeichernAction.mock.calls[0] as [string, { stand: number; teile: PlanTeil[] }])[1];

describe("Grundriss", () => {
  it("Hallenteile liegen unter den Plätzen; am Platz stehen Status, Mangel und was nicht passt", async () => {
    await seite(PLAN, false);
    expect(queryAll("[data-teil]").map((t) => t.getAttribute("data-teil"))).toEqual(["halle", "platz", "platz"]);
    const platz = query("[data-einsatz='nicht_einsatzbereit']");
    expect(platz.textContent).toContain("GW-San");
    expect(platz.textContent).toContain("0,4 m zu lang");
    expect(platz.querySelector("a[href='/meldungen/m1']")).not.toBeNull();
    expect(query("[data-rolle='ohne-platz']").textContent).toContain("ELW 1außer Dienst");
    expect(knopf("Grundriss bearbeiten")).toBeUndefined();
  });

  it("die Hallentafel zeigt denselben Plan ohne Verweise und ohne Maßhinweise", async () => {
    await mount(<HallenplanTafel plan={PLAN} fahrzeuge={FAHRZEUGE} ansichten={[{ titel: "Termine", href: "/hallentafel?k=x", aktiv: false }, { titel: "Halle Uelzen", href: "/hallentafel?k=x&standort=Uelzen", aktiv: true }]} />);
    expect(queryAll("a").map((a) => a.textContent)).toEqual(["Termine", "Halle Uelzen"]);
    expect(query("[data-einsatz='nicht_einsatzbereit']").textContent).toContain("Springt nicht an");
    expect(exists("[data-rolle='passt-nicht']")).toBe(false);
  });
});

describe("Editor", () => {
  it("schiebt mit den Pfeilen, ändert mit Umschalt die Größe und speichert den ganzen Plan mit seinem Stand", async () => {
    await seite();
    await clickElement(knopf("Grundriss bearbeiten"));
    const taste = (key: string, shiftKey = false) => act(async () => {
      query("button[aria-label^='Platz 2']").dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey, bubbles: true }));
    });
    await taste("ArrowRight");
    await taste("ArrowDown", true);
    await fill("#hp-name", "Waschplatz");
    await fill("#hp-hoehe", "3,2");
    await clickElement(knopf("Drehen"));
    await clickElement(knopf("Speichern"));
    await vi.waitFor(() => expect(aktion.hallenplanSpeichernAction).toHaveBeenCalledTimes(1));
    expect(gesendet().stand).toBe(3);
    expect(gesendet().teile.find((t) => t.id === "p2")).toMatchObject({ name: "Waschplatz", x: 650, breite: 750, laenge: 400, hoehe: 320 });
    await vi.waitFor(() => expect(exists("[data-rolle='plan-editor']")).toBe(false));
  });

  it("zieht mit dem Zeiger auf das Raster von einem halben Meter", async () => {
    await seite();
    await clickElement(knopf("Grundriss bearbeiten"));
    const flaeche = query("[data-rolle='flaeche']");
    flaeche.getBoundingClientRect = () => ({ left: 0, top: 0, width: 270, height: 180 }) as DOMRect;
    const zeiger = (el: Element, art: string, x: number, y: number) => act(async () => {
      el.dispatchEvent(new MouseEvent(art, { bubbles: true, button: 0, clientX: x, clientY: y }));
    });
    await zeiger(query("button[aria-label^='Platz 2']"), "pointerdown", 70, 20);
    await zeiger(flaeche, "pointermove", 82, 14);
    await zeiger(flaeche, "pointerup", 82, 14);
    await zeiger(flaeche, "pointermove", 200, 100);
    await clickElement(knopf("Speichern"));
    await vi.waitFor(() => expect(aktion.hallenplanSpeichernAction).toHaveBeenCalled());
    expect(gesendet().teile.find((t) => t.id === "p2")).toMatchObject({ x: 700, y: 50, breite: 400 });
  });

  it("legt einen neuen Plan an; ein ungültiges Maß ändert nichts", async () => {
    await seite({ ...PLAN, stand: 0, teile: [] });
    expect(document.body.textContent).toContain("Für Uelzen gibt es noch keinen Grundriss.");
    await clickElement(knopf("Grundriss anlegen"));
    await clickElement(knopf("Stellplatz"));
    await fill("#hp-laenge", "viel");
    await clickElement(knopf("Hallenteil"));
    await clickElement(knopf("Entfernen"));
    await clickElement(knopf("Speichern"));
    await vi.waitFor(() => expect(aktion.hallenplanSpeichernAction).toHaveBeenCalled());
    expect(gesendet().teile).toEqual([expect.objectContaining({ art: "platz", name: "Platz 1", laenge: 700 })]);
  });
});
