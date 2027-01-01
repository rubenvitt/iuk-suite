// @vitest-environment jsdom

import { act } from "react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { clickElement, mount, queryPortal, unmount } from "@/app/m/qr/_lib/test-dom";
import { vergissFluechtig } from "@/core/entwurf/ablage";
import { NeuFahrzeug } from "./NeuFahrzeug";

const mocks = vi.hoisted(() => ({ createFahrzeug: vi.fn(), zuweisen: vi.fn(), push: vi.fn() }));

vi.mock("../../../_actions/fahrzeuge", () => ({
  createFahrzeug: (...args: unknown[]) => mocks.createFahrzeug(...args),
}));
vi.mock("../../../_actions/templates", () => ({
  fahrzeugTemplateZuweisen: (...args: unknown[]) => mocks.zuweisen(...args),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push }) }));

const getComputedStyleOhnePseudo = window.getComputedStyle.bind(window);

beforeAll(() => {
  vi.spyOn(window, "getComputedStyle").mockImplementation((element) =>
    getComputedStyleOhnePseudo(element),
  );
});

beforeEach(() => {
  // IDA-358: der Anlegen-Dialog legt seinen Entwurf ab und oeffnet sich damit
  // im naechsten Test von selbst.
  localStorage.clear();
  vergissFluechtig();
  vi.clearAllMocks();
  mocks.createFahrzeug.mockResolvedValue({ ok: true, wert: { id: "fahrzeug-neu" } });
  mocks.zuweisen.mockResolvedValue({ ok: true });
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

function knopfMitText(text: string): HTMLButtonElement {
  const treffer = Array.from(document.querySelectorAll<HTMLButtonElement>("button"))
    .find((button) => (button.textContent ?? "").includes(text));
  if (!treffer) throw new Error(`Knopf nicht gefunden: ${text}`);
  return treffer;
}

async function modalOeffnen(): Promise<void> {
  await clickElement(knopfMitText("Neue"));
  await warteAuf(
    () => document.body.querySelector("[role='dialog']") !== null,
    "Einheiten-Modal",
  );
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

describe("NeuFahrzeug", () => {
  it("IDA-258: mit Stammfahrzeugen fragt „Neues Fahrzeug“ nur, welches; eine Tasche behält die freien Felder", async () => {
    const stamm = [{ id: "s1", name: "RTW 11-83-1", kennzeichen: "UE-RK 831" }];
    await mount(<NeuFahrzeug artVorgabe="fahrzeug" stammAuswahl={stamm} />);
    await modalOeffnen();
    expect(document.body.querySelector(".ant-modal [role='group'][aria-label='Fahrzeug aus der Fahrzeugverwaltung']")).not.toBeNull();
    expect(document.body.querySelector(".ant-modal input[aria-label='Name']")).toBeNull();
    await unmount();

    await mount(<NeuFahrzeug artVorgabe="tasche" stammAuswahl={stamm} />);
    await modalOeffnen();
    expect(document.body.querySelector(".ant-modal input[aria-label='Name']")).not.toBeNull();
    expect(document.body.querySelector(".ant-modal [role='group'][aria-label='Fahrzeug aus der Fahrzeugverwaltung']")).toBeNull();
  });

  it("nimmt die Art von der Seite und belädt auf Wunsch gleich wie eine Vorlage", async () => {
    await mount(<NeuFahrzeug artVorgabe="tasche" vorlagen={[{ id: "v1", name: "San-Tasche" }]} />);
    await modalOeffnen();
    await portalFuellen("Name", "Tasche 7");
    await clickElement(knopfMitText("San-Tasche"));
    await portalAbsenden();
    expect(mocks.createFahrzeug).toHaveBeenCalledWith(expect.objectContaining({ name: "Tasche 7", einheitenart: "tasche" }));
    await warteAuf(() => mocks.push.mock.calls.length === 1, "Sprung auf das neue Blatt");
    expect(mocks.zuweisen).toHaveBeenCalledWith({ fahrzeugId: "fahrzeug-neu", templateId: "v1" });
  });

  it("bindet beide Felder direkt, sendet den exakten Payload und schließt nur bei Erfolg", async () => {
    await mount(<NeuFahrzeug artVorgabe="fahrzeug" />);
    await modalOeffnen();
    expect(queryPortal(".ant-form-item-control-input-content > input[aria-label='Name']"))
      .toBeTruthy();
    expect(queryPortal(".ant-form-item-control-input-content > input[aria-label='Kennung']"))
      .toBeTruthy();
    await portalFuellen("Name", " RTW Neu ");
    await portalFuellen("Kennung", " UE-RK 130 ");
    await portalAbsenden();

    // Ungetrimmt: das macht die Action, nicht der Dialog (DRK-309).
    expect(mocks.createFahrzeug).toHaveBeenCalledWith({
      name: " RTW Neu ",
      kennung: " UE-RK 130 ",
      einheitenart: "fahrzeug",
    });
    await warteAuf(
      () => document.body.querySelector("[role='dialog']") === null,
      "geschlossenes Fahrzeug-Modal",
    );
    expect(mocks.zuweisen).not.toHaveBeenCalled();
    expect(mocks.push).toHaveBeenCalledWith("/verwaltung/fahrzeuge/fahrzeug-neu");
  });

  it("bindet Feldfehler, zeigt den allgemeinen Fehler und behält Modal sowie Werte", async () => {
    mocks.createFahrzeug.mockResolvedValueOnce({
      ok: false,
      fehler: "Der Name fehlt. Diese Kennung gibt es schon.",
      feldFehler: {
        name: "Der Name fehlt.",
        phantom: "Unsichtbar",
      },
    });
    await mount(<NeuFahrzeug artVorgabe="fahrzeug" />);
    await modalOeffnen();
    await portalFuellen("Name", " X ");
    await portalFuellen("Kennung", " ALT ");
    await portalAbsenden();

    await warteAuf(
      () => document.body.querySelector(".ant-form-item-explain-error") !== null,
      "Feldfehler am Namen",
    );
    expect(queryPortal(".ant-form-item-explain-error").textContent)
      .toBe("Der Name fehlt.");
    expect(queryPortal(".ant-modal .ant-alert-warning").textContent)
      .toContain("Der Name fehlt. Diese Kennung gibt es schon.");
    expect(document.body.textContent).not.toContain("Unsichtbar");
    expect(queryPortal<HTMLInputElement>(".ant-modal input[aria-label='Name']").value).toBe(" X ");
    expect(queryPortal<HTMLInputElement>(".ant-modal input[aria-label='Kennung']").value)
      .toBe(" ALT ");
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it.each([
    ["ok:false", async () => ({ ok: false as const, fehler: "Einheit fachlich abgelehnt." })],
    ["Reject", async () => { throw new Error("SQLITE intern und geheim"); }],
  ])("bleibt bei %s offen und zeigt einen festen Warning-Text", async (_fall, antwort) => {
    mocks.createFahrzeug.mockImplementationOnce(antwort);
    await mount(<NeuFahrzeug artVorgabe="fahrzeug" />);
    await modalOeffnen();
    await portalFuellen("Name", "Bleibt");
    await portalAbsenden();

    await warteAuf(
      () => document.body.querySelector(".ant-modal .ant-alert-warning") !== null,
      "allgemeine Einheitenwarnung",
    );
    const text = queryPortal(".ant-modal .ant-alert-warning").textContent ?? "";
    expect(text).toContain(
      _fall === "ok:false" ? "Einheit fachlich abgelehnt." : "Die Einheit konnte nicht angelegt werden. Versuch es bitte noch einmal.",
    );
    expect(text).not.toContain("SQLITE intern und geheim");
    expect(queryPortal<HTMLInputElement>(".ant-modal input[aria-label='Name']").value)
      .toBe("Bleibt");
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("verriegelt zwei Absendeereignisse synchron bis zur Antwort", async () => {
    let fertig!: (wert: { ok: true; wert: { id: string } }) => void;
    mocks.createFahrzeug.mockReturnValueOnce(new Promise((resolve) => { fertig = resolve; }));
    await mount(<NeuFahrzeug artVorgabe="fahrzeug" />);
    await modalOeffnen();
    await portalFuellen("Name", "Einmal");
    const form = queryPortal<HTMLFormElement>(".ant-modal form");
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await warte();

    expect(mocks.createFahrzeug).toHaveBeenCalledTimes(1);
    await act(async () => { fertig({ ok: true, wert: { id: "fahrzeug-neu" } }); });
    await warte();
  });
});
