// @vitest-environment jsdom

import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clickElement, mount, query, queryPortal, unmount } from "@/app/m/qr/_lib/test-dom";
import { Dienst } from "./Dienst";

/** IDA-538 — außer Dienst stellen ist ein Tipp mit Rückweg, Löschen fragt nach dem Namen. */
const mocks = vi.hoisted(() => ({
  fahrzeug: vi.fn(), geraet: vi.fn(), bz: vi.fn(), flasche: vi.fn(),
  pruefen: vi.fn(), loeschen: vi.fn(), deaktivieren: vi.fn(), push: vi.fn(), refresh: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push, refresh: mocks.refresh }) }));
vi.mock("../_actions/fahrzeuge", () => ({ setFahrzeugAktiv: (...a: unknown[]) => mocks.fahrzeug(...a) }));
vi.mock("../_actions/geraete", () => ({ setGeraetAktiv: (...a: unknown[]) => mocks.geraet(...a) }));
vi.mock("../_actions/bz", () => ({ setGeraetAktiv: (...a: unknown[]) => mocks.bz(...a) }));
vi.mock("../_actions/sauerstoff", () => ({ setFlascheAktiv: (...a: unknown[]) => mocks.flasche(...a) }));
vi.mock("../_actions/loeschen", () => ({
  pruefeLoeschbar: (...a: unknown[]) => mocks.pruefen(...a),
  loescheElement: (...a: unknown[]) => mocks.loeschen(...a),
  deaktiviereElement: (...a: unknown[]) => mocks.deaktivieren(...a),
}));

const echt = window.getComputedStyle.bind(window);
const warte = () => act(async () => { await new Promise((fertig) => setTimeout(fertig, 0)); });
const text = () => document.body.textContent ?? "";

async function punkt(wort: string): Promise<void> {
  await clickElement(query("button[aria-label='Weitere Aktionen']"));
  await warte();
  const eintrag = Array.from(document.body.querySelectorAll<HTMLElement>("[role='menuitem']")).find((e) => e.textContent === wort);
  if (!eintrag) throw new Error(`Menüpunkt fehlt: ${wort}`);
  await clickElement(eintrag);
  await warte();
  await warte();
}

async function nameTippen(wert: string): Promise<void> {
  const feld = queryPortal<HTMLInputElement>("[aria-label='Namen zur Bestätigung eingeben']");
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(feld), "value")!.set!.call(feld, wert);
    feld.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(window, "getComputedStyle").mockImplementation((e) => echt(e));
  for (const m of [mocks.fahrzeug, mocks.geraet, mocks.bz, mocks.flasche, mocks.loeschen, mocks.deaktivieren]) m.mockResolvedValue({ ok: true });
  mocks.pruefen.mockResolvedValue({ ok: true, wert: { loeschbar: true } });
});
afterEach(async () => { await unmount(); vi.restoreAllMocks(); });

const FEHLSCHLAG: [string, () => Promise<unknown>][] = [
  ["ok:false", async () => ({ ok: false, fehler: "interner Text" })],
  ["Reject", async () => { throw new Error("Framework-Text"); }],
];

describe("Dienst — außer Dienst stellen", () => {
  it.each([
    ["lagerort", mocks.fahrzeug], ["geraet", mocks.geraet], ["bzGeraet", mocks.bz], ["o2Flasche", mocks.flasche],
  ] as const)("ruft für %s die eigene Action und nimmt es wieder zurück", async (art, setzen) => {
    await mount(<Dienst art={art} id="x1" name="RTW 1" aktiv />);
    await punkt("Außer Dienst stellen");
    expect(setzen).toHaveBeenCalledWith({ id: "x1", aktiv: false });
    expect(text()).toContain("RTW 1 ist außer Dienst");
    expect(mocks.refresh).toHaveBeenCalledTimes(1);

    await clickElement(Array.from(document.body.querySelectorAll("button")).find((b) => b.textContent === "Rückgängig")!);
    await warte();
    expect(setzen).toHaveBeenLastCalledWith({ id: "x1", aktiv: true });
  });

  it("bietet einer stillgelegten Einheit den Weg zurück", async () => {
    await mount(<Dienst art="lagerort" id="x1" name="RTW 1" aktiv={false} />);
    await punkt("Wieder in Dienst stellen");
    expect(mocks.fahrzeug).toHaveBeenCalledWith({ id: "x1", aktiv: true });
  });

  it("zeigt den Satz der Action und frischt dann nichts auf", async () => {
    mocks.fahrzeug.mockResolvedValueOnce({ ok: false, fehler: "Diese Einheit gibt es nicht mehr. Lade die Seite neu." });
    await mount(<Dienst art="lagerort" id="x1" name="RTW 1" aktiv />);
    await punkt("Außer Dienst stellen");
    expect(text()).toContain("Diese Einheit gibt es nicht mehr.");
    expect(mocks.refresh).not.toHaveBeenCalled();
  });
});

describe("Dienst — löschen", () => {
  it("nennt die Art, die der Aufrufer kennt", async () => {
    await mount(<Dienst art="lagerort" id="x1" name="Sanitätstasche 1" aktiv nomen="Tasche" />);
    await punkt("Löschen");
    expect(queryPortal(".ant-modal-title").textContent).toBe("Tasche löschen");
  });

  it.each(FEHLSCHLAG)("hält den Dialog bei %s offen und geht erst bei Erfolg zur Liste", async (_fall, antwort) => {
    mocks.loeschen.mockImplementationOnce(antwort);
    await mount(<Dienst art="lagerort" id="x1" name="RTW 1" aktiv nomen="Tasche" liste="/verwaltung/taschen" />);
    await punkt("Löschen");
    await nameTippen("RTW 1");
    await clickElement(queryPortal("button[data-rolle='loeschen']"));
    await warte();
    expect(mocks.loeschen).toHaveBeenCalledWith("lagerort", "x1");
    expect(text()).toContain("Das Löschen hat nicht geklappt.");
    expect(text()).not.toContain("Framework-Text");
    expect(mocks.push).not.toHaveBeenCalled();

    await clickElement(queryPortal("button[data-rolle='loeschen']"));
    await warte();
    expect(mocks.push).toHaveBeenCalledWith("/verwaltung/taschen");
  });

  it.each(FEHLSCHLAG)("bietet Verknüpftem das Stilllegen an und bleibt bei %s offen", async (_fall, antwort) => {
    mocks.pruefen.mockResolvedValueOnce({ ok: true, wert: { loeschbar: false, grund: "Noch verknüpft", kannDeaktivieren: true } });
    mocks.deaktivieren.mockImplementationOnce(antwort);
    await mount(<Dienst art="geraet" id="g1" name="Pulsoxy" aktiv />);
    await punkt("Löschen");
    await clickElement(queryPortal("button[data-rolle='deaktivieren']"));
    await warte();
    expect(mocks.deaktivieren).toHaveBeenCalledWith("geraet", "g1");
    expect(mocks.push).not.toHaveBeenCalled();
    expect(text()).not.toContain("Framework-Text");

    await clickElement(queryPortal("button[data-rolle='deaktivieren']"));
    await warte();
    expect(mocks.push).toHaveBeenCalledWith("/verwaltung/geraete");
  });

  it.each(FEHLSCHLAG)("sagt bei %s der Prüfung, dass sie nicht möglich war", async (_fall, antwort) => {
    mocks.pruefen.mockImplementationOnce(antwort);
    await mount(<Dienst art="lagerort" id="x1" name="RTW 1" aktiv />);
    await punkt("Löschen");
    expect(text()).toContain("Ob sich das löschen lässt, konnte nicht geprüft werden. Versuch es bitte noch einmal.");
    expect(document.body.querySelector("button[data-rolle='deaktivieren']")).toBeNull();
  });
});
