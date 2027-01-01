// @vitest-environment jsdom
import { App } from "antd";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ladeEntwurf, vergissFluechtig } from "@/core/entwurf/ablage";
import { fillElement, mount, queryPortal, unmount, clickElement } from "@/app/m/qr/_lib/test-dom";

const speichern = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("../_actions/verwaltung", () => ({
  geraetAnlegenAction: (...a: unknown[]) => speichern(...a),
}));

import { GeraetAnlegen, NEU_ENTWURF } from "./GeraetAnlegen";
import { GeraetFormular, type GeraetWerte } from "./GeraetFormular";

/**
 * IDA-358 — Verwaltungsdialoge der Wartung: was im Dialog getippt ist, übersteht Abbrechen und Neuladen und steht
 * beim nächsten Öffnen wieder da; nach bestätigtem Speichern ist der Entwurf weg.
 */
const START: GeraetWerte = {
  gruppeId: "g1", artId: "a1", name: "", hersteller: "", typ: "", seriennr: "", hiorgId: "", ortArt: "lager", ort: "", fahrzeugId: null, fach: "", stunden: null, hinweise: "", pruefanleitung: "",
};

beforeEach(() => {
  localStorage.clear();
  vergissFluechtig();
  speichern.mockReset();
});
afterEach(async () => { await unmount(); });

const formular = () => mount(
  <App>
    <GeraetFormular
      adresse="wartung.localtest.me" entwurfSchluessel="wartung:geraet:g1" offen titel="Gerät bearbeiten" start={START} gruppen={[{ id: "g1", name: "IuK" }]}
      arten={[{ id: "a1", name: "Stromerzeuger", einzahl: "Stromerzeuger", ikone: "engine" }]} orte={{ lager: [], fahrzeug: [] }} fahrzeuge={[]} laeuft={false} feldFehler={{}} onFeld={() => {}}
      onAbbrechen={() => {}} onSpeichern={() => {}}
    />
  </App>,
);

describe("GeraetFormular (Modus 2)", () => {
  it("stellt die Eingaben beim nächsten Öffnen wieder her", async () => {
    await formular();
    await fillElement(queryPortal<HTMLInputElement>("#gw-name"), "Stromerzeuger 5 kVA");
    await unmount();
    await formular();
    expect(queryPortal<HTMLInputElement>("#gw-name").value).toBe("Stromerzeuger 5 kVA");
    expect(queryPortal("[data-rolle='entwurf-hinweis']").textContent).toContain("Eingaben wiederhergestellt.");
  });
});

describe("Gerät anlegen (Modus 2)", () => {
  const ansicht = () => mount(
    <App>
      <GeraetAnlegen gruppen={[{ id: "g1", name: "IuK" }]} gewaehlt={null} arten={[]} orte={{ lager: ["Lager 1"], fahrzeug: [] }} fahrzeuge={[]} onSchliessen={() => {}} />
    </App>,
  );
  const knopf = (text: string) => Array.from(document.querySelectorAll<HTMLElement>("button")).find((b) => b.textContent?.includes(text))!;

  it("bloßes Öffnen legt keinen Entwurf an; Eingaben kommen nach dem Neuladen wieder; Anlegen räumt ihn", async () => {
    await ansicht();
    expect(ladeEntwurf(NEU_ENTWURF)).toBeNull();
    await fillElement(queryPortal<HTMLInputElement>("#gw-name"), "Drucker 1");
    await clickElement(knopf("Drucker"));
    await clickElement(knopf("Lager 1"));
    await fillElement(queryPortal<HTMLInputElement>("[aria-label='HiOrg-ID']"), "123K12345");
    await unmount();

    await ansicht();
    expect(queryPortal<HTMLInputElement>("#gw-name").value).toBe("Drucker 1");
    speichern.mockResolvedValue({ ok: true, id: "neu" });
    await clickElement(knopf("Anlegen"));
    expect(speichern).toHaveBeenCalledWith(expect.objectContaining({ name: "Drucker 1", artId: null, vorlage: "drucker", ortArt: "lager", ort: "Lager 1", hiorgId: "123K12345" }));
    expect(ladeEntwurf(NEU_ENTWURF)).toBeNull();
  });

  it("„Anlegen“ bleibt aktiv und nennt am Feld, was fehlt", async () => {
    await ansicht();
    await clickElement(knopf("Anlegen"));
    const meldungen = () => Array.from(document.querySelectorAll("[role='alert']")).map((x) => x.textContent);
    expect(meldungen()).toEqual(["Name fehlt.", "Wartungsplan oder Vorlage wählen.", "Ort fehlt."]);
    expect(speichern).not.toHaveBeenCalled();
    await fillElement(queryPortal<HTMLInputElement>("#gw-name"), "PC");
    expect(meldungen()).toEqual(["Wartungsplan oder Vorlage wählen.", "Ort fehlt."]);
  });
});
