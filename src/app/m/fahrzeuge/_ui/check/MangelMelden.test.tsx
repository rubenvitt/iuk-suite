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
  localStorage.clear();
  vergissFluechtig();
  fetchMock.mockReset().mockResolvedValue({ status: 200, json: async () => ({ ok: true }) });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(async () => { await unmount(); vi.unstubAllGlobals(); });

const zeige = (meldelink: string | null = null) => mount(
  <App><MangelMelden kontext={KONTEXT} name="" fahrzeuge={null} meldelink={meldelink} turnstile={null} ausruestung="https://lager.example/helfer/mangel?ort=x" andererOrt={null} zurueck={null} /></App>,
);
const wahl = (punkt: string, wort: string) => clickElement(queryAll(`[data-rolle='mangel'][data-punkt='${punkt}'] [role='radio']`).find((b) => b.textContent === wort)!);

describe("MangelMelden", () => {
  it("ohne Punkt gibt es keinen Knopf, mit zwei nennt er die Zahl", async () => {
    await zeige();
    expect(exists("[data-rolle='weiter']")).toBe(false);
    expect(query("[data-rolle='zu-ausruestung']").getAttribute("href")).toContain("ort=x");
    await click("input[data-punkt='bremslicht']");
    await click("input[data-punkt='blinker']");
    expect(query("[data-rolle='weiter']").textContent).toBe("2 Punkte melden");
    await click("input[data-punkt='blinker']");
    expect(query("[data-rolle='weiter']").textContent).toBe("1 Punkt melden");
  });

  it("fragt nur, was zum Punkt passt: das Bremslicht geht ohne Text, mit angetippten Stellen", async () => {
    await zeige();
    await click("input[data-punkt='bremslicht']");
    await click("[data-rolle='weiter']");
    const knoepfe = queryAll("[data-rolle='mangel'] [role='group'] button");
    expect(knoepfe.map((b) => b.textContent)).toEqual(["Links", "Mitte", "Rechts"]);
    await clickElement(knoepfe[2]);
    await clickElement(queryAll("[data-rolle='mangel'] [role='group'] button")[0]);
    await wahl("bremslicht", "Ja");
    await fill("#melden-name", "Erika Beispiel");
    await click("[data-rolle='senden']");
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const daten = JSON.parse(String((fetchMock.mock.calls[0][1].body as FormData).get("daten")));
    expect(daten.eintraege[0].mangel).toMatchObject({ beschreibung: "Bremslicht defekt", schadensstelle: "Links, Rechts", einschaetzung: "einsatzbereit" });
  });

  it("ein neuer Mangel und eine Ergänzung gehen zusammen an die Route, der Schlüssel des Links reist mit", async () => {
    await zeige("geheim");
    await click("input[data-punkt='bremslicht']");
    await click("input[data-punkt='blinker']");
    await click("[data-rolle='weiter']");
    // Zum Bremslicht ist nichts bekannt: keine Frage nach „Ergänzen“.
    expect(queryAll("[data-punkt='bremslicht'] [role='radio']").map((b) => b.textContent)).toEqual(["Ja", "Unklar", "Nein"]);
    await fill("[data-punkt='bremslicht'] [data-rolle='beschreibung']", "Geht nicht");
    await click("[data-rolle='senden']");
    expect(query("[data-rolle='fehler-fuss']").textContent).toBe("Es fehlt eine Antwort: „Kann das Fahrzeug fahren?“");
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
