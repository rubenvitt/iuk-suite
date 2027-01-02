// @vitest-environment jsdom
import { act } from "react";
import { App } from "antd";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clickElement, exists, existsPortal, fillElement, mount, query, queryAll, queryPortal, unmount } from "@/app/m/qr/_lib/test-dom";

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
const aktion = vi.hoisted(() => ({ hallenplanSpeichernAction: vi.fn(), stellplatzSetzenAction: vi.fn() }));
vi.mock("../../_actions/technik", () => aktion);

import type { Hallenplan, HallenFahrzeug, PlanTeil } from "../../_lib/halle/regeln";
import { Grundriss } from "./Grundriss";
import { HallenplanSeite } from "./HallenplanSeite";
import { beginnVerlauf, verlauf } from "./planVerlauf";

const teil = (id: string, art: PlanTeil["art"], name: string, rest: Partial<PlanTeil> = {}): PlanTeil =>
  ({ id, art, name, x: 100, y: 100, breite: 400, laenge: 700, hoehe: null, fahrzeugId: null, ...rest });
const PLAN: Hallenplan = {
  id: "a", standort: "Uelzen", name: "Halle 1", stand: 3, breite: 2700, laenge: 1800,
  teile: [
    teil("p1", "platz", "Platz 1", { fahrzeugId: "gw" }), teil("h1", "halle", "Haupthalle", { breite: 1800, laenge: 900 }), teil("p2", "platz", "Platz 2", { x: 600 }),
    teil("d1", "tuer", "", { x: 200, y: 85, breite: 100, laenge: 30 }),
  ],
};
const HALLE2: Hallenplan = { ...PLAN, id: "b", name: "Halle 2", stand: 1, teile: [teil("q1", "platz", "Außen", { fahrzeugId: "mtw" })] };
const fz = (id: string, titel: string, rest: Partial<HallenFahrzeug> = {}): HallenFahrzeug =>
  ({ id, titel, aktiv: true, masse: { laengeCm: 740, breiteCm: 245, hoeheCm: 330 }, einsatz: { status: "einsatzbereit", text: null, seit: null }, meldungen: [], ...rest });
const FAHRZEUGE = [
  fz("gw", "GW-San", { einsatz: { status: "nicht_einsatzbereit", text: "Springt nicht an", seit: null }, meldungen: [{ id: "m1", kurz: "Springt nicht an", status: "offen" }] }),
  fz("elw", "ELW 1", { aktiv: false, masse: { laengeCm: 500, breiteCm: 200, hoeheCm: 200 } }),
];

beforeEach(() => {
  aktion.hallenplanSpeichernAction.mockReset().mockResolvedValue({ ok: true });
  aktion.stellplatzSetzenAction.mockReset().mockResolvedValue({ ok: true });
});
afterEach(async () => { await unmount(); });

const seite = (plaene = [PLAN], darfVerwalten = true) =>
  mount(<App><HallenplanSeite standort="Uelzen" plaene={plaene} fahrzeuge={[...FAHRZEUGE, ...(plaene.length > 1 ? [fz("mtw", "MTW")] : [])]} standorte={["Uelzen"]} darfVerwalten={darfVerwalten} /></App>);
const knopf = (text: string) => [...document.querySelectorAll("button")].find((b) => b.textContent === text)!;
const gesendet = () => (aktion.hallenplanSpeichernAction.mock.calls[0] as [string, { stand: number; name: string; teile: PlanTeil[] }])[1];
const zeiger = (el: Element | Window, art: string, x: number, y: number) => act(async () => {
  el.dispatchEvent(new MouseEvent(art, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y }));
});

describe("Ansicht", () => {
  it("ohne Verwaltungsrecht: Teile in Zeichenfolge, Status, Mangel und Maße am Platz, nichts zum Zuordnen", async () => {
    await seite([PLAN], false);
    expect(queryAll("[data-teil]").map((t) => t.getAttribute("data-teil"))).toEqual(["halle", "platz", "platz", "tuer"]);
    const platz = query("[data-einsatz='nicht_einsatzbereit']");
    expect(platz.textContent).toContain("GW-San");
    expect(platz.textContent).toContain("0,4 m zu lang");
    expect(platz.querySelector("a[href='/meldungen/m1']")).not.toBeNull();
    expect(query("[data-rolle='ohne-platz']").textContent).toContain("ELW 1");
    expect(knopf("Grundriss bearbeiten")).toBeUndefined();
    expect(exists("[data-ablage]")).toBe(false);
  });

  it("Fahrzeug antippen, Platz antippen: jeder Platz zeigt vorher, ob es passt", async () => {
    await seite();
    await clickElement(query("[data-fahrzeug='elw']"));
    expect(query("[data-id='p2']").getAttribute("data-passt")).toBe("ja");
    await clickElement(query("[data-id='p1']"));
    await vi.waitFor(() => expect(aktion.stellplatzSetzenAction).toHaveBeenCalledWith("elw", { planId: "a", platzId: "p1" }));
    await vi.waitFor(() => expect(document.body.textContent).toContain("ELW 1 steht auf Platz 1. GW-San hat jetzt keinen Stellplatz."));
  });

  it("zieht ein Fahrzeug von Platz zu Platz und zurück in die Liste", async () => {
    await seite();
    const ziel = { an: "" };
    document.elementFromPoint = () => query(ziel.an);
    ziel.an = "[data-id='p2']";
    await zeiger(query("[data-id='p1']"), "pointerdown", 10, 10);
    await zeiger(window, "pointermove", 60, 10);
    expect(query("[data-id='p2']").getAttribute("data-passt")).toBe("nein");
    expect(query("[data-id='p2']").getAttribute("data-ueber")).toBe("ja");
    await zeiger(window, "pointerup", 60, 10);
    await vi.waitFor(() => expect(aktion.stellplatzSetzenAction).toHaveBeenLastCalledWith("gw", { planId: "a", platzId: "p2" }));
    ziel.an = "[data-ablage='liste']";
    await zeiger(query("[data-id='p1']"), "pointerdown", 10, 10);
    await zeiger(window, "pointermove", 60, 10);
    await zeiger(window, "pointerup", 60, 10);
    await vi.waitFor(() => expect(aktion.stellplatzSetzenAction).toHaveBeenLastCalledWith("gw", null));
  });

  it("mehrere Hallen: umschalten, Fahrzeuge der anderen Halle stehen in der Liste", async () => {
    await seite([PLAN, HALLE2]);
    expect(query("[data-rolle='ohne-platz']").textContent).toMatch(/Ohne StellplatzELW 1.*Halle 2MTW/);
    await clickElement(queryAll("input[type='radio']")[1]);
    expect(query("[data-id='q1']").textContent).toContain("MTW");
    expect(location.search).toContain("halle=b");
  });

  it("die Hallentafel zeigt denselben Plan ohne Verweise und ohne Maßhinweise", async () => {
    await mount(<Grundriss plan={PLAN} fahrzeuge={FAHRZEUGE} ohne={[FAHRZEUGE[1]]} />);
    expect(queryAll("a, button")).toEqual([]);
    expect(query("[data-einsatz='nicht_einsatzbereit']").textContent).toContain("Springt nicht an");
    expect(query("[data-rolle='ohne-platz']").textContent).toContain("ELW 1außer Dienst");
    expect(exists("[data-rolle='passt-nicht']")).toBe(false);
  });

  it("der Schriftlauf eines Stellplatzes steht am Inhalt, ohne Einstellung automatisch", async () => {
    await mount(<Grundriss plan={{ ...PLAN, teile: [teil("p1", "platz", "Platz 1", { schrift: "hoch" }), teil("p2", "platz", "Platz 2"), teil("r", "raum", "Küche")] }} fahrzeuge={[]} ohne={[]} />);
    expect(queryAll("[data-schrift]").map((x) => x.getAttribute("data-schrift"))).toEqual(["hoch", "auto"]);
  });
});

describe("Zeichnen", () => {
  /** Die Ebene ist 1000 cm = 1000 px: ein Pixel ist ein Zentimeter. */
  const oeffne = async (plan = PLAN) => {
    await seite([plan]);
    await clickElement(knopf("Grundriss bearbeiten"));
    const ebene = queryPortal("[data-rolle='plan-editor'] [data-rolle='flaeche']");
    ebene.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 1000 }) as DOMRect;
    return queryPortal("[data-rolle='plan-editor'] [data-rolle='leinwand']");
  };
  const imEditor = (id: string) => queryPortal(`[data-rolle='plan-editor'] [data-id='${id}']`);
  const fuelle = (sel: string, wert: string) => fillElement(queryPortal<HTMLInputElement>(sel), wert);
  const taste = (el: Element, key: string, rest: KeyboardEventInit = {}) => act(async () => { el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, ...rest })); });
  const speichere = async () => { await clickElement(knopf("Speichern")); await vi.waitFor(() => expect(aktion.hallenplanSpeichernAction).toHaveBeenCalled()); };

  it("Tastatur und Felder; gespeichert wird der ganze Plan mit seinem Stand", async () => {
    await oeffne();
    await taste(imEditor("p2"), "ArrowRight", { shiftKey: true });
    await taste(imEditor("p2"), "ArrowDown");
    await fuelle("#hp-name", "Waschplatz");
    await fuelle("#hp-hoehe", "3,2");
    await fuelle("#hp-laenge", "viel");
    await clickElement(knopf("Drehen"));
    await speichere();
    expect(aktion.hallenplanSpeichernAction.mock.calls[0][0]).toBe("a");
    expect(gesendet()).toMatchObject({ standort: "Uelzen", name: "Halle 1", stand: 3 });
    expect(gesendet().teile.find((t) => t.id === "p2")).toMatchObject({ name: "Waschplatz", x: 550, y: 260, breite: 700, laenge: 400, hoehe: 320 });
    await vi.waitFor(() => expect(existsPortal("[data-rolle='plan-editor']")).toBe(false));
  });

  it("zieht ein Teil, nimmt den Zug zurück und wiederholt ihn", async () => {
    const brett = await oeffne();
    await zeiger(imEditor("p2"), "pointerdown", 700, 200);
    await zeiger(brett, "pointermove", 730, 243);
    await zeiger(brett, "pointerup", 730, 243);
    expect(imEditor("p2").style.left).toBe("63%");
    await clickElement(queryPortal("[aria-label='Rückgängig']"));
    expect(imEditor("p2").style.left).toBe("60%");
    await clickElement(queryPortal("[aria-label='Wiederholen']"));
    await speichere();
    expect(gesendet().teile.find((t) => t.id === "p2")).toMatchObject({ x: 630, y: 140 });
  });

  it("zeichnet durch Aufziehen und durch Antippen; das Tor sitzt auf der Wand", async () => {
    const brett = await oeffne();
    await clickElement(queryPortal("[data-werkzeug='raum']"));
    await zeiger(brett, "pointerdown", 1950, 105);
    await zeiger(brett, "pointermove", 2253, 408);
    expect(queryPortal("[data-rolle='mass']").textContent).toBe("3,00 × 3,10 m");
    await zeiger(brett, "pointerup", 2253, 408);
    await clickElement(queryPortal("[data-werkzeug='tor']"));
    await zeiger(brett, "pointerdown", 900, 960);
    await zeiger(brett, "pointerup", 900, 960);
    await speichere();
    expect(gesendet().teile.slice(-2)).toEqual([
      expect.objectContaining({ art: "raum", name: "Raum 1", x: 1950, y: 100, breite: 300, laenge: 310 }),
      expect.objectContaining({ art: "tor", name: "Tor 1", y: 985, breite: 400, laenge: 30 }),
    ]);
  });

  it("ein Tor bekommt einen Namen, eine Tür dreht sich in ihrer Wand", async () => {
    const brett = await oeffne();
    await clickElement(queryPortal("[data-werkzeug='tor']"));
    await zeiger(brett, "pointerdown", 900, 960);
    await zeiger(brett, "pointerup", 900, 960);
    await fillElement(queryPortal<HTMLInputElement>("#hp-name"), "Ausfahrt Nord");
    expect(queryPortal("[data-rolle='plan-editor'] [data-teil='tor']").textContent).toBe("Ausfahrt Nord");
    const tuer = imEditor("d1");
    await zeiger(tuer, "pointerdown", 250, 100);
    await zeiger(tuer, "pointerup", 250, 100);
    await clickElement(knopf("Drehen"));
    await clickElement(knopf("Drehen"));
    expect(tuer.querySelector("[data-seite]")!.getAttribute("data-seite")).toBe("n");
    await speichere();
    expect(gesendet().teile.find((t) => t.art === "tor")).toMatchObject({ name: "Ausfahrt Nord" });
    expect(gesendet().teile.find((t) => t.id === "d1")).toMatchObject({ x: 200, y: 85, breite: 100, laenge: 30, drehung: 2 });
  });

  it("die Startvorlage legt eine Halle mit Plätzen und Toren an", async () => {
    await seite([]);
    expect(document.body.textContent).toContain("Für Uelzen gibt es noch keinen Grundriss.");
    await clickElement(knopf("Grundriss anlegen"));
    await clickElement(knopf("Übernehmen"));
    await speichere();
    expect(gesendet()).toMatchObject({ stand: 0, name: "Halle 1" });
    expect(gesendet().teile.map((t) => t.art).sort().join()).toBe("halle,platz,platz,platz,platz,tor,tor,tor,tor");
  });

  it("löschen schickt den Plan ohne Teile", async () => {
    await oeffne();
    await clickElement(knopf("Halle löschen"));
    await clickElement(knopf("Löschen"));
    await vi.waitFor(() => expect(aktion.hallenplanSpeichernAction).toHaveBeenCalled());
    expect(gesendet().teile).toEqual([]);
  });

  it("Tippen in einem Feld ist ein Schritt, ein anderes Feld der nächste", () => {
    const stand = (name: string) => ({ teile: [], name });
    let v = beginnVerlauf(stand("a"));
    for (const [n, k] of [["ab", "x"], ["abc", "x"], ["d", "y"]] as const) v = verlauf(v, { was: "setze", stand: stand(n), schluessel: k });
    expect(v.vorher.map((x) => x.name)).toEqual(["a", "abc"]);
    v = verlauf(verlauf(v, { was: "zurueck" }), { was: "zurueck" });
    expect([v.jetzt.name, v.nachher.length]).toEqual(["a", 2]);
  });
});
