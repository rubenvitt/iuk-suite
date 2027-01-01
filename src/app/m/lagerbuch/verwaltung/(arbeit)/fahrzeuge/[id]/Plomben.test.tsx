// @vitest-environment jsdom

import { act, useState } from "react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { clickElement, mount, query, queryPortal, unmount } from "@/app/m/qr/_lib/test-dom";
import { PlombeAktionen, PlombeDialog, type PlombeVerwaltungZeile } from "./Plomben";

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
  { id: "pl-1", bezeichnung: "Ampularium", fachLabel: null, aktiv: true },
  { id: "pl-2", bezeichnung: "Ampullarium", fachLabel: "Ampullarium", aktiv: true },
  { id: "pl-3", bezeichnung: "Alter Koffer", fachLabel: "Koffer", aktiv: false },
];
const FAECHER = ["Ampullarium", "Koffer"];

/** Steht für das Fach, in dem die Plomben auf dem Blatt liegen (`_ui/fachblatt/FachInhalt.tsx`). */
function Fach({ fach }: { fach?: string }) {
  const [neu, setNeu] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setNeu(true)}>Plombe anlegen</button>
      {ZEILEN.map((z) => <div key={z.id} data-row-key={z.id}><PlombeAktionen lagerortId="fz-1" zeile={z} faecher={FAECHER} /></div>)}
      {neu ? <PlombeDialog lagerortId="fz-1" faecher={FAECHER} fach={fach} onSchliessen={() => setNeu(false)} /> : null}
    </>
  );
}
const editor = (fach?: string) => <Fach fach={fach} />;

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

describe("Plomben (IDA-429)", () => {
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

  it("legt ohne Fach an", async () => {
    await mount(editor());
    const knopf = Array.from(document.querySelectorAll<HTMLButtonElement>("button"))
      .find((b) => (b.textContent ?? "").includes("Plombe anlegen"));
    await clickElement(knopf!);
    await warteAuf(() => document.body.querySelector(".ant-modal form") !== null, "Anlegen-Dialog");
    await portalFuellen("Behälter", " Notfallrucksack ");
    await portalAbsenden();
    await warteAuf(() => mocks.plombeAnlegen.mock.calls.length === 1, "Anlegen");
    expect(mocks.plombeAnlegen).toHaveBeenCalledWith({ lagerortId: "fz-1", bezeichnung: "Notfallrucksack", fachLabel: null });
  });

  it("legt in dem Fach an, in dem man steht, ohne danach zu fragen", async () => {
    await mount(editor("Koffer"));
    await clickElement(query("button"));
    await warteAuf(() => document.body.querySelector(".ant-modal form") !== null, "Anlegen-Dialog");
    expect(document.body.querySelector(".ant-modal [aria-label='Fach']")).toBeNull();
    await portalFuellen("Behälter", "Medizinkoffer");
    await portalAbsenden();
    await warteAuf(() => mocks.plombeAnlegen.mock.calls.length === 1, "Anlegen");
    expect(mocks.plombeAnlegen).toHaveBeenCalledWith({ lagerortId: "fz-1", bezeichnung: "Medizinkoffer", fachLabel: "Koffer" });
  });

  it("legt ohne Namen nichts an", async () => {
    await mount(editor());
    const knopf = Array.from(document.querySelectorAll<HTMLButtonElement>("button"))
      .find((b) => (b.textContent ?? "").includes("Plombe anlegen"));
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
