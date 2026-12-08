// @vitest-environment jsdom
import { act } from "react";
import { App } from "antd";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clickElement, exists, fillElement, mount, query, queryPortal, unmount, click } from "@/app/m/qr/_lib/test-dom";

const oeffnen = vi.hoisted(() => vi.fn());
vi.mock("../../_actions/wahl", () => ({ wahlOeffnen: (...a: unknown[]) => oeffnen(...a) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }));

import { OeffnenDialog } from "./OeffnenDialog";

/** Bis der Schlüssel erzeugt ist (WebCrypto, asynchron) und der Dialog steht. */
async function warteAufDialog() {
  for (let i = 0; i < 50 && !document.querySelector("[data-rolle='auszaehlschluessel']"); i++) {
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
  }
}

const bestaetigen = () => queryPortal<HTMLButtonElement>("[data-rolle='wahl-oeffnen-bestaetigen']");
const haekchen = () => queryPortal<HTMLInputElement>("[data-rolle='gesichert'] input");
const knopf = (text: string) =>
  [...document.querySelectorAll<HTMLButtonElement>(".ant-modal button")].find((b) => b.textContent?.includes(text))!;

/** „Als Datei sichern“: fängt den Dateinamen ab, den der Download-Anker trägt. */
function fangeDownloads(): string[] {
  const namen: string[] = [];
  URL.createObjectURL = vi.fn(() => "blob:schluessel");
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    namen.push(this.download);
  });
  return namen;
}

async function sichereAlsDatei() {
  await clickElement(knopf("Als Datei sichern"));
}

beforeEach(() => { oeffnen.mockReset(); });
afterEach(async () => { await unmount(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("OeffnenDialog", () => {
  it("„Wahl öffnen“ bleibt aus, bis das Häkchen „gesichert“ gesetzt ist", async () => {
    await mount(<App><OeffnenDialog wahlId="w1" titel="Jugendsprecher:in" /></App>);
    await click("[data-rolle='wahl-oeffnen']");
    await warteAufDialog();
    await fillElement(queryPortal<HTMLInputElement>("#oeffnen-anzahl"), "12");
    expect(bestaetigen().disabled).toBe(true);
    expect(queryPortal("[data-rolle='auszaehlschluessel']").textContent).toMatch(/^ABST1\./);
    fangeDownloads();
    await sichereAlsDatei();
    await clickElement(haekchen());
    expect(bestaetigen().disabled).toBe(false);
  });

  it("das Häkchen geht erst nach „Als Datei sichern“; der Dateiname trägt den Fingerabdruck", async () => {
    const namen = fangeDownloads();
    await mount(<App><OeffnenDialog wahlId="w1" titel="Jugendsprecher:in" /></App>);
    await click("[data-rolle='wahl-oeffnen']");
    await warteAufDialog();
    const abdruck = queryPortal("[data-rolle='fingerabdruck']").textContent!;
    expect(abdruck).toMatch(/^[A-Z0-9_-]{6}$/);
    expect(haekchen().disabled).toBe(true);
    await clickElement(haekchen());
    expect(haekchen().checked).toBe(false);
    await sichereAlsDatei();
    expect(namen).toEqual([`auszaehlschluessel-jugendsprecher-in-${abdruck}.txt`]);
    expect(haekchen().disabled).toBe(false);
  });

  it("das Häkchen geht auch nach „Drucken“; der Ausdruck trägt den Fingerabdruck", async () => {
    let gedruckt = "";
    const fenster = { document: { write: (h: string) => { gedruckt += h; }, close: () => {} }, focus: () => {}, print: () => {} };
    vi.spyOn(window, "open").mockReturnValue(fenster as unknown as Window);
    await mount(<App><OeffnenDialog wahlId="w1" titel="Jugendsprecher:in" /></App>);
    await click("[data-rolle='wahl-oeffnen']");
    await warteAufDialog();
    expect(haekchen().disabled).toBe(true);
    await clickElement(knopf("Drucken"));
    expect(gedruckt).toContain(`Fingerabdruck ${queryPortal("[data-rolle='fingerabdruck']").textContent}`);
    expect(haekchen().disabled).toBe(false);
  });

  it("Abbrechen und erneut öffnen: derselbe Schlüssel, derselbe Fingerabdruck, schon gesichert", async () => {
    fangeDownloads();
    await mount(<App><OeffnenDialog wahlId="w1" titel="Jugendsprecher:in" /></App>);
    await click("[data-rolle='wahl-oeffnen']");
    await warteAufDialog();
    const privat = queryPortal("[data-rolle='auszaehlschluessel']").textContent;
    const abdruck = queryPortal("[data-rolle='fingerabdruck']").textContent;
    await sichereAlsDatei();
    await clickElement(knopf("Abbrechen"));
    await click("[data-rolle='wahl-oeffnen']");
    await warteAufDialog();
    expect(queryPortal("[data-rolle='auszaehlschluessel']").textContent).toBe(privat);
    expect(queryPortal("[data-rolle='fingerabdruck']").textContent).toBe(abdruck);
    expect(haekchen().disabled).toBe(false);
  });

  it("eine Zahl außerhalb von 1 bis 500 sagt, warum der Knopf aus ist", async () => {
    await mount(<App><OeffnenDialog wahlId="w1" titel="Jugendsprecher:in" /></App>);
    await click("[data-rolle='wahl-oeffnen']");
    await warteAufDialog();
    expect(queryPortal("[data-rolle='anzahl-hilfe']").textContent).toContain("1 bis 500");
    await fillElement(queryPortal<HTMLInputElement>("#oeffnen-anzahl"), "501");
    expect(queryPortal("[data-rolle='anzahl-hilfe']").textContent).toBe("Gib eine Zahl von 1 bis 500 ein.");
    expect(bestaetigen().disabled).toBe(true);
  });

  it("ohne WebCrypto: bleibender Hinweis statt eines Knopfs, der nichts tut", async () => {
    vi.stubGlobal("crypto", {});
    await mount(<App><OeffnenDialog wahlId="w1" titel="Jugendsprecher:in" /></App>);
    expect(exists("[data-rolle='ohne-krypto']")).toBe(true);
    expect(query("[data-rolle='ohne-krypto']").textContent).toContain("sichere Verbindung");
    expect(query<HTMLButtonElement>("[data-rolle='wahl-oeffnen']").disabled).toBe(true);
  });

  it("schickt nur den öffentlichen Schlüssel und die Zahl — nie den Auszählschlüssel", async () => {
    oeffnen.mockResolvedValue({ ok: true, daten: null });
    await mount(<App><OeffnenDialog wahlId="w1" titel="Jugendsprecher:in" /></App>);
    await click("[data-rolle='wahl-oeffnen']");
    await warteAufDialog();
    await fillElement(queryPortal<HTMLInputElement>("#oeffnen-anzahl"), "12");
    fangeDownloads();
    await sichereAlsDatei();
    await clickElement(haekchen());
    await clickElement(bestaetigen());
    await act(async () => {});
    expect(oeffnen).toHaveBeenCalledTimes(1);
    const argumente = oeffnen.mock.calls[0];
    expect(argumente[0]).toBe("w1");
    expect(argumente[2]).toBe(12);
    expect(typeof argumente[1]).toBe("string");
    expect(argumente.some((a) => typeof a === "string" && a.startsWith("ABST1."))).toBe(false);
    expect(JSON.stringify(argumente)).not.toContain("ABST1.");
  });
});
