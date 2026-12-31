// @vitest-environment jsdom
import { App } from "antd";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { vergissFluechtig } from "@/core/entwurf/ablage";
import { click, clickElement, exists, fill, mount, query, queryAll, unmount } from "@/app/m/qr/_lib/test-dom";

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import type { CheckKontext } from "../../_lib/technik/typen";
import { TechnikCheck } from "./TechnikCheck";

/** IDA-490 — der technische Check am Telefon: Wahl wie im Lagerbuch-Check, Mangel mit Einschätzung, Senden. */
const KONTEXT: CheckKontext = {
  art: "technisch", stammId: "f1", titel: "KTW 11-83-2", kennzeichen: "UE-RK 832", anhaenger: false,
  einsatz: { status: "einsatzbereit", text: null, seit: null }, kmAkte: 50_000,
  vorlage: [{
    schluessel: "beleuchtung", titel: "Beleuchtung",
    punkte: [{ schluessel: "fahrlicht", titel: "Fahrlicht", stufe: false }, { schluessel: "kraftstoff", titel: "Kraftstoff", stufe: true }],
  }],
  bekannt: [],
};

const fetchMock = vi.fn();
beforeEach(() => {
  Element.prototype.scrollIntoView = () => {};
  localStorage.clear();
  vergissFluechtig();
  fetchMock.mockReset().mockResolvedValue({ status: 200, json: async () => ({ ok: true, checkId: "c1" }) });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(async () => { await unmount(); vi.unstubAllGlobals(); });

const zeige = () => mount(<App><TechnikCheck kontext={KONTEXT} name="" fahrzeuge={null} angemeldet={false} /></App>);
const knopf = (punkt: string, wort: string) => {
  const k = queryAll(`[data-punkt='${punkt}'] [role='radio']`).find((b) => b.textContent === wort);
  if (!k) throw new Error(`kein Knopf ${wort} an ${punkt}`);
  return k;
};

describe("TechnikCheck", () => {
  it("Knöpfe als Wahl: die gewählte ist markiert, ein Füllstand steht über dem Ergebnis", async () => {
    await zeige();
    expect(query("[data-rolle='fahrzeug-titel']").textContent).toBe("KTW 11-83-2");
    expect(queryAll("[data-punkt='fahrlicht'] [role='radio']").map((b) => b.textContent))
      .toEqual(["In Ordnung", "Mangel", "Nicht vorhanden", "Nicht geprüft"]);
    await clickElement(knopf("fahrlicht", "In Ordnung"));
    expect(knopf("fahrlicht", "In Ordnung").getAttribute("aria-checked")).toBe("true");
    expect(knopf("fahrlicht", "Mangel").getAttribute("aria-checked")).toBe("false");
    expect(queryAll("[data-punkt='kraftstoff'] [role='radiogroup']").map((g) => g.getAttribute("aria-label")))
      .toEqual(["Kraftstoff: Füllstand", "Kraftstoff: Ergebnis"]);
  });

  it("ohne Kilometerstand sendet nichts und nennt den Fehler", async () => {
    await zeige();
    await click("[data-rolle='abschliessen']");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(query("[data-rolle='fehler-fuss']").textContent).toBeTruthy();
  });

  it("der Name steht als letztes Feld da, ohne ihn gehen Sperre und Check durch (IDA-533)", async () => {
    await zeige();
    expect(queryAll("input[type='text'], textarea").at(-1)!.id).toBe("technik-name");
    await fill("[data-rolle='km']", "50100");
    await clickElement(knopf("fahrlicht", "Mangel"));
    await fill("[data-rolle='beschreibung']", "Abblendlicht links dunkel");
    await clickElement(queryAll("[data-rolle='mangel'] [role='radio']").find((b) => b.textContent === "Nicht einsatzbereit")!);
    await click("[data-rolle='sperren']");
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock.mock.calls[0]![0]).toBe("/technik/sperren");
    expect(JSON.parse((fetchMock.mock.calls[0]![1] as { body: FormData }).body.get("daten") as string)).toMatchObject({ name: "" });
  });

  it("ein neuer Mangel mit Einschätzung geht mit dem Check an die Route", async () => {
    await zeige();
    await fill("#technik-name", "Erika Beispiel");
    await fill("[data-rolle='km']", "50100");
    await clickElement(knopf("fahrlicht", "Mangel"));
    expect(exists("[data-rolle='mangel']")).toBe(true);
    await fill("[data-rolle='beschreibung']", "Abblendlicht links dunkel");
    const einschaetzung = queryAll("[data-rolle='mangel'] [role='radio']").find((b) => b.textContent === "Nicht einsatzbereit")!;
    await clickElement(einschaetzung);
    expect(exists("[data-rolle='sperren']")).toBe(true);
    await clickElement(knopf("kraftstoff", "voll"));
    await clickElement(knopf("kraftstoff", "In Ordnung"));
    await click("[data-rolle='abschliessen']");
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0] as [string, { body: FormData }];
    expect(url).toBe("/technik/senden");
    const daten = JSON.parse(init.body.get("daten") as string);
    expect(daten).toMatchObject({ stammId: "f1", name: "Erika Beispiel", km: 50_100 });
    const licht = daten.punkte.find((p: { punkt: string }) => p.punkt === "fahrlicht");
    expect(licht).toMatchObject({ ergebnis: "mangel" });
    expect(daten.punkte.find((p: { punkt: string }) => p.punkt === "kraftstoff")).toMatchObject({ ergebnis: "ok", stufe: "voll" });
    expect(licht.maengel[0]).toMatchObject({ art: "neu", beschreibung: "Abblendlicht links dunkel", einschaetzung: "nicht_einsatzbereit" });
    await vi.waitFor(() => expect(exists("[data-rolle='check-fertig']")).toBe(true));
  });
});
