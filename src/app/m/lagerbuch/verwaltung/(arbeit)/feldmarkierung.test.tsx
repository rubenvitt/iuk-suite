// @vitest-environment jsdom

/**
 * IDA-537 — was die Action an einem Feld beanstandet, steht an diesem Feld.
 * Ein Fall je Formular, das die Feldsätze vorher verwarf.
 */

import { act, type ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clickElement, mount, unmount } from "@/app/m/qr/_lib/test-dom";

const mocks = vi.hoisted(() => ({ antwort: vi.fn() }));
const action = () => mocks.antwort;

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("../../_actions/sauerstoff", () => ({ flascheSpeichern: action(), flascheUmsetzen: action() }));
vi.mock("../../_actions/bz", () => ({ geraetSpeichern: action(), beachtungSetzen: action() }));
vi.mock("../../_actions/lager", () => ({ lagerArtikelSpeichern: action(), zwischenLagernUmbuchen: action() }));
vi.mock("../../_actions/plomben", () => ({
  plombeAnlegen: action(), plombeAendern: action(), plombeLoeschen: vi.fn(), pruefePlombeLoeschbar: vi.fn(),
}));
vi.mock("../../_actions/ruecklauf", () => ({ bucheRuecklauf: action() }));
vi.mock("../../_actions/aussondernLagerort", () => ({ aussondernVomLagerort: action() }));

const { ReferenzFelder } = await import("./sauerstoff/[id]/ReferenzFelder");
const { ReferenzEditor } = await import("./bz/[id]/ReferenzEditor");
const { BeachtungEditor } = await import("./bz/[id]/BeachtungEditor");
const { BundLagerListe } = await import("./bundlager/BundLagerListe");
const { PlombenEditor } = await import("./fahrzeuge/[id]/PlombenEditor");
const { RuecklaufDialog } = await import("./fahrzeuge/[id]/RuecklaufDialog");
const { AussondernDialog } = await import("./fahrzeuge/[id]/AussondernDialog");
const { NeuePosition } = await import("../../_ui/Fachgruppen");

async function warte(ms = 0): Promise<void> {
  await act(async () => { await new Promise((fertig) => setTimeout(fertig, ms)); });
}

function feld(label: string): HTMLInputElement {
  const el = document.body.querySelector<HTMLInputElement>(
    `input[aria-label='${label}'], textarea[aria-label='${label}']`);
  if (!el) throw new Error(`Feld fehlt: ${label}`);
  return el;
}

async function tippe(label: string, wert: string): Promise<void> {
  const el = feld(label);
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!.set!;
  await act(async () => {
    setter.call(el, wert);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await warte();
}

async function klicke(text: string): Promise<void> {
  const knopf = Array.from(document.body.querySelectorAll<HTMLElement>("button, [role='menuitem']"))
    .filter((b) => (b.textContent ?? "").trim() === text).at(-1);
  if (!knopf) throw new Error(`Knopf fehlt: ${text}`);
  // Wie im Browser: ein Klick nimmt den Fokus mit auf den Knopf.
  await act(async () => { knopf.focus(); });
  await clickElement(knopf);
  await warte();
  await warte();
}

/** Der Satz, auf den die markierte Eingabe verweist. */
function satzAm(label: string): string {
  const el = feld(label);
  if (el.getAttribute("aria-invalid") !== "true") return "";
  return (el.getAttribute("aria-describedby") ?? "").split(" ")
    .map((id) => document.getElementById(id)?.textContent ?? "").join(" ").trim();
}

function weistAb(feldFehler: Record<string, string>): void {
  mocks.antwort.mockResolvedValue({ ok: false, fehler: Object.values(feldFehler).join(" "), feldFehler });
}

beforeEach(() => { mocks.antwort.mockReset(); });
afterEach(async () => { await unmount(); });

const FLASCHE = (
  <ReferenzFelder
    id="f1" name="O2 Nr. 7" lagerortId="fz-1" groesseLiter={2} nennfuelldruckBar={200}
    wechselAbProzent={25} fachLabel={null} verfall="2027-05" faecher={["O2 links"]}
  />
);
const BZ = (
  <ReferenzEditor
    geraet={{
      id: "bz1", name: "Accu", barcode: null, lagerortId: "fz-1", fachLabel: null, streifenLot: null,
      level1Label: null, level1Min: null, level1Max: null, level2Label: null, level2Min: null, level2Max: null,
    }}
    lagerorte={[{ id: "fz-1", name: "RTW 1", typ: "fahrzeug", kennung: null, einheitenart: "fahrzeug" }]}
  />
);
const CHARGEN = [{ id: "c1", chargenNr: "L-1", verfall: "2030-01", rest: 4 }];
const schreibe = (aktion: () => Promise<never>) => aktion();
const LAGER = { id: "handlager" as never, name: "Handlager" };

const FAELLE: [string, ReactElement, string[], Record<string, string>, Record<string, string>][] = [
  ["Sauerstoffflasche", FLASCHE, ["Bearbeiten", "Speichern"],
    { fachLabel: "Gib das Fach an.", name: "Der Name fehlt.", nennfuelldruckBar: "Der Druck fehlt.", wechselAbProzent: "Zu hoch.", groesseLiter: "Zu klein.", verfall: "Kein Monat." },
    { fachLabel: "Fach", name: "Name", nennfuelldruckBar: "Nennfülldruck", wechselAbProzent: "Wechselhinweis ab Prozent vom Nennfülldruck", groesseLiter: "Größe in Litern", verfall: "Verfall vom Etikett" }],
  ["BZ-Gerät", BZ, ["Bearbeiten", "Speichern"],
    { barcode: "Diesen Barcode hat schon ein anderes Gerät.", lagerortId: "Wähl einen Standort.", fachLabel: "Das Fach ist zu lang.", level1Min: "Keine ganze Zahl." },
    { barcode: "Barcode", lagerortId: "Standort", fachLabel: "Fach", level1Min: "Level-1-Untergrenze" }],
  ["Rücklauf", (
    <RuecklaufDialog
      key="r"
      fahrzeugId="fz-1" artikelId="a1" artikelName="Mullbinde" einheit="Stk" chargen={CHARGEN as never}
      ziele={[{ id: "s1", name: "Schrank 1" }]} einheitenart="fahrzeug" schreibe={schreibe as never} offen
    />
  ), ["Zurückbuchen"], { menge: "Zu viel.", zielLagerortId: "Wähl ein Ziel.", chargeId: "Wähl eine Charge." },
  { menge: "Menge", zielLagerortId: "Ziel", chargeId: "Charge" }],
  ["Plombe", <PlombenEditor key="p" lagerortId="fz-1" plomben={[{ id: "p1", bezeichnung: "Koffer", fachLabel: "1", aktiv: true, gesetzt: null }]} faecher={["1"]} />,
    ["Plombe hinzufügen", "#Behälter=Koffer", "Hinzufügen"],
    { bezeichnung: "Den Behälter gibt es schon.", fachLabel: "Das Fach ist zu lang." }, { bezeichnung: "Behälter", fachLabel: "Fach" }],
  ["Aussondern", (
    <AussondernDialog
      key="a"
      lagerortId="fz-1" artikelId="a1" artikelName="Mullbinde" einheit="Stk" bestand={4} chargen={CHARGEN as never}
      verfall={null} einheitenart="fahrzeug" schreibe={schreibe as never} offen
    />
  ), ["#Kommentar=defekt", "Aussondern"], { menge: "Zu viel.", chargeId: "Wähl eine Charge.", verfall: "Kein Monat." },
  { menge: "Menge", chargeId: "Charge", verfall: "Verfall" }],
  ["Platz im Bund-Lager", (
    <BundLagerListe
      key="l"
      zeilen={[{
        id: "a1", name: "Mullbinde", einheit: "Stk", kategorie: null, fach: "A", mindestbestand: 1, bestand: 1,
        handlagerBestand: 1, unterMindest: false, schrankId: null, ebene: null, nachfuellSchrankId: null,
        nachfuellEbene: null, nachfuellFach: null, platz: "Fach A",
      }]}
      lager={LAGER} handlager={LAGER}
    />
  ), ["@menue", "Platz und Mindestmenge", "Speichern"],
  { fach: "Das Fach ist zu lang.", nachfuellFach: "Zu lang.", mindestbestand: "Zu hoch.", schrankId: "Wähl einen anderen." },
  { fach: "Fach", nachfuellFach: "Nachfüllplatz Fach", mindestbestand: "Mindestmenge", schrankId: "Schrank" }],
  ["Beachtung", <BeachtungEditor key="b" geraetId="bz1" hinweis="alt" seitText={null} />, ["Hinweis speichern"],
    { hinweis: "Der Hinweis ist zu lang." }, { hinweis: "Hinweis zur Beachtung" }],
];

describe("Feldsätze der Action stehen am Feld", () => {
  it.each(FAELLE)("%s", async (_name, element, schritte, feldFehler, labels) => {
    weistAb(feldFehler);
    await mount(element);
    await warte();
    for (const schritt of schritte) {
      if (schritt === "@menue") {
        await clickElement(document.body.querySelector<HTMLElement>("button[aria-haspopup], button[aria-label*='Aktionen']")!);
        await warte();
      } else if (schritt.startsWith("#")) {
        const [label, wert] = schritt.slice(1).split("=");
        await tippe(label!, wert!);
      } else await klicke(schritt);
    }
    expect(mocks.antwort).toHaveBeenCalledOnce();
    await warte(80);
    for (const [name, satz] of Object.entries(feldFehler)) {
      expect(satzAm(labels[name]!), labels[name]).toContain(satz);
    }
    expect((document.activeElement as HTMLElement).getAttribute("aria-invalid"), "Fokus am Fehlerfeld").toBe("true");
  });
});

it("nimmt die Markierung weg, sobald das Feld geändert wird", async () => {
  weistAb({ name: "Der Name fehlt.", barcode: "Diesen Barcode hat schon ein anderes Gerät." });
  await mount(BZ);
  await klicke("Bearbeiten");
  await klicke("Speichern");
  await tippe("Name", "Neu");

  expect(satzAm("Name")).toBe("");
  expect(satzAm("Barcode")).toContain("Diesen Barcode hat schon");
});

it("nimmt auch im antd-Formular den Satz an einem Feld ohne eigene Regel weg", async () => {
  weistAb({ verfall: "Kein Monat.", chargeId: "Wähl eine Charge.", menge: "Zu viel." });
  await mount(FAELLE[4]![1]);
  await warte();
  await tippe("Kommentar", "defekt");
  await klicke("Aussondern");
  expect(satzAm("Menge")).toContain("Zu viel.");
  await tippe("Menge", "2");

  expect(satzAm("Menge")).not.toContain("Zu viel.");
  expect(satzAm("Charge")).toContain("Wähl eine Charge.");
});

it("meldet einen getippten Nicht-Monat der Flasche am Feld, ohne zu senden", async () => {
  await mount(FLASCHE);
  await klicke("Bearbeiten");
  await act(async () => { feld("Verfall vom Etikett").focus(); });
  await tippe("Verfall vom Etikett", "13/2027");
  await act(async () => { feld("Verfall vom Etikett").blur(); });
  await klicke("Speichern");

  expect(satzAm("Verfall vom Etikett")).toContain("13/2027");
  expect(mocks.antwort).not.toHaveBeenCalled();
});

it("markiert die Felder einer neuen Position", async () => {
  await mount(
    <NeuePosition
      faecher={["1"]} artikel={[{ value: "a1", label: "Mullbinde" } as never]} laeuft={false} onSchliessen={() => {}}
      onHinzufuegen={async () => ({ ok: false, feldFehler: { fachLabel: "Das Fach ist zu lang.", artikelId: "Wähl einen Artikel." } })}
    />,
  );
  await tippe("Fach", "1");
  await act(async () => { feld("Artikel").dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); });
  await warte();
  await clickElement(document.body.querySelector<HTMLElement>(".ant-select-item-option[title='Mullbinde']")!);
  await klicke("Hinzufügen");

  expect(satzAm("Fach")).toBe("Das Fach ist zu lang.");
  expect(satzAm("Artikel")).toBe("Wähl einen Artikel.");
});
