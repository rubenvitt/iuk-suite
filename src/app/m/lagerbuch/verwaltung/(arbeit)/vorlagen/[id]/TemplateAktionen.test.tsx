// @vitest-environment jsdom

import { act } from "react";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clickElement,
  existsPortal,
  mount,
  query,
  queryAll,
  queryPortal,
  unmount,
} from "@/app/m/qr/_lib/test-dom";
import { TemplateAktionen } from "./TemplateAktionen";

const actions = vi.hoisted(() => ({
  deleteTemplate: vi.fn(),
  renameTemplate: vi.fn(),
  setTemplateAktiv: vi.fn(),
  templateAufFahrzeugeSyncen: vi.fn(),
}));
const navigation = vi.hoisted(() => ({ push: vi.fn() }));

vi.mock("../../../../_actions/templates", () => actions);
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: navigation.push }),
}));

const INTERN = "An error occurred in the Server Components render";
const ACTION_SATZ = "Diese Vorlage gibt es nicht mehr. Lade die Seite neu.";
const echtesGetComputedStyle = globalThis.getComputedStyle;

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

async function buttonMitText(text: string): Promise<HTMLButtonElement> {
  const knopf = queryAll<HTMLButtonElement>("button")
    .find((element) => element.textContent?.includes(text));
  if (!knopf) throw new Error(`Knopf nicht gefunden: ${text}`);
  return knopf;
}

/** IDA-239 — Umbenennen, Status und Löschen stehen hinter „Weitere Aktionen". */
async function menuePunkt(text: string): Promise<void> {
  await clickElement(query("button[aria-label='Weitere Aktionen']"));
  await warte();
  const eintrag = Array.from(document.body.querySelectorAll<HTMLElement>(
    ".ant-dropdown:not(.ant-dropdown-hidden) .ant-dropdown-menu-item",
  )).find((element) => (element.textContent ?? "").trim() === text);
  if (!eintrag) throw new Error(`Menüeintrag nicht gefunden: ${text}`);
  await clickElement(eintrag);
  await warte();
}

function menueTexte(): string[] {
  return Array.from(document.body.querySelectorAll<HTMLElement>(
    ".ant-dropdown:not(.ant-dropdown-hidden) .ant-dropdown-menu-item",
  )).map((element) => (element.textContent ?? "").trim());
}

async function portalButtonMitText(text: string): Promise<HTMLButtonElement> {
  const knopf = Array.from(document.body.querySelectorAll<HTMLButtonElement>(".ant-modal button"))
    .find((element) => element.textContent?.includes(text));
  if (!knopf) throw new Error(`Portal-Knopf nicht gefunden: ${text}`);
  return knopf;
}

async function portalFuellen(selector: string, wert: string): Promise<void> {
  const eingabe = queryPortal<HTMLInputElement>(selector);
  const setter = Object.getOwnPropertyDescriptor(
    Object.getPrototypeOf(eingabe),
    "value",
  )?.set;
  if (!setter) throw new Error("Kein value-Setter am Portal-Eingabefeld");
  await act(async () => {
    setter.call(eingabe, wert);
    eingabe.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/**
 * „Auf alle Einheiten uebertragen" ist die folgenreichste Aktion der Seite: sie
 * schreibt ueber alle verknuepften Fahrzeuge und loescht dabei verwaiste
 * Soll-Zeilen. Sie haengt deshalb hinter einem `Popconfirm`, der die Zahl der
 * betroffenen Fahrzeuge VOR dem Klick nennt.
 */
async function syncBestaetigen(): Promise<void> {
  await clickElement(await buttonMitText("Auf alle Einheiten übertragen"));
  await warte();
  const bestaetigen = Array.from(
    document.body.querySelectorAll<HTMLButtonElement>(".ant-popover button"),
  ).find((element) => element.textContent?.includes("Übertragen"));
  if (!bestaetigen) throw new Error("Popconfirm-Knopf „Übertragen\" nicht gefunden");
  await clickElement(bestaetigen);
  await warte();
}

async function rendern(): Promise<void> {
  await mount(
    <TemplateAktionen id="t1" name="RTW Nord" aktiv fahrzeuge={3} />,
  );
  await warte();
}

async function umbenennen(neuerName = "RTW Süd"): Promise<void> {
  await menuePunkt("Umbenennen");
  await portalFuellen(".ant-modal input[aria-label='Name der Vorlage']", neuerName);
  await clickElement(await portalButtonMitText("Speichern"));
  await warte();
}

async function loeschen(): Promise<void> {
  await menuePunkt("Vorlage löschen");
  await portalFuellen(
    ".ant-modal input[aria-label='Namen zur Bestätigung eingeben']",
    "RTW Nord",
  );
  await clickElement(queryPortal(".ant-modal [data-rolle='loeschen']"));
  await warte();
}

beforeEach(() => {
  vi.clearAllMocks();
  actions.deleteTemplate.mockResolvedValue({ ok: true });
  actions.renameTemplate.mockResolvedValue({ ok: true });
  actions.setTemplateAktiv.mockResolvedValue({ ok: true });
  actions.templateAufFahrzeugeSyncen.mockResolvedValue({
    ok: true,
    wert: {
      fahrzeuge: 2,
      hinzugefuegt: 3,
      aktualisiert: 4,
      uebersprungen: 5,
      entfernt: 6,
      losgeloest: 7,
    },
  });
  vi.stubGlobal("getComputedStyle", (element: Element, pseudo?: string | null) => {
    if (pseudo) {
      return { getPropertyValue: () => "" } as unknown as CSSStyleDeclaration;
    }
    return echtesGetComputedStyle(element);
  });
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await unmount();
});

describe("TemplateAktionen", () => {
  it("zeigt EINE Hauptaktion und den Rest im Menü, Löschen zuletzt und ohne Rot", async () => {
    await rendern();

    const knoepfe = queryAll<HTMLButtonElement>("button");
    expect(knoepfe).toHaveLength(2);
    expect(knoepfe[0]!.textContent).toContain("Auf alle Einheiten übertragen");
    expect(knoepfe[0]!.classList.contains("ant-btn-primary")).toBe(true);
    expect(knoepfe[1]!.getAttribute("aria-label")).toBe("Weitere Aktionen");
    expect(queryAll(".ant-btn-dangerous")).toHaveLength(0);

    await clickElement(knoepfe[1]!);
    await warte();
    expect(menueTexte()).toEqual(["Umbenennen", "Deaktivieren", "Vorlage löschen"]);
    expect(document.body.querySelectorAll(".ant-dropdown-menu-item-danger")).toHaveLength(0);
  });

  it("sperrt das Übertragen, wenn keine Einheit die Vorlage nutzt", async () => {
    await mount(<TemplateAktionen id="t1" name="RTW Nord" aktiv fahrzeuge={0} />);
    await warte();
    expect((await buttonMitText("Auf alle Einheiten übertragen")).disabled).toBe(true);
  });

  it("benennt exakt um und übernimmt den Namen erst nach Erfolg", async () => {
    await rendern();
    await umbenennen();

    expect(actions.renameTemplate).toHaveBeenCalledWith({ id: "t1", name: "RTW Süd" });
    expect(existsPortal(".ant-modal")).toBe(false);

    await menuePunkt("Umbenennen");
    expect(queryPortal<HTMLInputElement>(".ant-modal input").value).toBe("RTW Süd");
  });

  it.each([
    ["ok:false", () => actions.renameTemplate.mockResolvedValueOnce({
      ok: false,
      fehler: ACTION_SATZ,
      feldFehler: { name: "Der Name fehlt." },
    }), ACTION_SATZ],
    ["Reject", () => actions.renameTemplate.mockRejectedValueOnce(new Error(INTERN)),
      "Die Vorlage konnte nicht umbenannt werden. Versuch es bitte noch einmal."],
  ])("hält Umbenennen bei %s offen und zeigt den Satz der Action, beim Wurf den festen", async (_fall, vorbereiten, satz) => {
    vorbereiten();
    await rendern();
    await umbenennen("Neuer Name");

    expect(existsPortal(".ant-modal")).toBe(true);
    expect(queryPortal<HTMLInputElement>(".ant-modal input").value).toBe("Neuer Name");
    expect(queryPortal(".ant-modal .ant-alert-warning").textContent).toContain(satz);
    expect(queryAll(".ant-alert-warning")).toHaveLength(0);
    expect(document.body.querySelectorAll(".ant-alert-warning")).toHaveLength(1);
    expect(document.body.textContent).not.toContain(INTERN);
  });

  it("bindet den Feldfehler beim Umbenennen direkt an das Namensfeld", async () => {
    actions.renameTemplate.mockResolvedValueOnce({
      ok: false,
      fehler: INTERN,
      feldFehler: { name: "Der Name fehlt." },
    });
    await rendern();
    await umbenennen("");

    await warteAuf(
      () => document.body.querySelector(".ant-form-item-explain-error") !== null,
      "Feldfehler am Namen",
    );
    expect(queryPortal(".ant-form-item-explain-error").textContent).toBe(
      "Der Name fehlt.",
    );
  });

  it("verwirft einen Umbenennungsfehler beim Abbrechen statt ihn außerhalb zu zeigen", async () => {
    actions.renameTemplate.mockRejectedValueOnce(new Error(INTERN));
    await rendern();
    await umbenennen("Neuer Name");
    await clickElement(await portalButtonMitText("Abbrechen"));
    await warte();

    expect(existsPortal(".ant-modal")).toBe(false);
    expect(queryAll(".ant-alert-warning")).toHaveLength(0);
    expect(document.body.textContent).not.toContain(
      "Die Vorlage konnte nicht umbenannt werden. Versuch es bitte noch einmal.",
    );
  });

  it("ändert den Aktivstatus mit exaktem Payload erst nach Erfolg", async () => {
    await rendern();
    await menuePunkt("Deaktivieren");

    expect(actions.setTemplateAktiv).toHaveBeenCalledWith({ id: "t1", aktiv: false });
    await clickElement(query("button[aria-label='Weitere Aktionen']"));
    await warte();
    expect(menueTexte()).toContain("Aktivieren");
  });

  it.each([
    ["ok:false", () => actions.setTemplateAktiv.mockResolvedValueOnce({ ok: false, fehler: ACTION_SATZ }), ACTION_SATZ],
    ["Reject", () => actions.setTemplateAktiv.mockRejectedValueOnce(new Error(INTERN)),
      "Der Status der Vorlage konnte nicht geändert werden. Versuch es bitte noch einmal."],
  ])("behält den Aktivstatus bei %s und zeigt den Satz der Action, beim Wurf den festen", async (_fall, vorbereiten, satz) => {
    vorbereiten();
    await rendern();
    await menuePunkt("Deaktivieren");

    expect(query(".ant-alert-warning").textContent).toContain(satz);
    expect(document.body.textContent).not.toContain(INTERN);
    await clickElement(query("button[aria-label='Weitere Aktionen']"));
    await warte();
    expect(menueTexte()).toContain("Deaktivieren");
  });

  it("zeigt alle sechs Synchronisationszähler", async () => {
    await rendern();
    await syncBestaetigen();

    expect(actions.templateAufFahrzeugeSyncen).toHaveBeenCalledWith({ templateId: "t1" });
    expect(document.body.textContent).toContain(
      "2 Einheit(en): 3 hinzugefügt, 4 aktualisiert, 5 übersprungen, 6 entfernt, 7 losgelöst.",
    );
  });

  it.each([
    ["ok:false", () => actions.templateAufFahrzeugeSyncen.mockResolvedValueOnce({
      ok: false,
      fehler: ACTION_SATZ,
    }), ACTION_SATZ],
    ["Reject", () => actions.templateAufFahrzeugeSyncen.mockRejectedValueOnce(new Error(INTERN)),
      "Die Vorlage konnte nicht auf die Einheiten übertragen werden. Versuch es bitte noch einmal."],
  ])("zeigt bei Sync-%s den Satz der Action, beim Wurf den festen, und keine alte Zusammenfassung", async (_fall, vorbereiten, satz) => {
    vorbereiten();
    await rendern();
    await syncBestaetigen();

    expect(query(".ant-alert-warning").textContent).toContain(satz);
    expect(document.body.textContent).not.toContain("Einheit(en):");
    expect(document.body.textContent).not.toContain(INTERN);
  });

  it("zeigt im Löschdialog den vollständigen Fahrzeug-Hinweis", async () => {
    await rendern();
    await menuePunkt("Vorlage löschen");

    expect(document.body.textContent).toContain(
      "3 Einheit(en) werden von dieser Vorlage gelöst; ihre Positionen bleiben als individuelle Bestückung erhalten.",
    );
  });

  it.each([
    ["ok:false", () => actions.deleteTemplate.mockResolvedValueOnce({ ok: false, fehler: INTERN })],
    ["Reject", () => actions.deleteTemplate.mockRejectedValueOnce(new Error(INTERN))],
  ])("hält den Löschdialog bei %s offen und zeigt nur den festen Fehler", async (_fall, vorbereiten) => {
    vorbereiten();
    await rendern();
    await loeschen();

    expect(actions.deleteTemplate).toHaveBeenCalledWith({ id: "t1" });
    expect(existsPortal(".ant-modal")).toBe(true);
    expect(document.body.textContent).toContain("Das Löschen hat nicht geklappt. Versuch es bitte noch einmal.");
    expect(document.body.textContent).not.toContain(INTERN);
    expect(navigation.push).not.toHaveBeenCalled();
  });

  it("schließt nach Erfolg und navigiert von der gelöschten Detailseite zur Liste", async () => {
    await rendern();
    await loeschen();

    expect(actions.deleteTemplate).toHaveBeenCalledWith({ id: "t1" });
    expect(existsPortal(".ant-modal")).toBe(false);
    expect(navigation.push).toHaveBeenCalledTimes(1);
    expect(navigation.push).toHaveBeenCalledWith("/verwaltung/vorlagen");
  });

  it("importiert exakt die vier Actions, keinen generischen Löschpfad und nutzt Alert.title", () => {
    const quelle = readFileSync(
      "src/app/m/lagerbuch/verwaltung/(arbeit)/vorlagen/[id]/TemplateAktionen.tsx",
      "utf8",
    );
    for (const name of [
      "deleteTemplate",
      "renameTemplate",
      "setTemplateAktiv",
      "templateAufFahrzeugeSyncen",
    ]) {
      expect(quelle).toContain(name);
    }
    expect(quelle).not.toMatch(/loescheElement|Alert[^>]*\bmessage=/);
    expect(quelle).toMatch(/<Alert[\s\S]*?\btitle=/);
  });
});
