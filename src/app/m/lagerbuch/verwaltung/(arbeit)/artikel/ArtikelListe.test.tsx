// @vitest-environment jsdom

import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clickElement, exists, fill, mount, query, queryAll, unmount } from "@/app/m/qr/_lib/test-dom";
import { EXCEL_FEHLERTEXT } from "../../../_lib/bestandExportSpalten";
import { ArtikelListe, type ArtikelAnzeigeZeile } from "./ArtikelListe";

const mocks = vi.hoisted(() => ({ kategorien: vi.fn(), aktiv: vi.fn(), xlsx: vi.fn() }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/core/export/client", () => ({ xlsxHerunterladen: (...a: unknown[]) => mocks.xlsx(...a) }));
vi.mock("../../../_actions/artikel", () => ({ setArtikelAktiv: (...a: unknown[]) => mocks.aktiv(...a) }));
vi.mock("../../../_actions/kategorien", () => ({ setzeAusgeblendeteKategorien: (...a: unknown[]) => mocks.kategorien(...a) }));
vi.mock("./NeuArtikel", () => ({
  NeuArtikel: ({ offen, onAngelegt }: { offen: boolean; onAngelegt: (id: string) => void }) =>
    (offen ? <button type="button" data-rolle="neu" onClick={() => onAngelegt("frisch")} /> : null),
}));
vi.mock("../../../_ui/ArtikelDrawer", () => ({
  ArtikelDrawer: ({ id, startReiter, onSchliessen }: { id: string; startReiter?: string; onSchliessen: () => void }) =>
    <button type="button" data-rolle="artikel" data-id={id} data-reiter={startReiter ?? ""} onClick={onSchliessen} />,
}));
vi.mock("../../../_ui/SammelDrawer", () => ({
  SammelDrawer: ({ zeilen }: { zeilen: readonly { id: string }[] }) => <div data-rolle="sammel" data-ids={zeilen.map((z) => z.id).join(",")} />,
}));

const ALPHA: ArtikelAnzeigeZeile = {
  id: "alpha", name: "Alpha-Päckchen", einheit: "Stk", fach: "B2", kategorie: "Verbandmaterial", mindestbestand: 20, bestand: 10,
  aktiv: true, unterMindest: true, chargeKritisch: true, naechsteCharge: { chargenNr: "LOT-ALPHA", verfall: "2027-03" }, naechsteAblaufText: "läuft 03/27 ab",
};
const ZEILEN: ArtikelAnzeigeZeile[] = [
  ALPHA,
  { ...ALPHA, id: "maske", name: "Maske", kategorie: "Atmung", unterMindest: false, chargeKritisch: false, naechsteCharge: null, naechsteAblaufText: null },
  { ...ALPHA, id: "ohne", name: "Ohne Kategorie", kategorie: null, unterMindest: false, chargeKritisch: false, naechsteCharge: null, naechsteAblaufText: null },
  { ...ALPHA, id: "alt", name: "Altbestand", aktiv: false },
];

const ids = () => queryAll("[data-zeile]").map((z) => z.getAttribute("data-zeile"));
const knopf = (text: string) => Array.from(document.querySelectorAll<HTMLElement>("button, [role='menuitem']"))
  .find((b) => b.textContent?.trim() === text || b.getAttribute("aria-label") === text)!;
const tippe = async (text: string) => {
  await clickElement(knopf(text));
  await act(async () => { await new Promise((fertig) => setTimeout(fertig, 0)); });
};
const weitere = async (text: string) => { await tippe("Weitere Aktionen"); await tippe(text); };
const gezeigt = () => queryAll("[data-rolle='artikel']").map((d) => d.getAttribute("data-id"));

beforeEach(() => {
  for (const m of Object.values(mocks)) m.mockReset().mockResolvedValue({ ok: true });
  window.history.replaceState(null, "", "/verwaltung/artikel");
});
afterEach(unmount);

describe("ArtikelListe", () => {
  it("gruppiert nach Kategorie, Ausgemustertes zuletzt", async () => {
    await mount(<ArtikelListe zeilen={ZEILEN} fahrzeuge={[]} />);
    expect(queryAll("section h2").at(-1)!.textContent).toBe("Außer Dienst");
    expect(ids().at(-1)).toBe("alt");
    expect(query("section[aria-label='Verbandmaterial'] [data-zeile='alpha']").textContent).toContain("läuft 03/27 ab10 Stkmindestens 20");
  });

  it("sucht über Name, Fach, Kategorie und Charge", async () => {
    await mount(<ArtikelListe zeilen={ZEILEN} fahrzeuge={[]} />);
    for (const [text, erwartet] of [["PÄCKCHEN", ["alpha"]], ["atmung", ["maske"]], ["lot-alpha", ["alpha", "alt"]], ["xyz", []]] as const) {
      await fill("input[type='search']", text);
      expect(ids(), text).toEqual(erwartet);
    }
    expect(document.body.textContent).toContain("Kein Treffer");
  });

  it("führt den offenen Artikel in der Adresse mit", async () => {
    await mount(<ArtikelListe zeilen={ZEILEN} fahrzeuge={[]} />);
    await clickElement(query("[data-zeile='maske'] button"));
    expect(gezeigt()).toEqual(["maske"]);
    expect(window.location.search).toBe("?artikel=maske");
    await clickElement(query("[data-rolle='artikel']"));
    expect(window.location.search).toBe("");
  });

  it("öffnet den Artikel aus der Adresse, einen neuen gleich beim Buchen", async () => {
    await mount(<ArtikelListe zeilen={ZEILEN} fahrzeuge={[]} startArtikel="alpha" />);
    expect(gezeigt()).toEqual(["alpha"]);
    await weitere("Neuer Artikel");
    await clickElement(query("[data-rolle='neu']"));
    expect(gezeigt()).toEqual(["frisch"]);
    expect(query("[data-rolle='artikel']").getAttribute("data-reiter")).toBe("buchen");
  });

  it("behält beim Auswählen mehrerer die Gewählten über eine neue Suche hinweg", async () => {
    await mount(<ArtikelListe zeilen={ZEILEN} fahrzeuge={[]} />);
    await weitere("Mehrere ändern");
    await clickElement(query("[data-zeile='alpha']"));
    expect(query("[data-zeile='alpha']").getAttribute("aria-checked")).toBe("true");
    await fill("input[type='search']", "maske");
    await tippe("Alle");
    await tippe("2 Artikel ändern");
    expect(query("[data-rolle='sammel']").getAttribute("data-ids")).toBe("alpha,maske");
    await tippe("Abbrechen");
    expect(exists("[role='checkbox'][data-zeile]")).toBe(false);
  });

  it("blendet Kategorien aus, sagt wie viel fehlt, und nimmt die Wahl bei einem Fehler zurück", async () => {
    await mount(<ArtikelListe zeilen={ZEILEN} fahrzeuge={[]} ausgeblendeteKategorien={["verbandmaterial"]} />);
    // Ohne Kategorie ist nie ausgeblendet.
    expect(ids().sort()).toEqual(["maske", "ohne"]);
    await tippe("2 ausgeblendete zeigen");
    expect(mocks.kategorien).toHaveBeenLastCalledWith({ kategorien: [] });
    expect(ids()).toHaveLength(4);

    mocks.kategorien.mockResolvedValueOnce({ ok: false, fehler: "Nicht gespeichert." });
    await weitere("Kategorien ausblenden");
    await clickElement(Array.from(document.querySelectorAll<HTMLElement>(".ant-drawer-body [role='checkbox']")).find((z) => z.textContent?.includes("Atmung"))!);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(mocks.kategorien).toHaveBeenLastCalledWith({ kategorien: ["atmung"] });
    expect(ids()).toHaveLength(4);
    expect(query("[role='alert']").textContent).toContain("Nicht gespeichert.");
  });

  it("holt Ausgemustertes zurück und macht es rückgängig", async () => {
    await mount(<ArtikelListe zeilen={ZEILEN} fahrzeuge={[]} />);
    await tippe("Altbestand zurückholen");
    expect(mocks.aktiv).toHaveBeenLastCalledWith({ id: "alt", aktiv: true });
    await tippe("Rückgängig");
    expect(mocks.aktiv).toHaveBeenLastCalledWith({ id: "alt", aktiv: false });
  });

  it("gibt als Excel-Liste aus, was gerade zu sehen ist", async () => {
    await mount(<ArtikelListe zeilen={ZEILEN} fahrzeuge={[]} />);
    await fill("input[type='search']", "maske");
    mocks.xlsx.mockRejectedValueOnce(new Error("intern"));
    await weitere("Excel-Liste");
    expect(mocks.xlsx).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(mocks.xlsx.mock.calls[0]![1])).toContain("Maske");
    expect(JSON.stringify(mocks.xlsx.mock.calls[0]![1])).not.toContain("Alpha");
    expect(query("[role='alert']").textContent).toContain(EXCEL_FEHLERTEXT);
  });
});
