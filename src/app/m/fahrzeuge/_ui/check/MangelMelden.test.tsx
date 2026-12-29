// @vitest-environment jsdom
import { App } from "antd";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { vergissFluechtig } from "@/core/entwurf/ablage";
import { click, clickElement, exists, fill, mount, query, queryAll, unmount } from "@/app/m/qr/_lib/test-dom";

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import type { MeldeKontext } from "../../_lib/technik/typen";
import { MangelMelden } from "./MangelMelden";

/** IDA-490, Etappe 3 — Punkte antippen, je Punkt ein Formular, zusammen senden. */
const KONTEXT: MeldeKontext = {
  stammId: "f1", titel: "KTW 11-83-2", kennzeichen: null, einsatz: { status: "einsatzbereit", text: null, seit: null },
  kategorien: [
    { schluessel: "licht", titel: "Beleuchtung", punkte: [{ schluessel: "bremslicht", titel: "Bremslicht" }, { schluessel: "blinker", titel: "Blinker" }] },
  ],
  bekannt: [{
    id: "b1", kurz: "Blinker links aus", status: "offen", kategorie: "licht", punkt: "blinker", punktTitel: "Blinker", beschreibung: "Blinker links aus",
    schadensstelle: null, einschaetzung: "einsatzbereit", gemeldetAm: "2026-12-29T08:00:00.000Z", fotos: 0,
  }],
};
const fetchMock = vi.fn();
beforeEach(() => {
  Element.prototype.scrollIntoView = () => {};
  window.scrollTo = () => {};
  localStorage.clear();
  vergissFluechtig();
  fetchMock.mockReset().mockResolvedValue({ status: 200, json: async () => ({ ok: true }) });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(async () => { await unmount(); vi.unstubAllGlobals(); });

const zeige = (meldelink: string | null = null) => mount(
  <App><MangelMelden kontext={KONTEXT} name="" fahrzeuge={null} meldelink={meldelink} turnstile={null} ausruestung="https://lager.example/helfer/mangel?ort=x" zurueck={null} /></App>,
);
const wahl = (punkt: string, wort: string) => clickElement(queryAll(`[data-rolle='mangel'][data-punkt='${punkt}'] [role='radio']`).find((b) => b.textContent === wort)!);

describe("MangelMelden", () => {
  it("ohne Punkt ist der Knopf aus, mit zwei nennt er die Zahl", async () => {
    await zeige();
    expect(query<HTMLButtonElement>("[data-rolle='weiter']").disabled).toBe(true);
    expect(query("[data-rolle='zu-ausruestung']").getAttribute("href")).toContain("ort=x");
    await click("button[data-punkt='bremslicht']");
    await click("button[data-punkt='blinker']");
    expect(query("[data-rolle='weiter']").textContent).toBe("2 Punkte melden");
    await click("button[data-punkt='blinker']");
    expect(query("[data-rolle='weiter']").textContent).toBe("1 Punkt melden");
  });

  it("ein neuer Mangel und eine Ergänzung gehen zusammen an die Route, der Schlüssel des Links reist mit", async () => {
    await zeige("geheim");
    await click("button[data-punkt='bremslicht']");
    await click("button[data-punkt='blinker']");
    await click("[data-rolle='weiter']");
    // Zum Bremslicht ist nichts bekannt: keine Frage nach „Ergänzen“.
    expect(queryAll("[data-punkt='bremslicht'] [role='radio']").map((b) => b.textContent)).toEqual(["Ja", "Unklar", "Nein"]);
    await fill("[data-punkt='bremslicht'] [data-rolle='beschreibung']", "Geht nicht");
    await click("[data-rolle='senden']");
    expect(query("[data-rolle='fehler-fuss']").textContent).toBe("Wähl, ob das Fahrzeug fahren kann.");
    await wahl("bremslicht", "Unklar");
    await wahl("blinker", "Ergänzen");
    await fill("[data-punkt='blinker'] [data-rolle='beschreibung']", "Rechts auch");
    await fill("#melden-name", "Erika Beispiel");
    expect(fetchMock).not.toHaveBeenCalled();
    await click("[data-rolle='senden']");
    await vi.waitFor(() => expect(exists("[data-rolle='melden-fertig']")).toBe(true));
    const [url, opt] = fetchMock.mock.calls[0];
    expect(url).toBe("/melden/senden?k=geheim");
    const daten = JSON.parse(String((opt.body as FormData).get("daten")));
    expect(daten).toMatchObject({ stammId: "f1", name: "Erika Beispiel" });
    expect(daten.eintraege).toMatchObject([
      { punkt: "bremslicht", mangel: { art: "neu", beschreibung: "Geht nicht", einschaetzung: "unklar" } },
      { punkt: "blinker", mangel: { art: "bekannt", meldungId: "b1", beobachtung: "Rechts auch" } },
    ]);
  });
});
