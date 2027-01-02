// @vitest-environment jsdom
import { act } from "react";
import { App } from "antd";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clickElement, fillElement, mount, query, queryAll, queryPortal, unmount } from "@/app/m/qr/_lib/test-dom";

const aktionen = vi.hoisted(() => ({ einsatzSetzenAction: vi.fn(), meldungBearbeitenAction: vi.fn() }));
vi.mock("../../_actions/technik", () => aktionen);
const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import type { CheckDetail as CheckDetailDTO, EinsatzStand, MeldungDetail as MeldungDetailDTO, MeldungZeile } from "../../_lib/technik/typen";
import { CheckDetail } from "./CheckDetail";
import { EinsatzDialog } from "./EinsatzDialog";
import { MeldungDetail } from "./MeldungDetail";
import { MeldungenListe } from "./MeldungenListe";
import { Fahrzeugtafel } from "../akte/Fahrzeugtafel";
import { ruhigeAkte, volleAkte } from "../akte/fixtures";

beforeEach(() => {
  for (const f of Object.values(aktionen)) f.mockReset().mockResolvedValue({ ok: true });
  router.replace.mockReset();
});
afterEach(async () => { await unmount(); });

const warte = () => act(async () => {});
const dialogKnopf = (text: string) => {
  const b = Array.from(document.body.querySelectorAll<HTMLButtonElement>(".ant-modal button")).find((x) => (x.textContent ?? "").trim() === text);
  if (!b) throw new Error(`Knopf im Dialog nicht gefunden: ${text}`);
  return b;
};
const radio = (text: string) => {
  const r = Array.from(document.body.querySelectorAll<HTMLLabelElement>("label")).find((l) => (l.textContent ?? "").trim() === text)?.querySelector("input");
  if (!r) throw new Error(`Auswahl nicht gefunden: ${text}`);
  return r as HTMLInputElement;
};

describe("EinsatzDialog", () => {
  const zeige = (einsatz: EinsatzStand) => mount(<App><EinsatzDialog fahrzeugId="fz-rtw" fahrzeugName="Rotkreuz Uelzen 11-83-1" einsatz={einsatz} name="Kim Muster" schliessen={() => {}} /></App>);

  it("zeigt das Textfeld nur, wo der Status einen Text trägt, und sendet Status, Text und Namen", async () => {
    await zeige({ status: "einsatzbereit", text: null, seit: null });
    expect(document.querySelector("#fz-einsatz-text")).toBeNull();
    expect(queryPortal<HTMLInputElement>("#fz-einsatz-name").value).toBe("Kim Muster");
    await clickElement(radio("Eingeschränkt"));
    expect(document.querySelector("label[for='fz-einsatz-text']")?.textContent).toBe("Einsatzbereich");
    await fillElement(queryPortal<HTMLTextAreaElement>("#fz-einsatz-text"), "nur Stadtgebiet");
    expect(document.querySelector("#fz-einsatz-bestaetigt")).toBeNull();
    await clickElement(dialogKnopf("Speichern"));
    await warte();
    expect(aktionen.einsatzSetzenAction).toHaveBeenCalledWith("fz-rtw", { status: "eingeschraenkt", text: "nur Stadtgebiet", name: "Kim Muster", bestaetigt: false });
  });

  it("verlangt bei der Freigabe aus „nicht einsatzbereit“ die Bestätigung und zeigt den Fehler am Feld", async () => {
    aktionen.einsatzSetzenAction.mockResolvedValue({ ok: false, fehler: "Bestätige die Freigabe.", feldFehler: { bestaetigt: "Bestätige die Freigabe." } });
    await zeige({ status: "nicht_einsatzbereit", text: "Bremse", seit: "2026-12-29T08:00:00.000Z" });
    expect(document.querySelector("label[for='fz-einsatz-text']")?.textContent).toBe("Begründung");
    expect(document.querySelector("#fz-einsatz-bestaetigt")).toBeNull();
    await clickElement(radio("Einsatzbereit"));
    expect(document.querySelector("#fz-einsatz-bestaetigt")).not.toBeNull();
    await clickElement(dialogKnopf("Speichern"));
    await warte();
    expect(document.body.textContent).toContain("Bestätige die Freigabe.");
    await clickElement(queryPortal<HTMLInputElement>("#fz-einsatz-bestaetigt"));
    aktionen.einsatzSetzenAction.mockResolvedValue({ ok: true });
    await clickElement(dialogKnopf("Speichern"));
    await warte();
    expect(aktionen.einsatzSetzenAction).toHaveBeenLastCalledWith("fz-rtw", { status: "einsatzbereit", text: "Bremse", name: "Kim Muster", bestaetigt: true });
  });
});

const zeile = (teil: Partial<MeldungZeile> = {}): MeldungZeile => ({
  id: "m1", stammId: "fz-rtw", fahrzeug: "RTW 11-83-1", gemeldetAm: "2026-12-28T09:15:00.000Z", herkunft: "technikcheck",
  punktTitel: "Bremslicht", kurz: "Bremslicht links defekt", status: "offen", einschaetzung: "einsatzbereit", zustaendig: null, ...teil,
});

describe("MeldungenListe", () => {
  it("zeigt Fahrzeug, Gemeldet (mit Herkunft), Kurzbeschreibung (mit Prüfpunkt), Status und Zuständig; die Kurzbeschreibung führt zur Meldung", async () => {
    await mount(<App><MeldungenListe zeilen={[zeile(), zeile({ id: "m2", punktTitel: null, kurz: "Spiegel locker", status: "erledigt", zustaendig: "Fuhrpark", herkunft: "direkt" })]} fahrzeuge={[{ value: "fz-rtw", label: "RTW 11-83-1" }]} werte={{ fahrzeug: null, status: null, zeitraum: null }} gefiltert={false} /></App>);
    expect(query("h1").textContent).toBe("Meldungen");
    expect(query('[data-testid="seitenkopf-beschreibung"]').textContent).toBe("1 nicht erledigt");
    const tabelle = query("table");
    expect(Array.from(tabelle.querySelectorAll("th")).map((th) => th.textContent)).toEqual(["Fahrzeug", "Gemeldet", "Kurzbeschreibung", "Status", "Zuständig", ""]);
    const reihen = Array.from(tabelle.querySelectorAll("[data-row-key]"));
    expect(reihen[0]!.textContent).toContain("28.12.2026, 10:15");
    expect(reihen[0]!.textContent).toContain("Technischer Check");
    expect(reihen[1]!.textContent).toContain("freier Eintrag");
    expect(reihen[1]!.textContent).toContain("Fuhrpark");
    expect(reihen[0]!.querySelector("a")?.getAttribute("href")).toBe("/meldungen/m1");
    expect(queryAll('[aria-label="Fahrzeug"], [aria-label="Status"], [aria-label="Zeitraum"]').length).toBeGreaterThanOrEqual(3);
  });
});

const detail = (teil: Partial<MeldungDetailDTO> = {}): MeldungDetailDTO => ({
  ...zeile(), kategorie: "licht", punkt: "bremslicht", beschreibung: "Bremslicht links defekt\nGlühbirne?", schadensstelle: "hinten links",
  notizen: null, massnahme: null, erledigtAm: null, name: "Alex Beispiel", fotos: 0, fahrzeugDa: true, einsatz: { status: "einsatzbereit", text: null, seit: null }, freigabe: null,
  ergaenzungen: [], verknuepfungen: [{ checkId: "c1", art: "neu", checkArt: "technisch", abgeschlossenAm: "2026-12-28T09:15:00.000Z", name: "Alex Beispiel" }],
  verlauf: [{ id: "v1", am: "2026-12-28T09:15:00.000Z", name: "Alex Beispiel", was: "Gemeldet" }],
  ...teil,
});

describe("MeldungDetail", () => {
  it("ohne Namen (IDA-533) bleibt kein leeres „von“ und kein loser Punkt stehen", async () => {
    const m = detail({ name: "", verlauf: [{ id: "v1", am: "2026-12-28T09:15:00.000Z", name: "", was: "Gemeldet" }] });
    await mount(<App><MeldungDetail meldung={{ ...m, verknuepfungen: [{ ...m.verknuepfungen[0]!, name: "" }] }} heute="2026-12-29" /></App>);
    expect(document.body.textContent).not.toMatch(/ von (?!\S)|· *·/);
    expect(queryAll("dd, span").map((x) => x.textContent!).filter((t) => /^ ?· |( ·| von) ?$/.test(t))).toEqual([]);
  });

  it("bietet die Freigabe erst an, wenn der Server sie vorschlägt, und wählt den Status von vorher vor", async () => {
    const gesperrt: EinsatzStand = { status: "nicht_einsatzbereit", text: "Bremse", seit: "2026-12-28T09:15:00.000Z" };
    await mount(<App><MeldungDetail meldung={detail({ einsatz: gesperrt })} heute="2026-12-29" /></App>);
    expect(document.querySelector('[data-karte="freigabe"]')).toBeNull();
    await unmount();
    const freigabe = { status: "eingeschraenkt" as const, text: "nur Stadtgebiet" };
    await mount(<App><MeldungDetail meldung={detail({ status: "erledigt", massnahme: "Belag neu", erledigtAm: "2026-12-29", einsatz: gesperrt, freigabe })} heute="2026-12-29" name="Kim Muster" /></App>);
    await clickElement(query('[data-karte="freigabe"] button'));
    expect(queryPortal<HTMLTextAreaElement>("#fz-einsatz-text").value).toBe("nur Stadtgebiet");
    await clickElement(queryPortal("#fz-einsatz-bestaetigt"));
    await clickElement(dialogKnopf("Speichern"));
    await warte();
    expect(aktionen.einsatzSetzenAction).toHaveBeenCalledWith("fz-rtw", { ...freigabe, name: "Kim Muster", bestaetigt: true });
  });

  it("zeigt alle Angaben, keine Fotos ohne Fotos, den verknüpften Check und den Verlauf", async () => {
    await mount(<App><MeldungDetail meldung={detail()} heute="2026-12-29" /></App>);
    expect(query("h1").textContent).toBe("Bremslicht links defekt");
    const m = query('[data-karte="meldung"]').textContent ?? "";
    for (const t of ["RTW 11-83-1", "Alex Beispiel", "Technischer Check", "Beleuchtung · Bremslicht", "hinten links", "einsatzbereit", "Glühbirne?"]) expect(m).toContain(t);
    expect(m).not.toContain("Fotos");
    expect(query('[data-karte="meldung"] a').getAttribute("href")).toBe("/fahrzeug/fz-rtw");
    expect(query('[data-karte="checks"] a').getAttribute("href")).toBe("/checks/c1");
    expect(query('[data-karte="verlauf"]').textContent).toContain("Gemeldet");
    expect(query('[data-karte="ergaenzungen"]').textContent).toContain("Keine Ergänzungen.");
  });

  it("verlangt bei „Erledigt“ Maßnahme und Datum und sendet die Bearbeitung", async () => {
    await mount(<App><MeldungDetail meldung={detail({ fotos: 2 })} heute="2026-12-29" /></App>);
    const bilder = Array.from(document.querySelectorAll<HTMLImageElement>('[data-karte="meldung"] [data-rolle="fotos"] img'));
    expect(bilder.map((b) => b.getAttribute("src"))).toEqual([
      `/technik/foto?m=${encodeURIComponent(detail().id)}&n=0`, `/technik/foto?m=${encodeURIComponent(detail().id)}&n=1`,
    ]);
    expect(document.querySelector("#fz-meldung-erledigt")).toBeNull();
    await fillElement(query<HTMLInputElement>("#fz-meldung-zustaendig"), "Fuhrpark");
    await clickElement(radio("Erledigt"));
    expect(document.querySelector("#fz-meldung-erledigt")).not.toBeNull();
    await fillElement(query<HTMLTextAreaElement>("#fz-meldung-massnahme"), "Lampe getauscht");
    const speichern = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-karte="bearbeitung"] button')).find((b) => b.textContent?.trim() === "Speichern")!;
    await clickElement(speichern);
    await warte();
    expect(aktionen.meldungBearbeitenAction).toHaveBeenCalledWith("m1", { status: "erledigt", zustaendig: "Fuhrpark", notizen: "", massnahme: "Lampe getauscht", erledigtAm: "2026-12-29" });
  });
});

describe("CheckDetail", () => {
  it("zeigt je Prüfpunkt das Ergebnis aus der Fassung von damals und die Meldungen des Checks", async () => {
    const c: CheckDetailDTO = {
      id: "c1", stammId: "fz-rtw", fahrzeug: "RTW 11-83-1", art: "technisch", name: "Alex Beispiel", abgeschlossenAm: "2026-12-28T09:15:00.000Z",
      km: 152340, maengel: 1, kmVorher: 152000, kmHinweis: "uebernommen", bemerkung: null,
      vorlage: [{ schluessel: "energie", titel: "Kraftstoff und Energie", punkte: [{ schluessel: "tank", titel: "Tankfüllstand", stufe: true }] },
        { schluessel: "licht", titel: "Beleuchtung", punkte: [{ schluessel: "bremslicht", titel: "Bremslicht", stufe: false }, { schluessel: "blinker", titel: "Blinker", stufe: false }] }],
      ergebnisse: [{ punkt: "tank", ergebnis: "ok", stufe: "halb" }, { punkt: "bremslicht", ergebnis: "mangel" }, { punkt: "blinker", ergebnis: "nicht_geprueft", begruendung: "Batterie leer" }],
      meldungen: [{ id: "m1", kurz: "Bremslicht links defekt", status: "offen", punktTitel: "Bremslicht", art: "neu" }],
    };
    await mount(<App><CheckDetail check={c} /></App>);
    expect(query("h1").textContent).toBe("Technischer Check vom 28.12.2026");
    expect(query('[data-punkt="tank"]').textContent).toBe("Tankfüllstand½in Ordnung");
    expect(query('[data-punkt="bremslicht"]').textContent).toContain("Mangel");
    expect(query('[data-punkt="blinker"]').textContent).toContain("Batterie leer");
    expect(query('[data-karte="check"]').textContent).toContain("in die Akte übernommen");
    expect(query('[data-karte="meldungen"] a').getAttribute("href")).toBe("/meldungen/m1");
  });
});

describe("Fahrzeugtafel", () => {
  it("zeigt je Fahrzeug die Einsatzbereitschaft und die offenen Meldungen als Stichpunkte mit Verweis", async () => {
    const gesperrt = volleAkte();
    gesperrt.akte.fahrzeug.einsatz = { status: "nicht_einsatzbereit", text: "Bremse", seit: null };
    gesperrt.meldungen = [{ id: "m1", kurz: "Bremse defekt", status: "in_bearbeitung" }];
    await mount(<App><Fahrzeugtafel liste={[gesperrt, ruhigeAkte()]} /></App>);
    const reihen = Array.from(query("table").querySelectorAll("[data-row-key]"));
    expect(reihen[0]!.querySelector('[data-rolle="einsatz"]')?.textContent).toBe("nicht einsatzbereit");
    expect(reihen[1]!.querySelector('[data-rolle="einsatz"]')?.textContent).toBe("einsatzbereit");
    const punkt = reihen[0]!.querySelector('[data-rolle="meldungen"] a');
    expect(punkt?.getAttribute("href")).toBe("/meldungen/m1");
    expect(punkt?.textContent).toBe("Bremse defekt · in Bearbeitung");
    expect(reihen[1]!.querySelector('[data-rolle="meldungen"]')).toBeNull();
  });
});
