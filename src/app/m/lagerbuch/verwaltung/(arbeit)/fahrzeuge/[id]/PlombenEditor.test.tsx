// @vitest-environment jsdom

import { act } from "react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { clickElement, mount, query, queryAll, queryPortal, unmount } from "@/app/m/qr/_lib/test-dom";
import { PlombenEditor, type PlombeVerwaltungZeile } from "./PlombenEditor";

const mocks = vi.hoisted(() => ({
  plombeAnlegen: vi.fn(),
  plombeAendern: vi.fn(),
  plombeLoeschen: vi.fn(),
  pruefePlombeLoeschbar: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("../../../../_actions/plomben", () => ({
  plombeAnlegen: (...args: unknown[]) => mocks.plombeAnlegen(...args),
  plombeAendern: (...args: unknown[]) => mocks.plombeAendern(...args),
  plombeLoeschen: (...args: unknown[]) => mocks.plombeLoeschen(...args),
  pruefePlombeLoeschbar: (...args: unknown[]) => mocks.pruefePlombeLoeschbar(...args),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mocks.refresh }),
}));

const ZEILEN: PlombeVerwaltungZeile[] = [
  { id: "pl-1", bezeichnung: "Ampularium", fachLabel: null, aktiv: true, gesetzt: null },
  { id: "pl-2", bezeichnung: "Ampullarium", fachLabel: "Ampullarium", aktiv: true, gesetzt: "4711 · gesetzt 28.11.2026, 18:00" },
  { id: "pl-3", bezeichnung: "Alter Koffer", fachLabel: "Koffer", aktiv: false, gesetzt: null },
];
const FAECHER = ["Ampullarium", "Koffer"];

const editor = () => <PlombenEditor lagerortId="fz-1" plomben={ZEILEN} faecher={FAECHER} />;

const getComputedStyleOhnePseudo = window.getComputedStyle.bind(window);
beforeAll(() => {
  vi.spyOn(window, "getComputedStyle").mockImplementation((element) => getComputedStyleOhnePseudo(element));
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.plombeAnlegen.mockResolvedValue({ ok: true, wert: { id: "neu" } });
  mocks.plombeAendern.mockResolvedValue({ ok: true });
  mocks.plombeLoeschen.mockResolvedValue({ ok: true });
  mocks.pruefePlombeLoeschbar.mockResolvedValue({ ok: true, wert: { loeschbar: true } });
});

afterEach(async () => {
  await unmount();
});

afterAll(() => vi.restoreAllMocks());

async function warte(): Promise<void> {
  await act(async () => {
    await new Promise((fertig) => setTimeout(fertig, 0));
  });
}

async function warteAuf(pruefen: () => boolean, beschreibung: string): Promise<void> {
  for (let versuch = 0; versuch < 30; versuch += 1) {
    if (pruefen()) return;
    await warte();
  }
  throw new Error(`Nicht rechtzeitig sichtbar: ${beschreibung}`);
}

function offeneEintraege(): HTMLElement[] {
  return Array.from(document.body.querySelectorAll<HTMLElement>(
    ".ant-dropdown:not(.ant-dropdown-hidden) [role='menuitem']",
  ));
}

async function menueOeffnen(zeile: Element): Promise<string[]> {
  const knopf = zeile.querySelector<HTMLButtonElement>("button[aria-label^='Aktionen für']");
  if (!knopf) throw new Error("Kein Aktionsmenü in der Zeile");
  await clickElement(knopf);
  await warteAuf(() => offeneEintraege().length > 0, "Aktionsmenü");
  return offeneEintraege().map((eintrag) => eintrag.textContent ?? "");
}

async function aktionWaehlen(rowKey: string, text: string): Promise<void> {
  await menueOeffnen(query(`[data-row-key="${rowKey}"]`));
  const eintrag = offeneEintraege().find((e) => e.textContent === text);
  if (!eintrag) throw new Error(`Menüeintrag fehlt: ${text}`);
  await clickElement(eintrag);
  await warte();
}

async function portalFuellen(ariaLabel: string, wert: string): Promise<void> {
  const input = queryPortal<HTMLInputElement>(`.ant-modal input[aria-label='${ariaLabel}']`);
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")?.set;
  if (!setter) throw new Error(`Kein value-Setter für ${ariaLabel}`);
  await act(async () => {
    setter.call(input, wert);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function portalAbsenden(): Promise<void> {
  const form = queryPortal<HTMLFormElement>(".ant-modal form");
  await act(async () => {
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
  await warte();
}

describe("PlombenEditor (IDA-429)", () => {
  it("zeigt je Plombe eine Zeile mit genau einem Status und dem Fach als Text", async () => {
    await mount(editor());
    const zeilen = queryAll('[data-rolle="breitansicht"] [data-row-key]').map((z) => z.getAttribute("data-row-key"));
    expect(zeilen).toEqual(["pl-1", "pl-2", "pl-3"]);

    const ohneFach = query('[data-row-key="pl-1"]').textContent ?? "";
    expect(ohneFach).toContain("nicht gesetzt");
    expect(ohneFach).toContain("kein Fach");
    expect(query('[data-row-key="pl-2"]').textContent).toContain("4711 · gesetzt");
    expect(query('[data-row-key="pl-3"]').textContent).toContain("stillgelegt");
    // Keine offenen Auswahlfelder und Schalter mehr in der Liste.
    expect(queryAll('[data-rolle="breitansicht"] .ant-select, [data-rolle="breitansicht"] .ant-switch')).toEqual([]);
  });

  it("trägt Bearbeiten, Status und Löschen im Aktionsmenü", async () => {
    await mount(editor());
    expect(await menueOeffnen(query('[data-row-key="pl-1"]'))).toEqual(["Bearbeiten", "Stilllegen", "Löschen"]);
    await unmount();
    await mount(editor());
    expect(await menueOeffnen(query('[data-row-key="pl-3"]'))).toContain("Wieder aufnehmen");
  });

  it("benennt um, ohne das Fach mitzuschicken", async () => {
    await mount(editor());
    await aktionWaehlen("pl-1", "Bearbeiten");
    await warteAuf(() => (document.body.textContent ?? "").includes("Plombe bearbeiten"), "Bearbeiten-Dialog");
    await portalFuellen("Behälter", "Ampullarium");
    await portalAbsenden();
    await warteAuf(() => mocks.plombeAendern.mock.calls.length === 1, "Speichern");
    expect(mocks.plombeAendern).toHaveBeenCalledWith({ id: "pl-1", lagerortId: "fz-1", bezeichnung: "Ampullarium" });
    await warteAuf(() => mocks.refresh.mock.calls.length === 1, "Neuladen");
  });

  it("legt über den Knopf über der Liste an", async () => {
    await mount(editor());
    const knopf = Array.from(document.querySelectorAll<HTMLButtonElement>("button"))
      .find((b) => (b.textContent ?? "").includes("Plombe hinzufügen"));
    await clickElement(knopf!);
    await warteAuf(() => document.body.querySelector(".ant-modal form") !== null, "Anlegen-Dialog");
    await portalFuellen("Behälter", " Notfallrucksack ");
    await portalAbsenden();
    await warteAuf(() => mocks.plombeAnlegen.mock.calls.length === 1, "Anlegen");
    expect(mocks.plombeAnlegen).toHaveBeenCalledWith({ lagerortId: "fz-1", bezeichnung: "Notfallrucksack", fachLabel: null });
  });

  it("legt ohne Namen nichts an", async () => {
    await mount(editor());
    const knopf = Array.from(document.querySelectorAll<HTMLButtonElement>("button"))
      .find((b) => (b.textContent ?? "").includes("Plombe hinzufügen"));
    await clickElement(knopf!);
    await warteAuf(() => document.body.querySelector(".ant-modal form") !== null, "Anlegen-Dialog");
    await portalAbsenden();
    await warte();
    expect(mocks.plombeAnlegen).not.toHaveBeenCalled();
  });

  it("prüft vor dem Löschen und löscht nach abgetipptem Namen", async () => {
    await mount(editor());
    await aktionWaehlen("pl-1", "Löschen");
    await warteAuf(() => document.body.querySelector(".ant-modal [data-rolle='loeschen']") !== null, "Löschdialog");
    expect(mocks.pruefePlombeLoeschbar).toHaveBeenCalledWith({ id: "pl-1", lagerortId: "fz-1" });
    await portalFuellen("Namen zur Bestätigung eingeben", "Ampularium");
    await clickElement(queryPortal<HTMLButtonElement>(".ant-modal [data-rolle='loeschen']"));
    await warteAuf(() => mocks.plombeLoeschen.mock.calls.length === 1, "Löschaufruf");
    expect(mocks.plombeLoeschen).toHaveBeenCalledWith({ id: "pl-1", lagerortId: "fz-1" });
    await warteAuf(() => mocks.refresh.mock.calls.length === 1, "Neuladen nach Löschen");
  });

  it("nennt den Grund und bietet Stilllegen, wenn ein Check die Plombe kennt", async () => {
    mocks.pruefePlombeLoeschbar.mockResolvedValueOnce({
      ok: true,
      wert: { loeschbar: false, grund: "Noch mit 1 Check verknüpft — Löschen würde den Nachweis zerstören.", kannDeaktivieren: true },
    });
    await mount(editor());
    await aktionWaehlen("pl-2", "Löschen");
    await warteAuf(() => (document.body.textContent ?? "").includes("Noch mit 1 Check verknüpft"), "Grund");
    expect(document.body.querySelector(".ant-modal [data-rolle='loeschen']")).toBeNull();
    expect(document.body.textContent).toContain("Stilllegen");
  });
});
